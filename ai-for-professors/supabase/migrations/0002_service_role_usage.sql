-- AI for Professors: let the service role use the schema, so that
-- app_ai_for_professors.admin_user_counts() (granted to service_role in 0001)
-- can run for the HintWise admin list (credits-grant, list: true). 0001 granted
-- usage only to anon and authenticated; without this the function call fails
-- and the list shows no counts. As stepwise's 0002 does. Written to be applied
-- twice; 0001 never changes once applied.
grant usage on schema app_ai_for_professors to service_role;
