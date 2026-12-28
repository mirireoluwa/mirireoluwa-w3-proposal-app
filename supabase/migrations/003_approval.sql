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
