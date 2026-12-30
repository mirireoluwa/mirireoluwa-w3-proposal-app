-- Mirireoluwa — Week 3 proposal app: sorting, reminders, handing over, the client's answer, and deleting client data.
-- Run after 007_alerts.sql. Safe to run again.

begin;

-------------------------------------------------------------------------------
-- Sorting. Prices are typed freely ("₦2m to ₦3m"), so the first amount is read out once, here.
-- Amounts in different currencies can't be compared, so each currency is sorted on its own.
-------------------------------------------------------------------------------
create or replace function app.price_match(p text) returns text[]
language sql immutable set search_path = '' as $$
  select coalesce(
    regexp_match(p, '(₦|\$|£|€|\mNGN|\mUSD|\mGBP|\mEUR|\mN)\s*(\d[\d,]*(?:\.\d+)?)\s*(k|m|bn|thousand|million|billion)?\M', 'i'),
    array[null, (regexp_match(p, '(\d[\d,]*(?:\.\d+)?)\s*(k|m|bn|thousand|million|billion)?\M', 'i'))[1],
                (regexp_match(p, '(\d[\d,]*(?:\.\d+)?)\s*(k|m|bn|thousand|million|billion)?\M', 'i'))[2]])
$$;
create or replace function app.price_amount(p text) returns numeric
language sql immutable set search_path = '' as $$
  select replace((app.price_match(left(p, 300)))[2], ',', '')::numeric * case lower((app.price_match(left(p, 300)))[3])
    when 'k' then 1000 when 'thousand' then 1000 when 'm' then 1000000 when 'million' then 1000000 when 'bn' then 1000000000 when 'billion' then 1000000000 else 1 end
$$;
create or replace function app.price_currency(p text) returns smallint
language sql immutable set search_path = '' as $$
  select case when app.price_amount(p) is null then null else (case upper((app.price_match(left(p, 300)))[1])
    when '$' then 2 when 'USD' then 2 when '£' then 3 when 'GBP' then 3 when '€' then 4 when 'EUR' then 4 else 1 end)::smallint end
$$;
revoke all on function app.price_match(text), app.price_amount(text), app.price_currency(text) from public, anon, authenticated;

alter table public.proposals add column if not exists sort_name text generated always as (nullif(lower(company_name), '')) stored;
alter table public.proposals add column if not exists price_amount numeric generated always as (app.price_amount(estimated_pricing)) stored;
alter table public.proposals add column if not exists price_currency smallint generated always as (app.price_currency(estimated_pricing)) stored;
-- The order a proposal goes through, not the alphabet.
alter table public.proposals add column if not exists stage_order smallint generated always as (
  case status when 'draft' then 1 when 'changes_requested' then 2 when 'in_review' then 3 when 'approved' then 4
    when 'sending' then 5 when 'send_failed' then 6 when 'send_unconfirmed' then 7 else 8 end) stored;

-------------------------------------------------------------------------------
-- What the client said. It belongs to the email they got, so reopening the proposal clears it.
-------------------------------------------------------------------------------
alter table public.proposals add column if not exists outcome text check (outcome in ('accepted', 'declined'));
alter table public.proposals add column if not exists outcome_note text not null default '' check (char_length(outcome_note) <= 500);

create or replace function app.clear_outcome() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status <> 'sent' then new.outcome := null; new.outcome_note := ''; end if;
  return new;
end $$;
revoke all on function app.clear_outcome() from public, anon, authenticated;
drop trigger if exists clear_outcome on public.proposals;
create trigger clear_outcome before update of status on public.proposals for each row execute function app.clear_outcome();

-- p_outcome null takes the answer back. Codes: not_allowed · not_found · not_sent
create or replace function public.record_outcome(p_proposal_id uuid, p_outcome text, p_note text default '') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_row  public.proposals;
  v_note text := left(trim(coalesce(p_note, '')), 500);
begin
  if auth.uid() is null or app.role() not in ('salesperson', 'admin') then return jsonb_build_object('ok', false, 'code', 'not_allowed'); end if;
  if p_outcome is not null and p_outcome not in ('accepted', 'declined') then raise exception 'unknown outcome' using errcode = '22023'; end if;
  select * into v_row from public.proposals where id = p_proposal_id and (owner_id = auth.uid() or app.role() = 'admin') for update;
  if v_row.id is null then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  if v_row.status <> 'sent' then return jsonb_build_object('ok', false, 'code', 'not_sent'); end if;
  if v_row.outcome is not distinct from p_outcome then return jsonb_build_object('ok', true); end if;      -- a second click
  update public.proposals set outcome = p_outcome, outcome_note = case when p_outcome is null then '' else v_note end, updated_at = now() where id = v_row.id;
  perform app.log(v_row.id, 'info', 'outcome', case p_outcome when 'accepted' then 'The client said yes' when 'declined' then 'The client said no' else 'The client''s answer was taken back' end);
  return jsonb_build_object('ok', true);
end $$;

