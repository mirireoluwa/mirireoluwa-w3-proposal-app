-- Mirireoluwa — Week 3 proposal app: the email to the client.
-- Run after 004_client_link.sql. Safe to run again.
--
-- The rule behind this file: one approval sends one email. The send is claimed here BEFORE the email
-- leaves, so a double click, a second tab or a retry finds it taken. If nobody can say whether the
-- email left, the app says so and a person decides. It never sends again by itself.

begin;

create table if not exists public.deliveries (
  id             uuid primary key default gen_random_uuid(),    -- also goes in the email as its message id
  proposal_id    uuid not null references public.proposals (id) on delete cascade,
  share_id       bigint not null references public.shares (id),
  version_number integer not null,
  fingerprint    text not null,                 -- the approved text that was sent
  recipient      text not null,
  status         text not null default 'sending' check (status in ('sending', 'sent', 'failed', 'unconfirmed')),
  reason         text not null default '' check (char_length(reason) <= 500),   -- plain English, for the team
  actor_id       uuid not null,
  started_at     timestamptz not null default now(),
  finished_at    timestamptz
);
create index if not exists deliveries_proposal on public.deliveries (proposal_id, started_at desc);
create index if not exists deliveries_started on public.deliveries (started_at);
-- One email per link, unless the last try certainly failed. Holds even if the code above it is wrong.
create unique index if not exists deliveries_one_per_link on public.deliveries (share_id) where status <> 'failed';

alter table public.deliveries enable row level security;
revoke all on public.deliveries from public, anon, authenticated;
grant select on public.deliveries to authenticated;
drop policy if exists "read deliveries of visible proposals" on public.deliveries;
create policy "read deliveries of visible proposals" on public.deliveries for select to authenticated
  using (exists (select 1 from public.proposals p where p.id = proposal_id));

