-- Mirireoluwa — Week 3 proposal app: core tables, access rules and intake saving.
-- Run in the Supabase SQL editor. Safe to run again.
--
-- The rule behind this file: a signed-in browser session can READ rows it is allowed to see,
-- but it can never write a table directly. Every write goes through a function that checks
-- who is asking and what state the proposal is in. An app bug therefore cannot skip a check.

begin;

create schema if not exists app;
revoke all on schema app from public, anon;
grant usage on schema app to authenticated;

-- Role lives in app_metadata, which users cannot change themselves.
--   salesperson: writes and sends own proposals
--   approver:    decides on submitted proposals
--   admin:       sees everything, including costs and technical errors
create or replace function app.role() returns text
language sql stable set search_path = '' as $$
  select coalesce((select auth.jwt()) -> 'app_metadata' ->> 'proposal_role', '')
$$;
revoke all on function app.role() from public, anon;
grant execute on function app.role() to authenticated;

-------------------------------------------------------------------------------
-- Tables
-------------------------------------------------------------------------------
create table if not exists public.proposals (
  id                   uuid primary key default gen_random_uuid(),
  owner_id             uuid not null references auth.users (id) on delete restrict,
  -- Made by the browser when the form opens. A repeated "create" finds the same row.
  client_key           uuid not null,
  status               text not null default 'draft' check (status in
                         ('draft', 'in_review', 'changes_requested', 'approved',
                          'sending', 'sent', 'send_failed', 'send_unconfirmed')),
  -- Goes up by one on every change. A save must name the number it started from.
  lock_version         integer not null default 1,

  client_name          text not null default '' check (char_length(client_name) <= 120),
  client_email         text not null default '' check (char_length(client_email) <= 254),
  company_name         text not null default '' check (char_length(company_name) <= 160),
  date_of_call         date,
  salesperson_name     text not null default '' check (char_length(salesperson_name) <= 120),
  client_needs_summary text not null default '' check (char_length(client_needs_summary) <= 6000),
  project_scope        text not null default '' check (char_length(project_scope) <= 6000),
  goals_and_objectives text not null default '' check (char_length(goals_and_objectives) <= 4000),
  recommended_services text not null default '' check (char_length(recommended_services) <= 4000),
  proposed_timeline    text not null default '' check (char_length(proposed_timeline) <= 2000),
  estimated_pricing    text not null default '' check (char_length(estimated_pricing) <= 2000),

  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (owner_id, client_key)
);
create index if not exists proposals_owner_updated on public.proposals (owner_id, updated_at desc);
create index if not exists proposals_status_updated on public.proposals (status, updated_at desc);

create table if not exists public.events (
  id          bigint generated always as identity primary key,
  proposal_id uuid references public.proposals (id) on delete cascade,
  actor_id    uuid,
  severity    text not null default 'info' check (severity in ('info', 'warning', 'error')),
  step        text not null check (char_length(step) <= 60),
  message     text not null check (char_length(message) <= 500),  -- plain English, shown to the team
  detail      text check (char_length(detail) <= 4000),           -- technical, admins only
  created_at  timestamptz not null default now()
);
create index if not exists events_proposal on public.events (proposal_id, id desc);

-------------------------------------------------------------------------------
-- Who can read what
-------------------------------------------------------------------------------
alter table public.proposals enable row level security;
alter table public.events    enable row level security;

revoke all on public.proposals, public.events from public, anon, authenticated;
grant select on public.proposals to authenticated;
grant select (id, proposal_id, actor_id, severity, step, message, created_at)
  on public.events to authenticated;            -- "detail" is deliberately not granted

drop policy if exists "read own or submitted proposals" on public.proposals;
create policy "read own or submitted proposals" on public.proposals for select to authenticated
  using (
    (select app.role()) = 'admin'
    or ((select app.role()) in ('salesperson', 'approver') and owner_id = (select auth.uid()))
    or ((select app.role()) = 'approver' and status <> 'draft')
  );

-- The inner query runs under the proposals policy, so events follow the same visibility.
drop policy if exists "read events of visible proposals" on public.events;
create policy "read events of visible proposals" on public.events for select to authenticated
  using (
    (select app.role()) = 'admin'
    or exists (select 1 from public.proposals p where p.id = proposal_id)
  );

-------------------------------------------------------------------------------
-- Internal helper: write an event
-------------------------------------------------------------------------------
create or replace function app.log(p_proposal uuid, p_severity text, p_step text, p_message text, p_detail text default null)
returns void language sql security definer set search_path = '' as $$
  insert into public.events (proposal_id, actor_id, severity, step, message, detail)
  values (p_proposal, auth.uid(), p_severity, left(p_step, 60), left(p_message, 500), left(p_detail, 4000))
