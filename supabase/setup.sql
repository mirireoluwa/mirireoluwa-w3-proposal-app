-- Everything a new database needs, made from supabase/migrations by "npm run setup-sql". Don't edit it by hand.
-- Paste it all into the Supabase SQL Editor and press Run.

-- ===== 001_core.sql =====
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

-- ===== 002_drafting.sql =====
-- Mirireoluwa — Week 3 proposal app: supporting material, proposal versions and Claude calls.
-- Run after 001_core.sql. Safe to run again.

begin;

-------------------------------------------------------------------------------
-- Tables
-------------------------------------------------------------------------------
create table if not exists public.source_materials (
  id          uuid primary key default gen_random_uuid(),
  proposal_id uuid not null references public.proposals (id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 160),
  body        text not null check (char_length(body) between 1 and 30000),
  body_hash   text not null,
  created_at  timestamptz not null default now(),
  unique (proposal_id, body_hash)               -- the same text is never added twice
);

create table if not exists public.ai_calls (
  id            uuid primary key default gen_random_uuid(),
  proposal_id   uuid not null references public.proposals (id) on delete cascade,
  actor_id      uuid not null,
  purpose       text not null check (purpose in ('draft', 'rewrite')),
  section       text,
  model         text not null,
  status        text not null default 'running' check (status in ('running', 'ok', 'failed', 'discarded', 'abandoned')),
  base_version  integer,                        -- the version on screen when the call started
  inputs        jsonb not null,                 -- the notes Claude was given
  input_tokens  integer,
  output_tokens integer,
  cost_usd      numeric(10, 6),
  duration_ms   integer,
  error_code    text,
  started_at    timestamptz not null default now(),
  finished_at   timestamptz
);
-- One call at a time per proposal. The database enforces it, so a double click cannot pay twice.
create unique index if not exists ai_calls_one_running on public.ai_calls (proposal_id) where status = 'running';
create index if not exists ai_calls_started on public.ai_calls (started_at desc);

-- Versions are only ever added, never changed. Nothing a person or Claude wrote is lost.
create table if not exists public.proposal_versions (
  id          bigint generated always as identity primary key,
  proposal_id uuid not null references public.proposals (id) on delete cascade,
  number      integer not null,
  kind        text not null check (kind in ('draft', 'rewrite', 'edit', 'restore')),
  changed     text,                             -- section key, or the restored version's number
  sections    jsonb not null,
  facts       jsonb not null default '[]',      -- facts taken from the material, each with its quote
  questions   jsonb not null default '[]',      -- what Claude suggests asking the client
  inputs      jsonb not null,                   -- the notes this text was based on
  ai_call_id  uuid references public.ai_calls (id) on delete set null,
  author_id   uuid not null,
  created_at  timestamptz not null default now(),
  unique (proposal_id, number)
);
alter table public.proposals add column if not exists current_version integer;

alter table public.source_materials  enable row level security;
alter table public.ai_calls          enable row level security;
alter table public.proposal_versions enable row level security;
revoke all on public.source_materials, public.ai_calls, public.proposal_versions from public, anon, authenticated;
grant select on public.source_materials, public.ai_calls, public.proposal_versions to authenticated;

-- The inner queries run under the proposals policy: whoever can see a proposal can see its parts.
drop policy if exists "read material of visible proposals" on public.source_materials;
create policy "read material of visible proposals" on public.source_materials for select to authenticated
  using (exists (select 1 from public.proposals p where p.id = proposal_id));
drop policy if exists "read versions of visible proposals" on public.proposal_versions;
create policy "read versions of visible proposals" on public.proposal_versions for select to authenticated
  using (exists (select 1 from public.proposals p where p.id = proposal_id));
drop policy if exists "read own calls" on public.ai_calls;
create policy "read own calls" on public.ai_calls for select to authenticated
  using ((select app.role()) = 'admin' or actor_id = (select auth.uid()));

-------------------------------------------------------------------------------
-- Internal helpers
-------------------------------------------------------------------------------
create or replace function app.section_keys() returns text[] language sql immutable set search_path = '' as $$
  select array['introduction', 'project_scope', 'recommended_approach', 'deliverables', 'timeline', 'pricing', 'next_steps']
$$;

-- Finds a proposal the caller may edit and holds it until the transaction ends.
create or replace function app.editable(p_proposal_id uuid, out v_row public.proposals, out v_problem text)
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or app.role() not in ('salesperson', 'admin') then v_problem := 'not_allowed'; return; end if;
  select * into v_row from public.proposals where id = p_proposal_id and owner_id = auth.uid() for update;
  if v_row.id is null then v_problem := 'not_found';
  elsif v_row.status not in ('draft', 'changes_requested') then v_problem := 'locked';
  end if;
end $$;

create or replace function app.add_version(
  p_proposal_id uuid, p_kind text, p_changed text, p_sections jsonb, p_facts jsonb, p_questions jsonb, p_inputs jsonb, p_call uuid
) returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_number integer;
  v_key    text;