-------------------------------------------------------------------------------
-- Notifications: two new kinds.
-------------------------------------------------------------------------------
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('submitted', 'approved', 'changes_requested', 'sent', 'unconfirmed', 'reminder', 'handed_over'));

-- As in 006, and a reminder is out of date as soon as something happens too.
create or replace function app.notify_review() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_owner uuid;
begin
  select owner_id into v_owner from public.proposals where id = new.proposal_id;
  delete from public.notifications where proposal_id = new.proposal_id and kind in ('submitted', 'reminder') and read_at is null;
  if new.action = 'submitted' then
    insert into public.notifications (user_id, proposal_id, kind, actor_email, created_at)
      select u.id, new.proposal_id, 'submitted', new.actor_email, new.created_at from auth.users u
        where u.raw_app_meta_data ->> 'proposal_role' in ('approver', 'admin') and u.id not in (v_owner, new.actor_id);
  elsif new.action in ('approved', 'changes_requested') and v_owner <> new.actor_id then
    insert into public.notifications (user_id, proposal_id, kind, actor_email, created_at)
      values (v_owner, new.proposal_id, new.action, new.actor_email, new.created_at);
  end if;
  return null;
exception when others then
  perform app.log(new.proposal_id, 'warning', 'notifications', 'A notification couldn''t be made', sqlerrm);
  return null;
end $$;

-------------------------------------------------------------------------------
-- A review that waits more than a day: the approvers get a reminder in the app and the admin an email.
-- At most once a day, three times in all, and not at the weekend. Any open app asks for this once a minute.
-------------------------------------------------------------------------------
create or replace function public.remind_reviews() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_one   record;
  v_count integer := 0;
begin
  if auth.uid() is null or app.role() = '' then return 0; end if;
  if extract(isodow from now() at time zone 'Africa/Lagos') in (6, 7) then return 0; end if;
  if not pg_try_advisory_xact_lock(hashtext('w3-reminders')) then return 0; end if;       -- someone else is on it
  for v_one in
    select p.id, p.owner_id from public.proposals p
      join lateral (select max(created_at) as at from public.reviews where proposal_id = p.id and action = 'submitted') r on r.at < now() - interval '1 day'
      join lateral (select count(*) as times, max(created_at) as last from public.events where proposal_id = p.id and step = 'reminder' and created_at > r.at) e
        on e.times < 3 and (e.last is null or e.last < now() - interval '1 day')
      where p.status = 'in_review' for update of p skip locked
  loop
    delete from public.notifications where proposal_id = v_one.id and kind in ('submitted', 'reminder') and read_at is null;
    insert into public.notifications (user_id, proposal_id, kind)
      select u.id, v_one.id, 'reminder' from auth.users u where u.raw_app_meta_data ->> 'proposal_role' in ('approver', 'admin') and u.id <> v_one.owner_id;
    -- Nobody did this, so no name is written down. This line is also emailed, so it names no client.
    insert into public.events (proposal_id, severity, step, message)
      values (v_one.id, 'warning', 'reminder', 'A proposal has waited more than a day for review');
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;

-- As in 007, plus reminders.
create or replace function app.worth_alert(e public.events) returns boolean
language sql immutable set search_path = '' as $$
  select e.step <> 'alerts' and (e.severity = 'error' or (e.severity = 'warning' and e.step in ('delivery', 'notifications', 'reminder')))
    and e.message not like 'Add what''s missing in the notes first:%'
$$;

-------------------------------------------------------------------------------
-- Handing a proposal to a colleague, for someone who is away or has left.
-------------------------------------------------------------------------------
create or replace function app.can_write_proposals(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from auth.users u where u.id = p_user and u.raw_app_meta_data ->> 'proposal_role' in ('salesperson', 'admin')
    and u.deleted_at is null and (u.banned_until is null or u.banned_until < now()))
$$;
revoke all on function app.can_write_proposals(uuid) from public, anon, authenticated;

create or replace function public.colleagues() returns table (id uuid, email text)
language sql stable security definer set search_path = '' as $$
  select u.id, u.email::text from auth.users u
    where app.role() in ('salesperson', 'admin') and app.can_write_proposals(u.id) order by u.email limit 200
$$;

