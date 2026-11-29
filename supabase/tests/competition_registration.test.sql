begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(38);

insert into auth.users (
 id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at
) values
 ('a1000000-0000-4000-8000-000000000001','authenticated','authenticated','phase7-a@example.test',
  extensions.crypt('SyntheticPassword123',extensions.gen_salt('bf')),now(),
  '{"provider":"email","providers":["email"]}'::jsonb,'{}'::jsonb,now(),now()),
 ('a1000000-0000-4000-8000-000000000002','authenticated','authenticated','phase7-incomplete@example.test',
  extensions.crypt('SyntheticPassword123',extensions.gen_salt('bf')),now(),
  '{"provider":"email","providers":["email"]}'::jsonb,'{}'::jsonb,now(),now()),
 ('a1000000-0000-4000-8000-000000000003','authenticated','authenticated','phase7-other@example.test',
  extensions.crypt('SyntheticPassword123',extensions.gen_salt('bf')),now(),
  '{"provider":"email","providers":["email"]}'::jsonb,'{}'::jsonb,now(),now()),
 ('a1000000-0000-4000-8000-000000000004','authenticated','authenticated','phase7-admin@example.test',
  extensions.crypt('SyntheticPassword123',extensions.gen_salt('bf')),now(),
  '{"provider":"email","providers":["email"]}'::jsonb,'{}'::jsonb,now(),now());

update public.profiles set role='administrator'
where id='a1000000-0000-4000-8000-000000000004';

insert into public.participants(id,user_id,first_name,last_name) values
 ('b1000000-0000-4000-8000-000000000001','a1000000-0000-4000-8000-000000000001','Ana','One'),
 ('b1000000-0000-4000-8000-000000000003','a1000000-0000-4000-8000-000000000003','Nino','Three');

insert into public.participant_registrations(
 user_id,first_name,last_name,age,biography,school,grade,teacher_name,
 guardian_full_name,guardian_phone,guardian_email,guardian_verified_at,guardian_verified_email,
 step_1_completed_at,step_2_completed_at,step_3_completed_at,step_4_completed_at,
 terms_version,terms_accepted_at,privacy_version,privacy_accepted_at,
 parental_consent_at,parental_consent_terms_version,parental_consent_privacy_version,
 parental_consent_version,completed_at
) values
 ('a1000000-0000-4000-8000-000000000001','Ana','One',16,'A participant biography.','School','10','Teacher',
  'Parent One','+995555111111','parent-one@example.test',now(),'parent-one@example.test',
  now(),now(),now(),now(),'0.1-placeholder',now(),'0.1-placeholder',now(),
  now(),'0.1-placeholder','0.1-placeholder','0.1-placeholder',now()),
 ('a1000000-0000-4000-8000-000000000002','Incomplete','Participant',16,'A participant biography.','School','10','Teacher',
  'Parent Two','+995555222222','parent-two@example.test',null,null,
  now(),null,null,null,null,null,null,null,null,null,null,null,null),
 ('a1000000-0000-4000-8000-000000000003','Nino','Three',16,'A participant biography.','School','10','Teacher',
  'Parent Three','+995555333333','parent-three@example.test',now(),'parent-three@example.test',
  now(),now(),now(),now(),'0.1-placeholder',now(),'0.1-placeholder',now(),
  now(),'0.1-placeholder','0.1-placeholder','0.1-placeholder',now());

update public.participant_registrations set guardian_consent_pending_at=now(),
 parental_consent_at=null,parental_consent_terms_version=null,
 parental_consent_privacy_version=null,parental_consent_version=null
where user_id='a1000000-0000-4000-8000-000000000003';

insert into public.competitions(id,slug,title,registration_start,registration_end,fee,status) values
 ('c1000000-0000-4000-8000-000000000001','phase7-open-free','Phase 7 open free',now()-interval '1 day',now()+interval '1 day',0,'published'),
 ('c1000000-0000-4000-8000-000000000002','phase7-draft','Phase 7 draft',now()-interval '1 day',now()+interval '1 day',0,'draft'),
 ('c1000000-0000-4000-8000-000000000003','phase7-archived','Phase 7 archived',now()-interval '1 day',now()+interval '1 day',0,'archived'),
 ('c1000000-0000-4000-8000-000000000004','phase7-closed','Phase 7 closed',now()-interval '2 days',now()-interval '1 day',0,'published'),
 ('c1000000-0000-4000-8000-000000000005','phase7-paid','Phase 7 paid',now()-interval '1 day',now()+interval '1 day',25,'published'),
 ('c1000000-0000-4000-8000-000000000006','phase7-pending','Phase 7 pending status',now()-interval '1 day',now()+interval '1 day',0,'published'),
 ('c1000000-0000-4000-8000-000000000007','phase7-no-window','Phase 7 missing dates',null,null,0,'published');

