-- Gives each demo account its role. Run after adding the users under Authentication > Users.
-- Change the emails first if you used different ones. Safe to run again.
update auth.users set raw_app_meta_data = coalesce(raw_app_meta_data, '{}') || '{"proposal_role": "salesperson"}'
  where email = 'sales@koya-w3-demo.com';
update auth.users set raw_app_meta_data = coalesce(raw_app_meta_data, '{}') || '{"proposal_role": "approver"}'
  where email = 'approver@koya-w3-demo.com';

-- For the graders. They are separate, so their password can be changed or the accounts removed after grading.
update auth.users set raw_app_meta_data = coalesce(raw_app_meta_data, '{}') || '{"proposal_role": "salesperson"}'
  where email = 'grader-sales@koya-w3-demo.com';
update auth.users set raw_app_meta_data = coalesce(raw_app_meta_data, '{}') || '{"proposal_role": "approver"}'
  where email = 'grader-approver@koya-w3-demo.com';

-- Shows who has which role. No row should have an empty role.
select email, raw_app_meta_data ->> 'proposal_role' as role from auth.users order by email;
