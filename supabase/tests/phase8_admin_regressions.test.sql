begin;
create extension if not exists pgtap with schema extensions;
set search_path=public,extensions;
select plan(3);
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
select * from finish();
rollback;