insert into public.applications(id,participant_id,competition_id,status) values
 ('d1000000-0000-4000-8000-000000000001','b1000000-0000-4000-8000-000000000001',
  'c1000000-0000-4000-8000-000000000006','pending'),
 ('d1000000-0000-4000-8000-000000000003','b1000000-0000-4000-8000-000000000001',
  'c1000000-0000-4000-8000-000000000004','registered');

select has_column('public','applications','cancelled_at','application cancellation timestamp exists');
select has_column('public','applications','last_registered_at','application re-registration timestamp exists');
select ok(has_function_privilege('authenticated','public.register_for_competition(uuid)','EXECUTE'),'authenticated registration RPC');
select ok(has_function_privilege('authenticated','public.cancel_competition_registration(uuid)','EXECUTE'),'authenticated cancellation RPC');
select ok(not has_function_privilege('anon','public.register_for_competition(uuid)','EXECUTE'),'anonymous registration denied');
select ok(not has_function_privilege('anon','public.cancel_competition_registration(uuid)','EXECUTE'),'anonymous cancellation denied');
select ok(not exists(select 1 from pg_policies where schemaname='public' and tablename='applications'
 and policyname='applications_admin_manage') and exists(select 1 from pg_policies where schemaname='public' and tablename='applications'
 and policyname='applications_admin_select' and cmd='SELECT'),'application direct-write policy is removed and admin read policy preserved');
select ok(exists(select 1 from pg_policies where schemaname='public' and tablename='competitions'
 and policyname='competitions_read_own_applications'),
 'participants can read competition metadata for their own applications');


set local role authenticated;
select set_config('request.jwt.claims','{"sub":"a1000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select is((select count(*)::integer from public.competitions
 where id='c1000000-0000-4000-8000-000000000004'),1,
 'participant can read competition metadata for an existing application after registration closes');
select is(public.register_for_competition('c1000000-0000-4000-8000-000000000001'::uuid)->>'status',
 'registered','eligible participant registers');
select is((select count(*)::integer from public.applications where participant_id='b1000000-0000-4000-8000-000000000001'
 and competition_id='c1000000-0000-4000-8000-000000000001'),1,'unique application row');
select is(public.register_for_competition('c1000000-0000-4000-8000-000000000001'::uuid)->>'status',
 'registered','duplicate registration is idempotent');

select is(public.cancel_competition_registration((select id from public.applications
 where participant_id='b1000000-0000-4000-8000-000000000001'
 and competition_id='c1000000-0000-4000-8000-000000000001'))->>'status',
 'cancelled','registered application cancels');
select ok((select cancelled_at is not null from public.applications
 where participant_id='b1000000-0000-4000-8000-000000000001'
 and competition_id='c1000000-0000-4000-8000-000000000001'),'cancellation timestamp recorded');
select is(public.cancel_competition_registration((select id from public.applications
 where participant_id='b1000000-0000-4000-8000-000000000001'
 and competition_id='c1000000-0000-4000-8000-000000000001'))->>'status',
 'cancelled','repeated cancellation is idempotent');
select is(public.register_for_competition('c1000000-0000-4000-8000-000000000001'::uuid)->>'status',
 'registered','cancelled application can re-register');
select ok((select cancelled_at is null and last_registered_at is not null from public.applications
 where participant_id='b1000000-0000-4000-8000-000000000001'
 and competition_id='c1000000-0000-4000-8000-000000000001'),
 're-registration timestamp updated and current cancellation cleared');
reset role;
select is((select count(*)::integer from public.audit_logs
 where entity_table='applications'
 and entity_id=(select id from public.applications where participant_id='b1000000-0000-4000-8000-000000000001'
  and competition_id='c1000000-0000-4000-8000-000000000001')
 and action in ('application_registered','application_cancelled','application_re_registered')),
 3,'application lifecycle history is audited');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"a1000000-0000-4000-8000-000000000001","role":"authenticated"}',true);

select throws_ok($test$select public.cancel_competition_registration('d1000000-0000-4000-8000-000000000001'::uuid)$test$,
 '23514',null,'pending application cannot be cancelled by participant');

select set_config('request.jwt.claims','{"sub":"a1000000-0000-4000-8000-000000000002","role":"authenticated"}',true);
select throws_ok($test$select public.register_for_competition('c1000000-0000-4000-8000-000000000001'::uuid)$test$,
 '23514',null,'incomplete participant registration is rejected');