-- The owner can hand over their own, an admin anyone's. The name in the text stays: changing it would undo an approval.
-- Codes: not_allowed · not_found · bad_colleague · own_approval · sending · busy
create or replace function public.hand_over(p_proposal_id uuid, p_to uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_row  public.proposals;
  v_last public.reviews;
begin
  if auth.uid() is null or app.role() not in ('salesperson', 'admin') then return jsonb_build_object('ok', false, 'code', 'not_allowed'); end if;
  select * into v_row from public.proposals where id = p_proposal_id and (owner_id = auth.uid() or app.role() = 'admin') for update;
  if v_row.id is null then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  if v_row.owner_id = p_to then return jsonb_build_object('ok', true); end if;
  if p_to is null or not app.can_write_proposals(p_to) then return jsonb_build_object('ok', false, 'code', 'bad_colleague'); end if;
  if v_row.status = 'sending' then return jsonb_build_object('ok', false, 'code', 'sending'); end if;
  if exists (select 1 from public.ai_calls where proposal_id = v_row.id and status = 'running' and started_at > now() - interval '5 minutes') then
    return jsonb_build_object('ok', false, 'code', 'busy');
  end if;
  -- Nobody may end up sending a text that they approved themselves.
  select * into v_last from public.reviews where proposal_id = v_row.id order by id desc limit 1;
  if v_row.status in ('approved', 'send_failed') and v_last.action = 'approved' and v_last.actor_id = p_to then
    return jsonb_build_object('ok', false, 'code', 'own_approval');
  end if;
  update public.proposals set owner_id = p_to, lock_version = lock_version + 1, updated_at = now() where id = v_row.id;
  delete from public.notifications where proposal_id = v_row.id and user_id = p_to and kind in ('submitted', 'reminder');
  if p_to <> auth.uid() then
    insert into public.notifications (user_id, proposal_id, kind, actor_email) values (p_to, v_row.id, 'handed_over', coalesce(auth.jwt() ->> 'email', ''));
  end if;
  perform app.log(v_row.id, 'info', 'handover', 'Handed to ' || (select email from auth.users where id = p_to));
  return jsonb_build_object('ok', true);
end $$;

-------------------------------------------------------------------------------
-- Is a colleague already talking to this client? A salesperson can't see a colleague's proposals,
-- so this says who it is and nothing about the proposal.
-------------------------------------------------------------------------------
create or replace function app.company_key(p text) returns text
language sql immutable set search_path = '' as $$
  select nullif(regexp_replace(regexp_replace(lower(p), '\m(ltd|limited|plc|inc|llc)\M', '', 'g'), '[^[:alnum:]]+', '', 'g'), '')
$$;
revoke all on function app.company_key(text) from public, anon, authenticated;

create or replace function public.client_with_colleague(p_proposal_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select u.email::text from public.proposals mine
    join public.proposals other on other.owner_id <> mine.owner_id and other.updated_at > now() - interval '180 days' and other.outcome is distinct from 'declined'
      and ((mine.client_email <> '' and other.client_email = mine.client_email) or app.company_key(other.company_name) = app.company_key(mine.company_name))
    join auth.users u on u.id = other.owner_id
    where mine.id = p_proposal_id and app.role() <> ''
      and (mine.owner_id = auth.uid() or app.role() = 'admin' or (app.role() = 'approver' and mine.status <> 'draft'))
    order by other.updated_at desc limit 1
$$;

-------------------------------------------------------------------------------
-- Deleting a client's data for good: notes, material, every version, reviews, link and history.
-- What stays is the cost of each Claude request and the count of emails, with nothing about the client,
-- so deleting can't be used to get around the daily limits.
-- A salesperson can delete what no client has seen. After that it is a record, so an admin decides.
-------------------------------------------------------------------------------
alter table public.ai_calls alter column proposal_id drop not null;
alter table public.deliveries alter column proposal_id drop not null;
alter table public.deliveries alter column share_id drop not null;

-- Codes: not_allowed · not_found · sending · busy · admin_deletes · locked
create or replace function public.delete_proposal(p_proposal_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_row public.proposals;
begin
  if auth.uid() is null or app.role() not in ('salesperson', 'admin') then return jsonb_build_object('ok', false, 'code', 'not_allowed'); end if;
  select * into v_row from public.proposals where id = p_proposal_id and (owner_id = auth.uid() or app.role() = 'admin') for update;
  if v_row.id is null then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  if v_row.status = 'sending' then return jsonb_build_object('ok', false, 'code', 'sending'); end if;
  if exists (select 1 from public.ai_calls where proposal_id = v_row.id and status = 'running' and started_at > now() - interval '5 minutes') then
    return jsonb_build_object('ok', false, 'code', 'busy');
  end if;
  if app.role() <> 'admin' then
    if exists (select 1 from public.shares where proposal_id = v_row.id) then return jsonb_build_object('ok', false, 'code', 'admin_deletes'); end if;
    if v_row.status not in ('draft', 'changes_requested') then return jsonb_build_object('ok', false, 'code', 'locked'); end if;
  end if;
  update public.ai_calls set status = case when status = 'running' then 'abandoned' else status end, inputs = '{}', proposal_id = null where proposal_id = v_row.id;
  update public.deliveries set proposal_id = null, share_id = null, recipient = '', reason = '', fingerprint = '' where proposal_id = v_row.id;
  delete from public.proposals where id = v_row.id;
  perform app.log(null, 'info', 'deletion', 'A proposal and its client data were deleted');
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.record_outcome(uuid, text, text), public.remind_reviews(), public.colleagues(), public.hand_over(uuid, uuid),
  public.client_with_colleague(uuid), public.delete_proposal(uuid) from public, anon;
grant execute on function public.record_outcome(uuid, text, text), public.remind_reviews(), public.colleagues(), public.hand_over(uuid, uuid),
  public.client_with_colleague(uuid), public.delete_proposal(uuid) to authenticated;

commit;
notify pgrst, 'reload schema';
