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