$$;
revoke all on function app.log(uuid, text, text, text, text) from public, anon, authenticated;

-------------------------------------------------------------------------------
-- save_intake: create or update the intake form
-- Answers {ok:true, id, lock_version} or {ok:false, code}. Codes:
--   not_allowed · not_found · stale (someone saved since you opened it) · locked (wrong state) · bad_date
-------------------------------------------------------------------------------
create or replace function public.save_intake(
  p_client_key uuid, p_fields jsonb, p_proposal_id uuid default null, p_expected_version integer default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid  uuid := auth.uid();
  v_date date;
  v_row  public.proposals;
  v_new  public.proposals;
  v_made boolean := false;
begin
  if v_uid is null or app.role() not in ('salesperson', 'admin') then
    return jsonb_build_object('ok', false, 'code', 'not_allowed');
  end if;

  begin
    v_date := nullif(trim(p_fields ->> 'date_of_call'), '')::date;
  exception when others then
    return jsonb_build_object('ok', false, 'code', 'bad_date');
  end;

  if p_proposal_id is null then
    insert into public.proposals (owner_id, client_key) values (v_uid, p_client_key)
      on conflict (owner_id, client_key) do nothing
      returning * into v_row;
    v_made := v_row.id is not null;
    if v_made then
      perform app.log(v_row.id, 'info', 'intake', 'Proposal started');
    end if;
    select * into v_row from public.proposals
      where owner_id = v_uid and client_key = p_client_key for update;
  else
    -- FOR UPDATE makes two saves queue up, so the version check below cannot be raced.
    select * into v_row from public.proposals
      where id = p_proposal_id and owner_id = v_uid for update;
    if v_row.id is null then
      return jsonb_build_object('ok', false, 'code', 'not_found');
    end if;
    if p_expected_version is distinct from v_row.lock_version then
      return jsonb_build_object('ok', false, 'code', 'stale', 'lock_version', v_row.lock_version);
    end if;
  end if;

  if v_row.status not in ('draft', 'changes_requested') then
    return jsonb_build_object('ok', false, 'code', 'locked', 'status', v_row.status);
  end if;

  v_new := v_row;
  v_new.client_name          := trim(coalesce(p_fields ->> 'client_name', ''));
  v_new.client_email         := lower(trim(coalesce(p_fields ->> 'client_email', '')));
  v_new.company_name         := trim(coalesce(p_fields ->> 'company_name', ''));
  v_new.date_of_call         := v_date;
  v_new.salesperson_name     := trim(coalesce(p_fields ->> 'salesperson_name', ''));
  v_new.client_needs_summary := trim(coalesce(p_fields ->> 'client_needs_summary', ''));
  v_new.project_scope        := trim(coalesce(p_fields ->> 'project_scope', ''));
  v_new.goals_and_objectives := trim(coalesce(p_fields ->> 'goals_and_objectives', ''));
  v_new.recommended_services := trim(coalesce(p_fields ->> 'recommended_services', ''));
  v_new.proposed_timeline    := trim(coalesce(p_fields ->> 'proposed_timeline', ''));
  v_new.estimated_pricing    := trim(coalesce(p_fields ->> 'estimated_pricing', ''));

  -- Nothing changed: keep the version number, so a repeated save is harmless.
  if v_new is not distinct from v_row then
    return jsonb_build_object('ok', true, 'id', v_row.id, 'lock_version', v_row.lock_version);
  end if;

  -- A "create" for a proposal that already has different text comes from an old blank form.
  -- Saving it would wipe the newer text.
  if p_proposal_id is null and not v_made then
    return jsonb_build_object('ok', false, 'code', 'stale', 'lock_version', v_row.lock_version);
  end if;

  update public.proposals set
    client_name = v_new.client_name, client_email = v_new.client_email, company_name = v_new.company_name,
    date_of_call = v_new.date_of_call, salesperson_name = v_new.salesperson_name,
    client_needs_summary = v_new.client_needs_summary, project_scope = v_new.project_scope,
    goals_and_objectives = v_new.goals_and_objectives, recommended_services = v_new.recommended_services,
    proposed_timeline = v_new.proposed_timeline, estimated_pricing = v_new.estimated_pricing,
    lock_version = v_row.lock_version + 1, updated_at = now()
  where id = v_row.id;

  return jsonb_build_object('ok', true, 'id', v_row.id, 'lock_version', v_row.lock_version + 1);
end $$;
revoke all on function public.save_intake(uuid, jsonb, uuid, integer) from public, anon;
grant execute on function public.save_intake(uuid, jsonb, uuid, integer) to authenticated;

commit;