-------------------------------------------------------------------------------
-- Claims the send, and makes the client link if there isn't one.
-- p_fingerprint is the approved text on the person's screen.
-- Codes: not_allowed · not_found · sending · already_sent · unconfirmed · not_approved · stale · limit_mail
-------------------------------------------------------------------------------
create or replace function public.start_delivery(p_proposal_id uuid, p_fingerprint text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_row   public.proposals;
  v_share jsonb;
  v_id    uuid;
begin
  if auth.uid() is null or app.role() not in ('salesperson', 'admin') then return jsonb_build_object('ok', false, 'code', 'not_allowed'); end if;
  select * into v_row from public.proposals where id = p_proposal_id and owner_id = auth.uid() for update;
  if v_row.id is null then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  if v_row.status not in ('approved', 'send_failed') then
    return jsonb_build_object('ok', false, 'code', case v_row.status when 'sending' then 'sending' when 'sent' then 'already_sent'
      when 'send_unconfirmed' then 'unconfirmed' else 'not_approved' end);
  end if;
  if v_row.approved_fingerprint is null or v_row.approved_fingerprint is distinct from app.fingerprint(v_row.id) then
    return jsonb_build_object('ok', false, 'code', 'not_approved');
  end if;
  if p_fingerprint is distinct from v_row.approved_fingerprint then return jsonb_build_object('ok', false, 'code', 'stale'); end if;
  -- A stolen sign-in or a fault in the app can't turn this into a mail cannon.
  perform pg_advisory_xact_lock(hashtext('w3-delivery-limit'));
  if (select count(*) from public.deliveries where started_at > now() - interval '1 day') >= 50 then
    return jsonb_build_object('ok', false, 'code', 'limit_mail');
  end if;

  v_share := public.create_share(v_row.id);
  if not (v_share ->> 'ok')::boolean then return v_share; end if;
  insert into public.deliveries (proposal_id, share_id, version_number, fingerprint, recipient, actor_id)
    select v_row.id, s.id, v_row.approved_version, v_row.approved_fingerprint, v_row.client_email, auth.uid()
      from public.shares s where s.token = v_share ->> 'token' returning id into v_id;
  update public.proposals set status = 'sending', updated_at = now() where id = v_row.id;
  -- The email is written from these values, not from what the browser says.
  return jsonb_build_object('ok', true, 'delivery_id', v_id, 'token', v_share ->> 'token', 'client_email', v_row.client_email,
    'client_name', v_row.client_name, 'company_name', v_row.company_name, 'salesperson_name', v_row.salesperson_name);
end $$;

-------------------------------------------------------------------------------
-- Writes down how it ended. Only the first answer counts, except that a clear answer
-- may still replace "not confirmed" when it arrives late.
-- Codes: not_found · not_sending
-------------------------------------------------------------------------------
create or replace function public.finish_delivery(p_delivery_id uuid, p_outcome text, p_reason text default '', p_detail text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_delivery public.deliveries;
  v_status   text;
begin
  if p_outcome is null or p_outcome not in ('sent', 'failed', 'unconfirmed') then raise exception 'unknown outcome' using errcode = '22023'; end if;
  select * into v_delivery from public.deliveries where id = p_delivery_id and actor_id = auth.uid();
  if v_delivery.id is null then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  -- Same order as start_delivery (proposal first), so the two can never wait on each other.
  select status into v_status from public.proposals where id = v_delivery.proposal_id for update;
  select * into v_delivery from public.deliveries where id = p_delivery_id for update;
  if v_status not in ('sending', 'send_unconfirmed') or v_delivery.status not in ('sending', 'unconfirmed') then
    return jsonb_build_object('ok', false, 'code', 'not_sending');
  end if;
  if v_delivery.status = 'unconfirmed' and p_outcome = 'unconfirmed' then return jsonb_build_object('ok', true); end if;
  update public.deliveries set status = p_outcome, reason = left(coalesce(p_reason, ''), 500), finished_at = now() where id = v_delivery.id;
  update public.proposals set status = case p_outcome when 'sent' then 'sent' when 'failed' then 'send_failed' else 'send_unconfirmed' end, updated_at = now()
    where id = v_delivery.proposal_id;
  perform app.log(v_delivery.proposal_id, case p_outcome when 'sent' then 'info' when 'failed' then 'error' else 'warning' end, 'delivery',
    case p_outcome when 'sent' then 'Version ' || v_delivery.version_number || ' emailed to the client'
      when 'failed' then 'The email wasn''t sent. ' || coalesce(p_reason, '') else 'Not sure the email was sent. ' || coalesce(p_reason, '') end, p_detail);
  return jsonb_build_object('ok', true);
end $$;

-- The server can stop between claiming a send and hearing back. After two minutes nobody is waiting any more,
-- so the send becomes "not confirmed". It is never guessed to be sent or failed.
create or replace function public.settle_deliveries() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_one   record;
  v_count integer := 0;
begin
  if auth.uid() is null or app.role() = '' then return 0; end if;
  for v_one in select p.id as proposal_id, d.id as delivery_id from public.proposals p join public.deliveries d on d.proposal_id = p.id and d.status = 'sending'
    where p.status = 'sending' and d.started_at < now() - interval '2 minutes' order by p.id for update of p skip locked
  loop
    update public.deliveries set status = 'unconfirmed', reason = 'The app stopped before the mail server answered.', finished_at = now() where id = v_one.delivery_id and status = 'sending';
    continue when not found;
    update public.proposals set status = 'send_unconfirmed', updated_at = now() where id = v_one.proposal_id;
    perform app.log(v_one.proposal_id, 'warning', 'delivery', 'Not sure the email was sent. The app stopped before the mail server answered.');
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;

-- A person looked in the Sent folder, or asked the client.
-- Codes: not_allowed · not_found · not_unconfirmed
create or replace function public.resolve_delivery(p_proposal_id uuid, p_arrived boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_row public.proposals;
begin
  if auth.uid() is null or app.role() not in ('salesperson', 'admin') then return jsonb_build_object('ok', false, 'code', 'not_allowed'); end if;
  if p_arrived is null then raise exception 'an answer is needed' using errcode = '22023'; end if;
  select * into v_row from public.proposals where id = p_proposal_id and owner_id = auth.uid() for update;
  if v_row.id is null then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  if v_row.status <> 'send_unconfirmed' then return jsonb_build_object('ok', false, 'code', 'not_unconfirmed'); end if;
  update public.deliveries set status = case when p_arrived then 'sent' else 'failed' end,
    reason = case when p_arrived then 'Confirmed by hand.' else 'Checked by hand: it never left.' end, finished_at = now()
    where proposal_id = v_row.id and status = 'unconfirmed';
  update public.proposals set status = case when p_arrived then 'sent' else 'send_failed' end, updated_at = now() where id = v_row.id;
  perform app.log(v_row.id, 'info', 'delivery', case when p_arrived then 'Confirmed by hand that the email was sent' else 'Confirmed by hand that the email was not sent' end);
  return jsonb_build_object('ok', true);
end $$;

-------------------------------------------------------------------------------
-- take_back, now also for a proposal that failed to send (a wrong address, say) or that the client
-- wants changed. Either way the approval is cancelled and the client's link stops working.
-------------------------------------------------------------------------------
create or replace function public.take_back(p_proposal_id uuid, p_from text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_row  public.proposals;
  v_last text;
begin
  if auth.uid() is null or app.role() not in ('salesperson', 'admin') then return jsonb_build_object('ok', false, 'code', 'not_allowed'); end if;
  select * into v_row from public.proposals where id = p_proposal_id and owner_id = auth.uid() for update;
  if v_row.id is null then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  if v_row.status in ('draft', 'changes_requested') then return jsonb_build_object('ok', true); end if;   -- already back
  -- p_from is what the person saw. An approval that arrived a moment ago is not thrown away by an old button.
  if v_row.status is distinct from p_from or p_from not in ('in_review', 'approved', 'send_failed', 'sent') then
    return jsonb_build_object('ok', false, 'code', case when p_from = 'in_review' then 'not_in_review' when v_row.status in ('sending', 'send_unconfirmed') then 'sending' else 'not_approved' end);
  end if;
  -- If a colleague's requested changes are still open, their notes stay in view.
  select action into v_last from public.reviews where proposal_id = v_row.id and action in ('changes_requested', 'approved') order by id desc limit 1;
  update public.shares set closed_at = now() where proposal_id = v_row.id and closed_at is null;
  update public.proposals set status = case when v_last = 'changes_requested' then 'changes_requested' else 'draft' end,
    review_fingerprint = null, approved_version = null, approved_fingerprint = null, updated_at = now() where id = v_row.id;
  perform app.add_review(v_row, case p_from when 'in_review' then 'withdrawn' else 'reopened' end, '', '{}', v_row.review_fingerprint);
  perform app.log(v_row.id, 'info', 'review', case p_from when 'in_review' then 'Taken back from review'
    when 'sent' then 'Reopened after it was sent. The client''s link is closed' else 'Reopened for changes, which cancelled the approval' end);
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.start_delivery(uuid, text), public.finish_delivery(uuid, text, text, text), public.settle_deliveries(),
  public.resolve_delivery(uuid, boolean), public.take_back(uuid, text) from public, anon;
grant execute on function public.start_delivery(uuid, text), public.finish_delivery(uuid, text, text, text), public.settle_deliveries(),
  public.resolve_delivery(uuid, boolean), public.take_back(uuid, text) to authenticated;

commit;
