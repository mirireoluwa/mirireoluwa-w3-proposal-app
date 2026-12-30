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