begin
  foreach v_key in array app.section_keys() loop
    if coalesce(jsonb_typeof(p_sections -> v_key), '') <> 'string' or char_length(p_sections ->> v_key) > 8000 then
      raise exception 'section % is missing or too long', v_key using errcode = '23514';
    end if;
  end loop;
  if octet_length(p_facts::text) > 60000 or octet_length(p_questions::text) > 20000 then
    raise exception 'facts or questions are too long' using errcode = '23514';
  end if;
  select coalesce(max(number), 0) + 1 into v_number from public.proposal_versions where proposal_id = p_proposal_id;
  insert into public.proposal_versions (proposal_id, number, kind, changed, sections, facts, questions, inputs, ai_call_id, author_id)
  values (p_proposal_id, v_number, p_kind, p_changed, p_sections, p_facts, p_questions, p_inputs, p_call, auth.uid());
  update public.proposals set current_version = v_number, updated_at = now() where id = p_proposal_id;
  return v_number;
end $$;

revoke all on function app.section_keys(), app.editable(uuid),
  app.add_version(uuid, text, text, jsonb, jsonb, jsonb, jsonb, uuid) from public, anon, authenticated;

-------------------------------------------------------------------------------
-- Supporting material. Codes: not_allowed · not_found · locked · duplicate · too_many
-------------------------------------------------------------------------------
create or replace function public.add_material(p_proposal_id uuid, p_name text, p_body text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_check record;
  v_id    uuid;
begin
  select * into v_check from app.editable(p_proposal_id);
  if v_check.v_problem is not null then return jsonb_build_object('ok', false, 'code', v_check.v_problem); end if;
  if exists (select 1 from public.source_materials where proposal_id = p_proposal_id and body_hash = md5(p_body)) then
    return jsonb_build_object('ok', false, 'code', 'duplicate');
  end if;
  if (select count(*) from public.source_materials where proposal_id = p_proposal_id) >= 5 then
    return jsonb_build_object('ok', false, 'code', 'too_many');
  end if;
  insert into public.source_materials (proposal_id, name, body, body_hash)
    values (p_proposal_id, p_name, p_body, md5(p_body)) returning id into v_id;
  perform app.log(p_proposal_id, 'info', 'material', 'Added material: ' || p_name);
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create or replace function public.remove_material(p_proposal_id uuid, p_material_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_check record;
  v_name  text;
begin
  select * into v_check from app.editable(p_proposal_id);
  if v_check.v_problem is not null then return jsonb_build_object('ok', false, 'code', v_check.v_problem); end if;
  delete from public.source_materials where id = p_material_id and proposal_id = p_proposal_id returning name into v_name;
  if v_name is not null then perform app.log(p_proposal_id, 'info', 'material', 'Removed material: ' || v_name); end if;
  return jsonb_build_object('ok', true);          -- removing twice is fine
end $$;

-------------------------------------------------------------------------------
-- Claude calls
-- start_ai_call claims the proposal and answers with exactly what Claude should be given.
-- Codes: not_allowed · not_found · locked · no_draft · busy · limit_person · limit_team
-------------------------------------------------------------------------------
create or replace function public.start_ai_call(p_proposal_id uuid, p_purpose text, p_section text, p_model text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_check     record;
  v_row       public.proposals;
  v_call      uuid;
  v_materials jsonb;
  v_inputs    jsonb;
  v_midnight  timestamptz := date_trunc('day', now() at time zone 'Africa/Lagos') at time zone 'Africa/Lagos';
begin
  select * into v_check from app.editable(p_proposal_id);
  if v_check.v_problem is not null then return jsonb_build_object('ok', false, 'code', v_check.v_problem); end if;
  v_row := v_check.v_row;
  if p_purpose = 'rewrite' and (v_row.current_version is null or not coalesce(p_section = any (app.section_keys()), false)) then
    return jsonb_build_object('ok', false, 'code', 'no_draft');
  end if;

  -- A call that never reported back (the server stopped) must not block the proposal for good.
  update public.ai_calls set status = 'abandoned', finished_at = now(), error_code = 'no_answer'
    where proposal_id = p_proposal_id and status = 'running' and started_at < now() - interval '5 minutes';
  if found then
    perform app.log(p_proposal_id, 'warning', 'drafting', 'An earlier Claude request never finished, so it was closed');
  end if;
  if exists (select 1 from public.ai_calls where proposal_id = p_proposal_id and status = 'running') then
    return jsonb_build_object('ok', false, 'code', 'busy');
  end if;

  -- Daily limits protect the API budget. The lock stops simultaneous requests slipping past the count.
  perform pg_advisory_xact_lock(hashtext('ai_calls_daily_limit'));
  if (select count(*) from public.ai_calls where actor_id = auth.uid() and started_at >= v_midnight) >= 30 then
    return jsonb_build_object('ok', false, 'code', 'limit_person');
  end if;
  if (select count(*) from public.ai_calls where started_at >= v_midnight) >= 80 then
    return jsonb_build_object('ok', false, 'code', 'limit_team');
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'body', body) order by created_at, id), '[]')
    into v_materials from public.source_materials where proposal_id = p_proposal_id;
  v_inputs := jsonb_build_object(
    'client_name', v_row.client_name, 'client_email', v_row.client_email, 'company_name', v_row.company_name,
    'date_of_call', coalesce(v_row.date_of_call::text, ''), 'salesperson_name', v_row.salesperson_name,
    'client_needs_summary', v_row.client_needs_summary, 'project_scope', v_row.project_scope,
    'goals_and_objectives', v_row.goals_and_objectives, 'recommended_services', v_row.recommended_services,
    'proposed_timeline', v_row.proposed_timeline, 'estimated_pricing', v_row.estimated_pricing,
    'material_ids', (select coalesce(jsonb_agg(m -> 'id'), '[]') from jsonb_array_elements(v_materials) m));

  insert into public.ai_calls (proposal_id, actor_id, purpose, section, model, base_version, inputs)
    values (p_proposal_id, auth.uid(), p_purpose, p_section, p_model, v_row.current_version, v_inputs)
    returning id into v_call;
  return jsonb_build_object('ok', true, 'call_id', v_call, 'inputs', v_inputs, 'materials', v_materials,
    'sections', (select sections from public.proposal_versions
                 where proposal_id = p_proposal_id and number = v_row.current_version));
