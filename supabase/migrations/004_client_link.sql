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
