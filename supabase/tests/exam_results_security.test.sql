begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(20);

-- Privilege checks
select ok(not has_table_privilege('authenticated', 'public.exam_results', 'INSERT'), 'authenticated direct exam_results INSERT revoked');
select ok(not has_table_privilege('authenticated', 'public.exam_results', 'UPDATE'), 'authenticated direct exam_results UPDATE revoked');
select ok(not has_table_privilege('authenticated', 'public.exam_results', 'DELETE'), 'authenticated direct exam_results DELETE revoked');
select ok(not has_table_privilege('anon', 'public.exam_results', 'SELECT'), 'anon exam_results SELECT revoked');
select ok(not has_function_privilege('anon', 'public.admin_set_exam_score(uuid, numeric, smallint)', 'EXECUTE'), 'anon cannot call admin_set_exam_score');
select ok(not has_function_privilege('anon', 'public.admin_bulk_set_exam_scores(jsonb, smallint)', 'EXECUTE'), 'anon cannot call admin_bulk_set_exam_scores');
select ok(not has_function_privilege('anon', 'public.admin_set_stage_threshold(uuid, numeric)', 'EXECUTE'), 'anon cannot call admin_set_stage_threshold');
select ok(not has_function_privilege('anon', 'public.admin_publish_exam_results(uuid, smallint, boolean)', 'EXECUTE'), 'anon cannot call admin_publish_exam_results');

-- Fixture setup: 1 admin, 2 participants, 1 competition, 2 applications
insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
  ('b1000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'exam-admin@example.test',
   extensions.crypt('SyntheticPassword123', extensions.gen_salt('bf')), now(),
   '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()),
  ('b1000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'exam-student-a@example.test',
   extensions.crypt('SyntheticPassword123', extensions.gen_salt('bf')), now(),
   '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()),
  ('b1000000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'exam-student-b@example.test',
   extensions.crypt('SyntheticPassword123', extensions.gen_salt('bf')), now(),
   '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now());

update public.profiles set role = 'administrator' where id = 'b1000000-0000-4000-8000-000000000001';

insert into public.participants (id, user_id, first_name, last_name)
values
  ('b2000000-0000-4000-8000-000000000002', 'b1000000-0000-4000-8000-000000000002', 'Student', 'Alpha'),
  ('b2000000-0000-4000-8000-000000000003', 'b1000000-0000-4000-8000-000000000003', 'Student', 'Beta');

insert into public.competitions (id, slug, title, status, fee, registration_start, registration_end)
values ('b3000000-0000-4000-8000-000000000001', 'exam-test-comp', 'Exam Test', 'published', 0, now() - interval '1 day', now() + interval '1 day');

insert into public.applications (id, participant_id, competition_id, status)
values
  ('b4000000-0000-4000-8000-000000000002', 'b2000000-0000-4000-8000-000000000002', 'b3000000-0000-4000-8000-000000000001', 'registered'),
  ('b4000000-0000-4000-8000-000000000003', 'b2000000-0000-4000-8000-000000000003', 'b3000000-0000-4000-8000-000000000001', 'registered');

-- Student A cannot invoke admin RPCs
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"b1000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
select throws_ok($$select public.admin_set_exam_score('b4000000-0000-4000-8000-000000000002', 90, 1::smallint)$$, '42501', null, 'student cannot call admin_set_exam_score');
select throws_ok($$select public.admin_bulk_set_exam_scores('[]'::jsonb, 1::smallint)$$, '42501', null, 'student cannot call admin_bulk_set_exam_scores');
select throws_ok($$select public.admin_set_stage_threshold('b3000000-0000-4000-8000-000000000001', 80)$$, '42501', null, 'student cannot call admin_set_stage_threshold');
select throws_ok($$select public.admin_publish_exam_results('b3000000-0000-4000-8000-000000000001', 1::smallint, true)$$, '42501', null, 'student cannot call admin_publish_exam_results');

-- Admin sets integer and decimal scores and threshold
select set_config('request.jwt.claims', '{"sub":"b1000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select is((public.admin_set_exam_score('b4000000-0000-4000-8000-000000000002', 85, 1::smallint)->>'score')::numeric, 85.00, 'admin can set integer score');
select is((public.admin_bulk_set_exam_scores('[{"application_id":"b4000000-0000-4000-8000-000000000003","score":79.75}]'::jsonb, 1::smallint)->>'updated_count')::int, 1, 'admin can bulk set decimal score');
select is((public.admin_set_stage_threshold('b3000000-0000-4000-8000-000000000001', 80.5)->>'stage_1_threshold')::numeric, 80.50, 'admin can set decimal stage threshold');

-- Unpublished results remain invisible to Student A
select set_config('request.jwt.claims', '{"sub":"b1000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
select is((select count(*)::int from public.exam_results), 0, 'student cannot read unpublished exam results');

-- Admin publishes results
select set_config('request.jwt.claims', '{"sub":"b1000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select is((public.admin_publish_exam_results('b3000000-0000-4000-8000-000000000001', 1::smallint, true)->>'affected_count')::int, 2, 'admin publishes both graded results');

-- Student A sees only own published result (passed_to_next_stage = true)
select set_config('request.jwt.claims', '{"sub":"b1000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
select is((select count(*)::int from public.exam_results), 1, 'student A sees only own published result');
select is((select passed_to_next_stage from public.exam_results where application_id = 'b4000000-0000-4000-8000-000000000002'), true, 'student A passed threshold');

-- Student B sees only own published result (passed_to_next_stage = false)
select set_config('request.jwt.claims', '{"sub":"b1000000-0000-4000-8000-000000000003","role":"authenticated"}', true);
select is((select count(*)::int from public.exam_results), 1, 'student B sees only own published result');
select is((select passed_to_next_stage from public.exam_results where application_id = 'b4000000-0000-4000-8000-000000000003'), false, 'student B did not pass threshold');

reset role;
select * from finish();
rollback;
