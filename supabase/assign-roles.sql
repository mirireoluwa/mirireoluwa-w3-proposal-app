-- Gives each demo account its role. Run after adding the users under Authentication > Users.
-- Change the emails first if you used different ones. Safe to run again.
update auth.users set raw_app_meta_data = coalesce(raw_app_meta_data, '{}') || '{"proposal_role": "salesperson"}'
  where email = 'sales@koya-w3-demo.com';
update auth.users set raw_app_meta_data = coalesce(raw_app_meta_data, '{}') || '{"proposal_role": "approver"}'
  where email = 'approver@koya-w3-demo.com';

-- Shows who has which role. You should see two rows, neither of them empty.
select email, raw_app_meta_data ->> 'proposal_role' as role from auth.users order by email;
