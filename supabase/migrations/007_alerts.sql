-- Mirireoluwa — Week 3 proposal app: emails an admin when something breaks.
-- Run after 006_notifications.sql. Safe to run again.
--
-- The rule behind this file: the activity log decides what gets an alert, and each problem is claimed
-- here BEFORE the email leaves. The same problem alerts at most once an hour, however often it happens.
-- An alert that couldn't be sent is tried again, three times in all. Missing one is worse than a rare repeat.

begin;

create table if not exists public.alerts (
  event_id   bigint primary key references public.events (id) on delete cascade,
  state      text not null check (state in ('sending', 'sent', 'failed', 'repeat')),   -- repeat: not emailed, already told
  tries      integer not null default 1,
  claimed_at timestamptz not null default now()
);
create index if not exists alerts_claimed on public.alerts (claimed_at);
alter table public.alerts enable row level security;
revoke all on public.alerts from public, anon, authenticated;     -- only the functions below touch it

-- What is worth an email: errors, and a send that nobody can confirm.
-- Not: notes that are incomplete (the person was already told), or alerts about alerts.
create or replace function app.worth_alert(e public.events) returns boolean
language sql immutable set search_path = '' as $$
  select e.step <> 'alerts' and (e.severity = 'error' or (e.severity = 'warning' and e.step in ('delivery', 'notifications')))
    and e.message not like 'Add what''s missing in the notes first:%'
$$;

-- The first time only: problems from before this file existed don't get an email now.
insert into public.alerts (event_id, state)
  select e.id, 'repeat' from public.events e where app.worth_alert(e) and not exists (select 1 from public.alerts);

-- Takes the problems nobody has been told about. Two servers asking at once never get the same one.
-- The technical detail stays out: anyone in the team can call this, and only admins may read details.
create or replace function public.claim_alerts() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_one  record;
  v_ids  bigint[] := '{}';
begin
  if auth.uid() is null or app.role() = '' then return '[]'; end if;
  perform pg_advisory_xact_lock(hashtext('w3-alerts'));
  -- A limit on emails, in case something breaks in a hundred different ways.
  if (select count(distinct claimed_at) from public.alerts where state <> 'repeat' and claimed_at > now() - interval '1 day') >= 20 then return '[]'; end if;

  for v_one in
    select e.id, e.step, e.message, a.event_id is not null as again from public.events e left join public.alerts a on a.event_id = e.id
      where e.created_at > now() - interval '1 day' and app.worth_alert(e)
        and (a.event_id is null or (a.state in ('sending', 'failed') and a.tries < 3 and a.claimed_at < now() - interval '10 minutes'))
      order by e.id limit 50
  loop
    if v_one.again then
      update public.alerts set state = 'sending', tries = tries + 1, claimed_at = now() where event_id = v_one.id;
      v_ids := v_ids || v_one.id;
    elsif exists (select 1 from public.alerts a join public.events e on e.id = a.event_id
        where a.state <> 'repeat' and a.claimed_at > now() - interval '1 hour' and e.step = v_one.step and e.message = v_one.message) then
      insert into public.alerts (event_id, state) values (v_one.id, 'repeat');
    else
      insert into public.alerts (event_id, state) values (v_one.id, 'sending');
      v_ids := v_ids || v_one.id;
    end if;
  end loop;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'step', e.step, 'message', e.message, 'at', e.created_at, 'proposal_id', e.proposal_id) order by e.id), '[]')
    from public.events e where e.id = any (v_ids));
end $$;

-- Writes down whether the alert left. The first failure is logged, so an admin sees it in Activity.
create or replace function public.finish_alerts(p_ids bigint[], p_sent boolean, p_reason text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare v_first boolean;
begin
  if auth.uid() is null or app.role() = '' then return; end if;
  with done as (update public.alerts set state = case when p_sent then 'sent' else 'failed' end
    where event_id = any (p_ids) and state = 'sending' returning tries)
  select coalesce(bool_or(tries = 1), false) into v_first from done;
  if v_first and p_sent is not true then
    perform app.log(null, 'warning', 'alerts', 'An alert email couldn''t be sent. ' || coalesce(p_reason, ''));
  end if;
end $$;

-- For problems the database can't see by itself, such as a missing setting. They used to reach only the server's own log.
create or replace function public.report_problem(p_proposal_id uuid, p_step text, p_message text, p_detail text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or app.role() = '' then return; end if;
  if p_step is null or p_step not in ('drafting', 'delivery', 'review', 'material', 'intake', 'client_link', 'editing') then raise exception 'unknown step' using errcode = '22023'; end if;
  if (select count(*) from public.events where actor_id = auth.uid() and severity = 'error' and created_at > now() - interval '1 hour') >= 30 then return; end if;
  -- A proposal the person can't see is left out, rather than letting them write in its history.
  perform app.log((select id from public.proposals where id = p_proposal_id and (owner_id = auth.uid() or app.role() in ('approver', 'admin'))),
    'error', p_step, coalesce(p_message, 'Something went wrong'), p_detail);
end $$;

revoke all on function app.worth_alert(public.events) from public, anon, authenticated;
revoke all on function public.claim_alerts(), public.finish_alerts(bigint[], boolean, text), public.report_problem(uuid, text, text, text) from public, anon;
grant execute on function public.claim_alerts(), public.finish_alerts(bigint[], boolean, text), public.report_problem(uuid, text, text, text) to authenticated;

commit;
