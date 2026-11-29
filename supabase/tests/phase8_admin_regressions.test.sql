begin;
create extension if not exists pgtap with schema extensions;
set search_path=public,extensions;
select plan(3);
select throws_ok($$select public.admin_search_participants(null,null,0)$$,'22023',null,'NULL search limit rejected');
select throws_ok($$select public.admin_search_participants(null,25,null)$$,'22023',null,'NULL search offset rejected');
select ok(has_function_privilege('authenticated','public.admin_search_participants(text,int,int)','EXECUTE'),'search RPC is callable with internal authorization');
select * from finish();
rollback;
