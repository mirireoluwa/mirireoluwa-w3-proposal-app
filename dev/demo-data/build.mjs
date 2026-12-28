// Writes supabase/demo-data.sql from the cases beside this file. Run: node dev/demo-data/build.mjs
import { writeFileSync } from "node:fs";
import { CASES, SALESPERSON } from "./cases.ts";

const NEXT = "If you are happy with this proposal, we will send over an agreement to formalize the engagement and start the project. You can reach us with any questions.\n\nLooking forward to working together.";
const id = (n: number) => `d0d0d0d0-0000-4000-8000-${String(n).padStart(12, "0")}`;
const cases = CASES.map((c, i) => ({ ...c, id: id(i + 1), text: c.text && { ...c.text, next_steps: NEXT } }));

writeFileSync(new URL("../../supabase/demo-data.sql", import.meta.url), `-- Mirireoluwa — Week 3 proposal app: ${CASES.length} sample proposals, one for each stage and edge case.
-- Made by dev/demo-data/build.mjs. Run after 003_approval.sql, in the Supabase SQL editor.
-- Safe to run again: it puts the samples back to how they started, and touches nothing else.
-- To remove them, run:  delete from public.proposals where id::text like 'd0d0d0d0-0000-4000-8000-%';
--
-- Every company, person and figure is made up. The text was written by hand, not by Claude.
-- The email addresses end in .example, which can never receive email.

begin;

do $demo$
declare
  v_sales    uuid := (select id from auth.users where email = 'sales@koya-w3-demo.com');
  v_approver uuid := (select id from auth.users where email = 'approver@koya-w3-demo.com');
  v_case     jsonb;
  v_step     jsonb;
  v_edit     jsonb;
  v_id       uuid;
  v_print    text;
  v_text     jsonb;
  v_notes    jsonb;
  v_number   integer;
  v_at       timestamptz;
begin
  if v_sales is null or v_approver is null then
    raise exception 'Add sales@koya-w3-demo.com and approver@koya-w3-demo.com under Authentication > Users first';
  end if;
  delete from public.proposals where id::text like 'd0d0d0d0-0000-4000-8000-%';

  for v_case in select * from jsonb_array_elements($cases$${JSON.stringify(cases, null, 1)}$cases$::jsonb) loop
    v_id := (v_case ->> 'id')::uuid;
    v_at := now() - (v_case ->> 'hoursAgo')::numeric * interval '1 hour';
    insert into public.proposals (id, owner_id, client_key, status, client_name, client_email, company_name, date_of_call, salesperson_name,
        client_needs_summary, project_scope, goals_and_objectives, recommended_services, proposed_timeline, estimated_pricing, created_at, updated_at)
      values (v_id, v_sales, v_id, v_case ->> 'status', v_case ->> 'client', v_case ->> 'email', v_case ->> 'company', (v_case ->> 'call')::date, '${SALESPERSON}',
        v_case ->> 'needs', v_case ->> 'scope', v_case ->> 'goals', v_case ->> 'services', v_case ->> 'timeline', v_case ->> 'price', v_at - interval '2 days', v_at);
    insert into public.source_materials (proposal_id, name, body, body_hash)
      select v_id, m ->> 'name', m ->> 'body', md5(m ->> 'body') from jsonb_array_elements(coalesce(v_case -> 'material', '[]')) m;
    insert into public.events (proposal_id, actor_id, step, message, created_at) values (v_id, v_sales, 'sample', 'Sample proposal added', v_at);
    continue when v_case -> 'text' is null;

    select jsonb_build_object('client_name', client_name, 'client_email', client_email, 'company_name', company_name, 'date_of_call', date_of_call,
        'salesperson_name', salesperson_name, 'client_needs_summary', client_needs_summary, 'project_scope', project_scope,
        'goals_and_objectives', goals_and_objectives, 'recommended_services', recommended_services, 'proposed_timeline', proposed_timeline,
        'estimated_pricing', estimated_pricing, 'material_ids', (select coalesce(jsonb_agg(m.id), '[]') from public.source_materials m where m.proposal_id = v_id))
      || coalesce(v_case -> 'notesBefore', '{}') into v_notes from public.proposals where id = v_id;
    v_text := v_case -> 'text';
    v_number := 1;
    insert into public.proposal_versions (proposal_id, number, kind, sections, facts, questions, inputs, author_id, created_at)
      values (v_id, 1, 'draft', v_text, coalesce(v_case -> 'facts', '[]'), coalesce(v_case -> 'questions', '[]'), v_notes, v_sales, v_at - interval '1 day');
    for v_edit in select * from jsonb_array_elements(coalesce(v_case -> 'edits', '[]')) loop
      v_number := v_number + 1;
      v_text := v_text || jsonb_build_object(v_edit ->> 'section', v_edit ->> 'text');
      insert into public.proposal_versions (proposal_id, number, kind, changed, sections, facts, questions, inputs, author_id, created_at)
        values (v_id, v_number, 'edit', v_edit ->> 'section', v_text, coalesce(v_case -> 'facts', '[]'), coalesce(v_case -> 'questions', '[]'), v_notes, v_sales, v_at);
    end loop;

    -- Each review step carries the fingerprint of the version it was about, exactly as the app records it.
    for v_step in select * from jsonb_array_elements(coalesce(v_case -> 'steps', '[]')) loop
      update public.proposals set current_version = (v_step ->> 'version')::integer where id = v_id;
      v_print := app.fingerprint(v_id);
      insert into public.reviews (proposal_id, version_number, action, comment, notes, fingerprint, actor_id, actor_email, created_at)
        values (v_id, (v_step ->> 'version')::integer, v_step ->> 'action', coalesce(v_step ->> 'comment', ''), coalesce(v_step -> 'notes', '{}'), v_print,
          case v_step ->> 'action' when 'submitted' then v_sales else v_approver end,
          case v_step ->> 'action' when 'submitted' then 'sales@koya-w3-demo.com' else 'approver@koya-w3-demo.com' end,
          now() - (v_step ->> 'hoursAgo')::numeric * interval '1 hour');
    end loop;
    update public.proposals set current_version = v_number where id = v_id;
    if v_case ->> 'status' in ('in_review', 'approved') then
      update public.proposals set review_fingerprint = app.fingerprint(v_id) where id = v_id;
    end if;
    if v_case ->> 'status' = 'approved' then
      update public.proposals set approved_version = v_number, approved_fingerprint = review_fingerprint where id = v_id;
    end if;
  end loop;
end $demo$;

commit;

-- You should see ${CASES.length} rows.
select company_name, status, updated_at from public.proposals where id::text like 'd0d0d0d0-0000-4000-8000-%' order by id;
`);
console.log(`${CASES.length} sample proposals written`);