end $$;

-- Records how the call went and saves its text in the same transaction.
-- Codes: not_running · locked · stale (someone changed the text while Claude was writing)
create or replace function public.finish_ai_call(
  p_call_id uuid, p_sections jsonb, p_facts jsonb, p_questions jsonb, p_usage jsonb,
  p_error_code text default null, p_message text default null, p_detail text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_call   public.ai_calls;
  v_row    public.proposals;
  v_base   public.proposal_versions;
  v_now    public.proposal_versions;
  v_code   text;
  v_number integer;
begin
  select * into v_call from public.ai_calls where id = p_call_id and actor_id = auth.uid();
  if v_call.id is null then return jsonb_build_object('ok', false, 'code', 'not_running'); end if;
  -- Same order as start_ai_call (proposal, then call), so the two can never wait on each other.
  select * into v_row from public.proposals where id = v_call.proposal_id for update;
  select * into v_call from public.ai_calls where id = p_call_id for update;
  if v_call.status <> 'running' then return jsonb_build_object('ok', false, 'code', 'not_running'); end if;

  if p_error_code is null then
    select * into v_now  from public.proposal_versions where proposal_id = v_row.id and number = v_row.current_version;
    select * into v_base from public.proposal_versions where proposal_id = v_row.id and number = v_call.base_version;
    if v_row.status not in ('draft', 'changes_requested') then v_code := 'locked';
    elsif v_call.purpose = 'draft' and v_row.current_version is distinct from v_call.base_version then v_code := 'stale';
    elsif v_call.purpose = 'rewrite' and v_now.sections -> v_call.section is distinct from v_base.sections -> v_call.section then v_code := 'stale';
    elsif v_call.purpose = 'draft' then
      v_number := app.add_version(v_row.id, 'draft', null, p_sections, p_facts, p_questions, v_call.inputs, v_call.id);
    else
      -- Only the one section changes. Everything else comes from the newest text, including edits made meanwhile.
      v_number := app.add_version(v_row.id, 'rewrite', v_call.section,
        v_now.sections || jsonb_build_object(v_call.section, p_sections -> v_call.section),
        (select coalesce(jsonb_agg(f), '[]') from jsonb_array_elements(v_now.facts) f where f ->> 'section' <> v_call.section) || p_facts,
        v_now.questions, v_now.inputs, v_call.id);
    end if;
  end if;

  update public.ai_calls set
    status = case when p_error_code is not null then 'failed' when v_code is not null then 'discarded' else 'ok' end,
    model = coalesce(p_usage ->> 'model', model), input_tokens = (p_usage ->> 'input_tokens')::integer,
    output_tokens = (p_usage ->> 'output_tokens')::integer, cost_usd = (p_usage ->> 'cost_usd')::numeric,
    duration_ms = (p_usage ->> 'duration_ms')::integer, error_code = coalesce(p_error_code, v_code), finished_at = now()
  where id = p_call_id;

  if p_error_code is not null then
    perform app.log(v_row.id, 'error', 'drafting', coalesce(p_message, 'Claude request failed'), p_detail);
    return jsonb_build_object('ok', true);
  elsif v_code is not null then
    perform app.log(v_row.id, 'warning', 'drafting', 'Claude''s text was not used because the proposal changed while it was writing');
    return jsonb_build_object('ok', false, 'code', v_code);
  end if;
  perform app.log(v_row.id, 'info', 'drafting', case v_call.purpose when 'draft' then 'Claude wrote version ' else 'Claude rewrote one section in version ' end || v_number);
  return jsonb_build_object('ok', true, 'number', v_number);
end $$;

-------------------------------------------------------------------------------
-- A person's own changes. Codes: not_allowed · not_found · locked · no_draft · stale
-------------------------------------------------------------------------------
create or replace function public.save_section(p_proposal_id uuid, p_section text, p_old text, p_new text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_check  record;
  v_now    public.proposal_versions;
  v_number integer;
begin
  select * into v_check from app.editable(p_proposal_id);
  if v_check.v_problem is not null then return jsonb_build_object('ok', false, 'code', v_check.v_problem); end if;
  select * into v_now from public.proposal_versions
    where proposal_id = p_proposal_id and number = (v_check.v_row).current_version;
  if v_now.id is null or not coalesce(p_section = any (app.section_keys()), false) then
    return jsonb_build_object('ok', false, 'code', 'no_draft');
  end if;
  if v_now.sections ->> p_section = p_new then return jsonb_build_object('ok', true, 'number', v_now.number); end if;
  if v_now.sections ->> p_section is distinct from p_old then return jsonb_build_object('ok', false, 'code', 'stale'); end if;
  v_number := app.add_version(p_proposal_id, 'edit', p_section, v_now.sections || jsonb_build_object(p_section, p_new),
    v_now.facts, v_now.questions, v_now.inputs, null);
  perform app.log(p_proposal_id, 'info', 'editing', 'One section edited by hand in version ' || v_number);
  return jsonb_build_object('ok', true, 'number', v_number);
end $$;

create or replace function public.restore_version(p_proposal_id uuid, p_number integer, p_current integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_check  record;
  v_old    public.proposal_versions;
  v_number integer;
begin
  select * into v_check from app.editable(p_proposal_id);
  if v_check.v_problem is not null then return jsonb_build_object('ok', false, 'code', v_check.v_problem); end if;
  if (v_check.v_row).current_version is distinct from p_current then return jsonb_build_object('ok', false, 'code', 'stale'); end if;
  select * into v_old from public.proposal_versions where proposal_id = p_proposal_id and number = p_number;
  if v_old.id is null then return jsonb_build_object('ok', false, 'code', 'no_draft'); end if;
  v_number := app.add_version(p_proposal_id, 'restore', p_number::text, v_old.sections, v_old.facts, v_old.questions, v_old.inputs, null);
  perform app.log(p_proposal_id, 'info', 'editing', 'Version ' || p_number || ' brought back as version ' || v_number);
  return jsonb_build_object('ok', true, 'number', v_number);
end $$;

revoke all on function public.add_material(uuid, text, text), public.remove_material(uuid, uuid),
  public.start_ai_call(uuid, text, text, text),
  public.finish_ai_call(uuid, jsonb, jsonb, jsonb, jsonb, text, text, text),
  public.save_section(uuid, text, text, text), public.restore_version(uuid, integer, integer) from public, anon;
grant execute on function public.add_material(uuid, text, text), public.remove_material(uuid, uuid),
  public.start_ai_call(uuid, text, text, text),
  public.finish_ai_call(uuid, jsonb, jsonb, jsonb, jsonb, text, text, text),
  public.save_section(uuid, text, text, text), public.restore_version(uuid, integer, integer) to authenticated;

commit;

-- ===== 003_approval.sql =====
-- Mirireoluwa — Week 3 proposal app: a colleague approves before anything can reach the client.
-- Run after 002_drafting.sql. Safe to run again.
--
-- The rule behind this file: an approval belongs to one exact text, for one exact client.
-- Both are turned into a fingerprint. If a single character changes, the fingerprint changes
-- and the approval no longer counts. Nobody can approve their own proposal.

begin;

alter table public.proposals add column if not exists review_fingerprint   text;  -- what the approver is looking at
alter table public.proposals add column if not exists approved_version     integer;
alter table public.proposals add column if not exists approved_fingerprint text;

-- Every step of the review. Rows are only ever added.
create table if not exists public.reviews (
  id             bigint generated always as identity primary key,
  proposal_id    uuid not null references public.proposals (id) on delete cascade,
  version_number integer not null,
  action         text not null check (action in ('submitted', 'withdrawn', 'changes_requested', 'approved', 'reopened')),
  comment        text not null default '' check (char_length(comment) <= 2000),
  notes          jsonb not null default '{}',     -- section key: what should change there
  fingerprint    text not null,
  actor_id       uuid not null,
  actor_email    text not null default '',
  created_at     timestamptz not null default now()
);
create index if not exists reviews_proposal on public.reviews (proposal_id, id desc);

alter table public.reviews enable row level security;
revoke all on public.reviews from public, anon, authenticated;
grant select on public.reviews to authenticated;
drop policy if exists "read reviews of visible proposals" on public.reviews;
create policy "read reviews of visible proposals" on public.reviews for select to authenticated
  using (exists (select 1 from public.proposals p where p.id = proposal_id));

-------------------------------------------------------------------------------
-- Internal helpers
-------------------------------------------------------------------------------
-- Everything the client would receive, and who would receive it.
create or replace function app.fingerprint(p_proposal_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select encode(sha256(convert_to(jsonb_build_array(p.id, v.number, v.sections, p.client_name, p.client_email,
      p.company_name, p.salesperson_name, p.date_of_call)::text, 'UTF8')), 'hex')
  from public.proposals p join public.proposal_versions v on v.proposal_id = p.id and v.number = p.current_version
  where p.id = p_proposal_id
$$;

create or replace function app.add_review(p_row public.proposals, p_action text, p_comment text, p_notes jsonb, p_fingerprint text)
returns void language sql security definer set search_path = '' as $$
  insert into public.reviews (proposal_id, version_number, action, comment, notes, fingerprint, actor_id, actor_email)
  values (p_row.id, p_row.current_version, p_action, p_comment, p_notes, p_fingerprint, auth.uid(), coalesce(auth.jwt() ->> 'email', ''))
$$;
revoke all on function app.fingerprint(uuid), app.add_review(public.proposals, text, text, jsonb, text) from public, anon, authenticated;

-------------------------------------------------------------------------------
-- The salesperson's steps
-- Codes: not_allowed · not_found · locked · no_draft · busy · stale · not_ready · not_in_review · not_approved
-------------------------------------------------------------------------------
-- The app checks the text against the notes first, then names exactly what it checked.
-- If the text, notes or material changed in between, the answer is "stale".
create or replace function public.submit_for_review(p_proposal_id uuid, p_version integer, p_lock_version integer, p_materials uuid[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_check record;
  v_row   public.proposals;
  v_text  jsonb;
  v_print text;
begin
  select * into v_check from app.editable(p_proposal_id);
  if v_check.v_problem is not null then return jsonb_build_object('ok', false, 'code', v_check.v_problem); end if;
  v_row := v_check.v_row;
  select sections into v_text from public.proposal_versions where proposal_id = v_row.id and number = v_row.current_version;
  if v_text is null then return jsonb_build_object('ok', false, 'code', 'no_draft'); end if;
  if exists (select 1 from public.ai_calls where proposal_id = v_row.id and status = 'running' and started_at > now() - interval '5 minutes') then
    return jsonb_build_object('ok', false, 'code', 'busy');
  end if;
  if v_row.current_version is distinct from p_version or v_row.lock_version is distinct from p_lock_version
    or (select coalesce(array_agg(id order by id), '{}') from public.source_materials where proposal_id = v_row.id)
       is distinct from (select coalesce(array_agg(m order by m), '{}') from unnest(p_materials) m) then
    return jsonb_build_object('ok', false, 'code', 'stale');
  end if;
  -- The basics are checked here as well, so skipping the app does not skip them.
  if v_row.client_name = '' or v_row.company_name = '' or v_row.client_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'
    or exists (select 1 from jsonb_each_text(v_text) t where trim(t.value) = '' or t.value ~* '\[to confirm') then
    return jsonb_build_object('ok', false, 'code', 'not_ready');
  end if;
  v_print := app.fingerprint(v_row.id);
  update public.proposals set status = 'in_review', review_fingerprint = v_print, approved_version = null, approved_fingerprint = null, updated_at = now()
    where id = v_row.id;
  perform app.add_review(v_row, 'submitted', '', '{}', v_print);
  perform app.log(v_row.id, 'info', 'review', 'Version ' || v_row.current_version || ' submitted for review');
  return jsonb_build_object('ok', true);
end $$;

-- Takes a proposal back to the salesperson: from review, or after approval, which cancels the approval.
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
  if v_row.status <> p_from or p_from not in ('in_review', 'approved') then
    return jsonb_build_object('ok', false, 'code', case p_from when 'in_review' then 'not_in_review' else 'not_approved' end);
  end if;
  -- If a colleague's requested changes are still open, their notes stay in view.
  select action into v_last from public.reviews where proposal_id = v_row.id and action in ('changes_requested', 'approved') order by id desc limit 1;
  update public.proposals set status = case when v_last = 'changes_requested' then 'changes_requested' else 'draft' end,
    review_fingerprint = null, approved_version = null, approved_fingerprint = null, updated_at = now() where id = v_row.id;
  perform app.add_review(v_row, case p_from when 'approved' then 'reopened' else 'withdrawn' end, '', '{}', v_row.review_fingerprint);
  perform app.log(v_row.id, 'info', 'review', case p_from when 'approved' then 'Reopened for changes, which cancelled the approval' else 'Taken back from review' end);
  return jsonb_build_object('ok', true);
end $$;

-------------------------------------------------------------------------------
-- The approver's decision. p_fingerprint is the text they were looking at.
-- Codes: not_allowed · not_found · own_proposal · not_in_review · stale · needs_comment
-------------------------------------------------------------------------------
create or replace function public.decide_review(p_proposal_id uuid, p_fingerprint text, p_decision text, p_comment text default '', p_notes jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_row     public.proposals;
  v_last    public.reviews;
  v_comment text := trim(coalesce(p_comment, ''));
  v_notes   jsonb;
begin
  if auth.uid() is null or app.role() not in ('approver', 'admin') then return jsonb_build_object('ok', false, 'code', 'not_allowed'); end if;
  if p_decision is null or p_decision not in ('approved', 'changes_requested') then raise exception 'unknown decision' using errcode = '22023'; end if;
  select * into v_row from public.proposals where id = p_proposal_id for update;
  if v_row.id is null or (v_row.status = 'draft' and app.role() <> 'admin') then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  if v_row.owner_id = auth.uid() then return jsonb_build_object('ok', false, 'code', 'own_proposal'); end if;

  -- The same decision sent twice (a double click, a retry) counts once.
  select * into v_last from public.reviews where proposal_id = v_row.id order by id desc limit 1;
  if v_row.status = p_decision and v_last.action = p_decision and v_last.actor_id = auth.uid() and v_last.fingerprint = p_fingerprint then
    return jsonb_build_object('ok', true);
  end if;
  -- An approver may also change their mind after approving, until it is sent.
  if not (v_row.status = 'in_review' or (v_row.status = 'approved' and p_decision = 'changes_requested')) then
    return jsonb_build_object('ok', false, 'code', 'not_in_review');
  end if;
  if p_fingerprint is distinct from v_row.review_fingerprint or v_row.review_fingerprint is distinct from app.fingerprint(v_row.id) then
    return jsonb_build_object('ok', false, 'code', 'stale');
  end if;

  if p_decision = 'approved' then
    update public.proposals set status = 'approved', approved_version = v_row.current_version, approved_fingerprint = v_row.review_fingerprint, updated_at = now()
      where id = v_row.id;
    perform app.add_review(v_row, 'approved', '', '{}', p_fingerprint);
    perform app.log(v_row.id, 'info', 'review', 'Version ' || v_row.current_version || ' approved');
  else
    select coalesce(jsonb_object_agg(n.key, left(trim(n.value), 1000)), '{}') into v_notes
      from jsonb_each_text(coalesce(p_notes, '{}')) n where n.key = any (app.section_keys()) and trim(n.value) <> '';
    if v_comment = '' and v_notes = '{}' then return jsonb_build_object('ok', false, 'code', 'needs_comment'); end if;
    update public.proposals set status = 'changes_requested', review_fingerprint = null, approved_version = null, approved_fingerprint = null, updated_at = now()
      where id = v_row.id;
    perform app.add_review(v_row, 'changes_requested', left(v_comment, 2000), v_notes, p_fingerprint);
    perform app.log(v_row.id, 'info', 'review', 'Changes requested on version ' || v_row.current_version);
  end if;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.submit_for_review(uuid, integer, integer, uuid[]), public.take_back(uuid, text),
  public.decide_review(uuid, text, text, text, jsonb) from public, anon;
grant execute on function public.submit_for_review(uuid, integer, integer, uuid[]), public.take_back(uuid, text),
  public.decide_review(uuid, text, text, text, jsonb) to authenticated;

commit;

-- ===== 004_client_link.sql =====
-- Mirireoluwa — Week 3 proposal app: the private link a client opens.
-- Run after 003_approval.sql. Safe to run again.
--
-- The rule behind this file: a link shows one approved text and nothing else. It is checked every
-- time it is opened. If the approval is cancelled, or anything the client would see has changed,
-- the link stops working by itself.

begin;

create table if not exists public.shares (
  id             bigint generated always as identity primary key,
  proposal_id    uuid not null references public.proposals (id) on delete cascade,
  version_number integer not null,
  fingerprint    text not null,                 -- the approved text this link shows
  -- 244 random bits, so it can't be guessed.
  token          text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  created_by     uuid not null,
  created_at     timestamptz not null default now(),
  expires_at     timestamptz not null default now() + interval '30 days',
  closed_at      timestamptz
);
-- One open link per proposal, whatever happens at the same moment.
create unique index if not exists shares_one_open on public.shares (proposal_id) where closed_at is null;

alter table public.shares enable row level security;
revoke all on public.shares from public, anon, authenticated;
grant select on public.shares to authenticated;
-- Whoever holds the link can read the proposal, so only the person who sends it sees it.
drop policy if exists "read links of own proposals" on public.shares;
create policy "read links of own proposals" on public.shares for select to authenticated
  using ((select app.role()) = 'admin' or exists (select 1 from public.proposals p where p.id = proposal_id and p.owner_id = (select auth.uid())));

-- True while the link may be opened.
create or replace function app.share_open(p_share public.shares) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_share.closed_at is null and p_share.expires_at > now() and exists (
    select 1 from public.proposals p where p.id = p_share.proposal_id
      and p.approved_fingerprint = p_share.fingerprint and app.fingerprint(p.id) = p_share.fingerprint)
$$;
revoke all on function app.share_open(public.shares) from public, anon, authenticated;

-- Makes the link, or gives back the one that is already open. A double click makes one link.
-- Codes: not_allowed · not_found · not_approved
create or replace function public.create_share(p_proposal_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_row   public.proposals;
  v_share public.shares;
begin
  if auth.uid() is null or app.role() not in ('salesperson', 'admin') then return jsonb_build_object('ok', false, 'code', 'not_allowed'); end if;
  select * into v_row from public.proposals where id = p_proposal_id and owner_id = auth.uid() for update;
  if v_row.id is null then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  if v_row.approved_fingerprint is null or v_row.approved_fingerprint is distinct from app.fingerprint(v_row.id) then
    return jsonb_build_object('ok', false, 'code', 'not_approved');
  end if;
  select * into v_share from public.shares where proposal_id = v_row.id and closed_at is null;
  if v_share.id is not null then
    if app.share_open(v_share) then return jsonb_build_object('ok', true, 'token', v_share.token); end if;
    update public.shares set closed_at = now() where id = v_share.id;
  end if;
  insert into public.shares (proposal_id, version_number, fingerprint, created_by)
    values (v_row.id, v_row.approved_version, v_row.approved_fingerprint, auth.uid()) returning * into v_share;
  perform app.log(v_row.id, 'info', 'client_link', 'Client link made for version ' || v_row.approved_version);
  return jsonb_build_object('ok', true, 'token', v_share.token);
end $$;

-- For a link that went to the wrong person.
create or replace function public.close_share(p_proposal_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_row public.proposals;
begin
  if auth.uid() is null or app.role() not in ('salesperson', 'admin') then return jsonb_build_object('ok', false, 'code', 'not_allowed'); end if;
  select * into v_row from public.proposals where id = p_proposal_id and owner_id = auth.uid() for update;
  if v_row.id is null then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  update public.shares set closed_at = now() where proposal_id = v_row.id and closed_at is null;
  if found then perform app.log(v_row.id, 'info', 'client_link', 'Client link closed'); end if;
  return jsonb_build_object('ok', true);
end $$;

-- What the client sees. Works without signing in, and gives nothing but the proposal itself:
-- no notes, no email address, no history. Every link that isn't open gets the same answer.
create or replace function public.open_share(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_share public.shares;
begin
  select * into v_share from public.shares where token = p_token;
  if v_share.id is null or not app.share_open(v_share) then return null; end if;
  return (select jsonb_build_object('client_name', p.client_name, 'company_name', p.company_name, 'salesperson_name', p.salesperson_name,
      'date_of_call', p.date_of_call, 'sections', v.sections)
    from public.proposals p join public.proposal_versions v on v.proposal_id = p.id and v.number = v_share.version_number
    where p.id = v_share.proposal_id);
end $$;

revoke all on function public.create_share(uuid), public.close_share(uuid), public.open_share(text) from public, anon;
grant execute on function public.create_share(uuid), public.close_share(uuid) to authenticated;
grant execute on function public.open_share(text) to anon, authenticated;

commit;

-- ===== 005_delivery.sql =====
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

-- ===== 006_notifications.sql =====
-- Mirireoluwa — Week 3 proposal app: tells each person when a proposal needs them.
-- Run after 005_delivery.sql. Safe to run again.
--
-- The rule behind this file: the database writes the notification in the same step as the change
-- it is about, so neither can happen without the other. Nobody is told about their own actions.

begin;

create table if not exists public.notifications (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references auth.users (id) on delete cascade,
  proposal_id uuid not null references public.proposals (id) on delete cascade,
  kind        text not null check (kind in ('submitted', 'approved', 'changes_requested', 'sent', 'unconfirmed')),
  actor_email text not null default '',
  created_at  timestamptz not null default now(),
  read_at     timestamptz
);
create index if not exists notifications_newest on public.notifications (user_id, id desc);

alter table public.notifications enable row level security;
revoke all on public.notifications from public, anon, authenticated;
grant select on public.notifications to authenticated;
drop policy if exists "read own notifications" on public.notifications;
create policy "read own notifications" on public.notifications for select to authenticated using (user_id = (select auth.uid()));

-- A review step was taken.
create or replace function app.notify_review() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_owner uuid;
begin
  select owner_id into v_owner from public.proposals where id = new.proposal_id;
  -- Whatever happened, "waiting for you" is out of date now.
  delete from public.notifications where proposal_id = new.proposal_id and kind = 'submitted' and read_at is null;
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
  -- A review must never fail because of a notification. The problem is logged instead.
  perform app.log(new.proposal_id, 'warning', 'notifications', 'A notification couldn''t be made', sqlerrm);
  return null;
end $$;

-- An email went out, or nobody knows.
create or replace function app.notify_delivery() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'sent' then
    -- The colleague who approved it hears how it ended.
    insert into public.notifications (user_id, proposal_id, kind)
      select r.actor_id, new.proposal_id, 'sent' from public.reviews r
        where r.proposal_id = new.proposal_id and r.action = 'approved' and r.actor_id <> new.actor_id order by r.id desc limit 1;
  elsif new.status = 'unconfirmed' then
    insert into public.notifications (user_id, proposal_id, kind) values (new.actor_id, new.proposal_id, 'unconfirmed');
  end if;
  return null;
exception when others then
  perform app.log(new.proposal_id, 'warning', 'notifications', 'A notification couldn''t be made', sqlerrm);
  return null;
end $$;
revoke all on function app.notify_review(), app.notify_delivery() from public, anon, authenticated;

drop trigger if exists notify_review on public.reviews;
create trigger notify_review after insert on public.reviews for each row execute function app.notify_review();
drop trigger if exists notify_delivery on public.deliveries;
create trigger notify_delivery after update of status on public.deliveries for each row when (old.status is distinct from new.status) execute function app.notify_delivery();

-- Marks one proposal's notifications as read, or all of them. Only ever the person's own.
create or replace function public.read_notifications(p_proposal_id uuid default null) returns void
language sql security definer set search_path = '' as $$
  update public.notifications set read_at = now()
    where user_id = auth.uid() and read_at is null and (p_proposal_id is null or proposal_id = p_proposal_id)
$$;
revoke all on function public.read_notifications(uuid) from public, anon;
grant execute on function public.read_notifications(uuid) to authenticated;

-- The first time only: proposals that are waiting for someone right now.
insert into public.notifications (user_id, proposal_id, kind, actor_email, created_at)
  select x.user_id, x.proposal_id, x.action, x.actor_email, x.created_at from (
    select u.id as user_id, r.proposal_id, r.action, r.actor_email, r.created_at from public.proposals p
      join lateral (select * from public.reviews where proposal_id = p.id order by id desc limit 1) r on r.action = 'submitted'
      join auth.users u on u.raw_app_meta_data ->> 'proposal_role' in ('approver', 'admin') and u.id not in (p.owner_id, r.actor_id)
      where p.status = 'in_review'
    union all
    select p.owner_id, r.proposal_id, r.action, r.actor_email, r.created_at from public.proposals p
      join lateral (select * from public.reviews where proposal_id = p.id order by id desc limit 1) r on r.action = p.status and r.actor_id <> p.owner_id
      where p.status in ('approved', 'changes_requested')
  ) x where not exists (select 1 from public.notifications) order by x.created_at;

commit;

-- ===== 007_alerts.sql =====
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

-- ===== 008_team.sql =====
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

-- ===== 009_client_problems.sql =====
-- Mirireoluwa — Week 3 proposal app: tells the team when a CLIENT runs into a problem.
-- Run after 008_team.sql. Safe to run again.
--
-- A client has no account, so a PDF that failed for them used to reach only the server's own log.
-- Now it goes to Activity, and from there to the admin's alert email like every other problem.
-- Anyone holding a link can call this, so it takes no wording from them, needs a real link,
-- and writes at most one line per link, per kind, per hour.

begin;

create or replace function public.report_client_problem(p_token text, p_kind text, p_detail text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_id   uuid;
  v_says text := case p_kind when 'pdf' then 'A client couldn''t download the PDF of their proposal.'
                             when 'page' then 'A client couldn''t open their proposal.' end;
begin
  select proposal_id into v_id from public.shares where token = p_token;
  if v_id is null or v_says is null then return; end if;
  perform pg_advisory_xact_lock(hashtext('w3-client-problem' || v_id));
  if exists (select 1 from public.events where proposal_id = v_id and message = v_says and created_at > now() - interval '1 hour') then return; end if;
  perform app.log(v_id, 'error', 'client_link', v_says, left(p_detail, 500));
end $$;

revoke all on function public.report_client_problem(text, text, text) from public;
grant execute on function public.report_client_problem(text, text, text) to anon, authenticated;

commit;

-- ===== 010_read_document.sql =====
-- Mirireoluwa — Week 3 proposal app: lets Claude read a document into the notes form.
-- Run after 009_client_problems.sql. Safe to run again.
--
-- Reading counts towards the same daily limits as writing, and only one Claude request runs per proposal.
-- It never saves notes itself. The answer goes to the form, where a person sees it and can change it.

begin;

alter table public.ai_calls drop constraint if exists ai_calls_purpose_check;
alter table public.ai_calls add constraint ai_calls_purpose_check check (purpose in ('draft', 'rewrite', 'read'));

-- The same function as in 002_drafting.sql, with a third purpose that adds no version.
create or replace function public.finish_ai_call(
  p_call_id uuid, p_sections jsonb, p_facts jsonb, p_questions jsonb, p_usage jsonb,
  p_error_code text default null, p_message text default null, p_detail text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_call   public.ai_calls;
  v_row    public.proposals;
  v_base   public.proposal_versions;
  v_now    public.proposal_versions;
  v_code   text;
  v_number integer;
begin
  select * into v_call from public.ai_calls where id = p_call_id and actor_id = auth.uid();
  if v_call.id is null then return jsonb_build_object('ok', false, 'code', 'not_running'); end if;
  -- Same order as start_ai_call (proposal, then call), so the two can never wait on each other.
  select * into v_row from public.proposals where id = v_call.proposal_id for update;
  select * into v_call from public.ai_calls where id = p_call_id for update;
  if v_call.status <> 'running' then return jsonb_build_object('ok', false, 'code', 'not_running'); end if;

  if p_error_code is null then
    select * into v_now  from public.proposal_versions where proposal_id = v_row.id and number = v_row.current_version;
    select * into v_base from public.proposal_versions where proposal_id = v_row.id and number = v_call.base_version;
    if v_row.status not in ('draft', 'changes_requested') then v_code := 'locked';
    elsif v_call.purpose = 'read' then null;     -- what it found goes back to the form, where the person checks it
    elsif v_call.purpose = 'draft' and v_row.current_version is distinct from v_call.base_version then v_code := 'stale';
    elsif v_call.purpose = 'rewrite' and v_now.sections -> v_call.section is distinct from v_base.sections -> v_call.section then v_code := 'stale';
    elsif v_call.purpose = 'draft' then
      v_number := app.add_version(v_row.id, 'draft', null, p_sections, p_facts, p_questions, v_call.inputs, v_call.id);
    else
      -- Only the one section changes. Everything else comes from the newest text, including edits made meanwhile.
      v_number := app.add_version(v_row.id, 'rewrite', v_call.section,
        v_now.sections || jsonb_build_object(v_call.section, p_sections -> v_call.section),
        (select coalesce(jsonb_agg(f), '[]') from jsonb_array_elements(v_now.facts) f where f ->> 'section' <> v_call.section) || p_facts,
        v_now.questions, v_now.inputs, v_call.id);
    end if;
  end if;

  update public.ai_calls set
    status = case when p_error_code is not null then 'failed' when v_code is not null then 'discarded' else 'ok' end,
    model = coalesce(p_usage ->> 'model', model), input_tokens = (p_usage ->> 'input_tokens')::integer,
    output_tokens = (p_usage ->> 'output_tokens')::integer, cost_usd = (p_usage ->> 'cost_usd')::numeric,
    duration_ms = (p_usage ->> 'duration_ms')::integer, error_code = coalesce(p_error_code, v_code), finished_at = now()
  where id = p_call_id;

  if p_error_code is not null then
    perform app.log(v_row.id, 'error', 'drafting', coalesce(p_message, 'Claude request failed'), p_detail);
    return jsonb_build_object('ok', true);
  elsif v_code is not null then
    perform app.log(v_row.id, 'warning', 'drafting', 'Claude''s text was not used because the proposal changed while it was writing');
    return jsonb_build_object('ok', false, 'code', v_code);
  end if;
  if v_call.purpose = 'read' then
    perform app.log(v_row.id, 'info', 'intake', 'Claude read a document into the notes');
    return jsonb_build_object('ok', true);
  end if;
  perform app.log(v_row.id, 'info', 'drafting', case v_call.purpose when 'draft' then 'Claude wrote version ' else 'Claude rewrote one section in version ' end || v_number);
  return jsonb_build_object('ok', true, 'number', v_number);
end $$;

commit;
