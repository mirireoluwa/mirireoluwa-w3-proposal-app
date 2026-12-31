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
