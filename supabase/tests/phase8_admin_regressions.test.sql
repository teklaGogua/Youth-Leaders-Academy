begin;
create extension if not exists pgtap with schema extensions;
set search_path=public,extensions;
select plan(20);
insert into auth.users(id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
values('a8000000-0000-4000-8000-000000000008','authenticated','authenticated','phase8-regression-admin@example.test',
 extensions.crypt('SyntheticPassword123',extensions.gen_salt('bf')),now(),
 '{"provider":"email","providers":["email"]}'::jsonb,'{}'::jsonb,now(),now());
update public.profiles set role='administrator' where id='a8000000-0000-4000-8000-000000000008';
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"a8000000-0000-4000-8000-000000000008","role":"authenticated"}',true);
select throws_ok($$select public.admin_search_participants(null,null,0)$$,'22023',null,'NULL search limit rejected after admin authorization');
select throws_ok($$select public.admin_search_participants(null,25,null)$$,'22023',null,'NULL search offset rejected after admin authorization');
select ok(has_function_privilege('authenticated','public.admin_search_participants(text,int,int)','EXECUTE'),'authenticated callers can reach search RPC authorization gate');
reset role;
insert into auth.users(id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
values('a8000000-0000-4000-8000-000000000009','authenticated','authenticated','phase8-target@example.test',
 extensions.crypt('SyntheticPassword123',extensions.gen_salt('bf')),now(),
 '{"provider":"email","providers":["email"]}'::jsonb,'{}'::jsonb,now(),now());
insert into public.participant_registrations(user_id) values('a8000000-0000-4000-8000-000000000009');
insert into public.participants(id,user_id,first_name,last_name)
values('a8000000-0000-4000-8000-000000000010','a8000000-0000-4000-8000-000000000009','Test','Participant');
insert into public.competitions(id,slug,title,status,fee,registration_start,registration_end)
values('a8000000-0000-4000-8000-000000000011','phase8-regression','Test','draft',0,now()-interval '1 day',now()+interval '1 day');
insert into public.applications(id,participant_id,competition_id,status)
values('a8000000-0000-4000-8000-000000000012','a8000000-0000-4000-8000-000000000010','a8000000-0000-4000-8000-000000000011','registered');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"a8000000-0000-4000-8000-000000000009","role":"authenticated"}',true);
select throws_ok($$select public.admin_dashboard_summary()$$,'42501',null,'participant cannot read admin statistics');
select throws_ok($$select public.admin_search_participants()$$,'42501',null,'participant cannot search accounts');
select throws_ok($$select public.admin_list_applications()$$,'42501',null,'participant cannot list applications');
select throws_ok($$select public.admin_set_account_status('a8000000-0000-4000-8000-000000000009','deactivated','test')$$,'42501',null,'participant cannot deactivate accounts');
select set_config('request.jwt.claims','{"sub":"a8000000-0000-4000-8000-000000000008","role":"authenticated"}',true);
select is(jsonb_array_length(public.admin_search_participants('phase8-target@example.test',25,0)),1,'admin search returns target');
select is(public.admin_manage_competition('publish','a8000000-0000-4000-8000-000000000011')->>'status','published','publish valid draft');
select throws_ok($$select public.admin_manage_competition('update','a8000000-0000-4000-8000-000000000011',p_status=>'draft')$$,'22023',null,'update cannot bypass lifecycle');
select throws_ok($$select public.admin_manage_competition('publish','a8000000-0000-4000-8000-000000000011')$$,'23514',null,'cannot publish twice');
select is(jsonb_array_length(public.admin_list_applications('phase8-regression',null,25,0)),0,'application search uses visible names not slug');
select is(public.admin_cancel_application('a8000000-0000-4000-8000-000000000012','Synthetic reason')->'application'->>'status','cancelled','admin cancels registered application');
select is((select reason from public.audit_logs where entity_id='a8000000-0000-4000-8000-000000000012' and action='admin_application_cancelled'),'Synthetic reason','cancellation reason persists');
select throws_ok($$select public.admin_cancel_application('a8000000-0000-4000-8000-000000000012','again')$$,'23514',null,'repeat cancellation denied');
select is(public.admin_set_account_status('a8000000-0000-4000-8000-000000000009','deactivated','test')->>'account_status','deactivated','admin deactivates participant');
select set_config('request.jwt.claims','{"sub":"a8000000-0000-4000-8000-000000000009","role":"authenticated"}',true);
select is((select count(*)::int from public.participant_registrations where user_id='a8000000-0000-4000-8000-000000000009'),0,'deactivated account cannot read registration');
select throws_ok($$select public.update_participant_profile('personal','{}')$$,'42501',null,'deactivated account cannot edit profile');
select set_config('request.jwt.claims','{"sub":"a8000000-0000-4000-8000-000000000008","role":"authenticated"}',true);
select is(public.admin_set_account_status('a8000000-0000-4000-8000-000000000009','active','test')->>'account_status','active','admin reactivates account');
select set_config('request.jwt.claims','{"sub":"a8000000-0000-4000-8000-000000000009","role":"authenticated"}',true);
select is(public.is_account_active(),false,'old session remains invalid after reactivation');
reset role;
select * from finish();
rollback;