select set_config('request.jwt.claims','{"sub":"a1000000-0000-4000-8000-000000000003","role":"authenticated"}',true);
select throws_ok($test$select public.register_for_competition('c1000000-0000-4000-8000-000000000001'::uuid)$test$,
 '23514',null,'pending guardian consent blocks registration');
select throws_ok($test$select public.cancel_competition_registration('d1000000-0000-4000-8000-000000000001'::uuid)$test$,
 '42501',null,'cross-account application cancellation is denied');
select is((select count(*)::integer from public.applications
 where participant_id='b1000000-0000-4000-8000-000000000001'),0,
 'participant cannot read another participant applications');

reset role;
update public.participant_registrations set guardian_consent_pending_at=null,
 parental_consent_at=now(),terms_version='stale-terms',parental_consent_terms_version='stale-terms'
where user_id='a1000000-0000-4000-8000-000000000003';
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"a1000000-0000-4000-8000-000000000003","role":"authenticated"}',true);
select throws_ok($test$select public.register_for_competition('c1000000-0000-4000-8000-000000000001'::uuid)$test$,
 '23514',null,'outdated guardian/legal consent versions are rejected');

select throws_ok($test$insert into public.applications(participant_id,competition_id,status)
 values('b1000000-0000-4000-8000-000000000001','c1000000-0000-4000-8000-000000000001','registered')$test$,
 '42501',null,'participant direct application insert is denied');
select throws_ok($test$update public.applications set status='approved'
 where participant_id='b1000000-0000-4000-8000-000000000001'
 and competition_id='c1000000-0000-4000-8000-000000000001'$test$,
 '42501',null,'participant direct status update is denied by table privileges');
reset role;
select is((select status::text from public.applications
 where participant_id='b1000000-0000-4000-8000-000000000001'
 and competition_id='c1000000-0000-4000-8000-000000000001'),
 'registered','participant direct status update does not change the application');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"a1000000-0000-4000-8000-000000000001","role":"authenticated"}',true);

select set_config('request.jwt.claims','{"sub":"a1000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select throws_ok($test$select public.register_for_competition('c1000000-0000-4000-8000-000000000002'::uuid)$test$,
 '23514',null,'draft competition rejected');
select throws_ok($test$select public.register_for_competition('c1000000-0000-4000-8000-000000000003'::uuid)$test$,
 '23514',null,'archived competition rejected');
select throws_ok($test$select public.register_for_competition('c1000000-0000-4000-8000-000000000004'::uuid)$test$,
 '23514',null,'closed competition rejected');
select throws_ok($test$select public.register_for_competition('c1000000-0000-4000-8000-000000000005'::uuid)$test$,
 '23514',null,'paid competition rejected');
select throws_ok($test$select public.register_for_competition('c1000000-0000-4000-8000-000000000007'::uuid)$test$,
 '23514',null,'competition without an explicit registration window is rejected');
select throws_ok($test$select public.cancel_competition_registration('d1000000-0000-4000-8000-000000000003'::uuid)$test$,
 '23514',null,'closed-period cancellation rejected');

reset role;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"a1000000-0000-4000-8000-000000000004","role":"authenticated"}',true);
select throws_ok($test$update public.applications set status='approved'
 where id='d1000000-0000-4000-8000-000000000001'$test$,
 '42501',null,'administrator direct table update is disabled in favor of RPCs');

reset role;
update public.participant_registrations set guardian_consent_pending_at=now(),
 parental_consent_at=null,parental_consent_terms_version=null,
 parental_consent_privacy_version=null,parental_consent_version=null
where user_id='a1000000-0000-4000-8000-000000000001';
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"a1000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select is(public.cancel_competition_registration((select id from public.applications
 where participant_id='b1000000-0000-4000-8000-000000000001'
 and competition_id='c1000000-0000-4000-8000-000000000001'))->>'status',
 'cancelled','cancellation remains available while guardian consent is pending');
select is((select status::text from public.applications
 where participant_id='b1000000-0000-4000-8000-000000000001'
 and competition_id='c1000000-0000-4000-8000-000000000001'),
 'cancelled','cancelled state is persisted');
select is((select count(*)::integer from public.audit_logs
 where entity_table='applications'
 and entity_id=(select id from public.applications where participant_id='b1000000-0000-4000-8000-000000000001'
  and competition_id='c1000000-0000-4000-8000-000000000001')
 and action='application_cancelled'),0,'participants cannot read application audit records');
reset role;
select is((select count(*)::integer from public.audit_logs
 where entity_table='applications'
 and entity_id=(select id from public.applications where participant_id='b1000000-0000-4000-8000-000000000001'
  and competition_id='c1000000-0000-4000-8000-000000000001')
 and action='application_cancelled'),2,'both cancellation events remain in privileged audit history');

reset role;
select * from finish();
rollback;
