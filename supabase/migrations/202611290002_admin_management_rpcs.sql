-- Phase 8: narrowly scoped administrator operations.
-- No direct authenticated table write grants are added.
alter table public.profiles add column if not exists account_status text not null default 'active'
 check (account_status in ('active','deactivated'));
alter table public.profiles add column if not exists deactivated_at timestamptz;
alter table public.profiles add column if not exists deactivated_by uuid references public.profiles(id) on delete set null;
alter table public.profiles add column if not exists deactivation_reason text;
alter table public.profiles add column if not exists sessions_revoked_at timestamptz;
alter table public.audit_logs add column if not exists reason text;
create index if not exists profiles_account_status_idx on public.profiles(account_status);

create or replace function public.is_account_active(p_user_id uuid default auth.uid())
returns boolean language sql stable security definer set search_path=''
as $$
 select exists (
   select 1 from public.profiles p
   where p.id = p_user_id and p.account_status = 'active'
     and (p.id = (select auth.uid()) or public.is_administrator())
     and (p.sessions_revoked_at is null or p.id <> (select auth.uid()) or exists (
       select 1 from auth.sessions s
       where s.user_id = p.id and s.id::text = (select auth.jwt()->>'session_id')
     ))
 );
$$;
revoke all on function public.is_account_active(uuid) from public,anon;
grant execute on function public.is_account_active(uuid) to authenticated;

create or replace function public.is_administrator()
returns boolean language sql stable security definer set search_path=''
as $$ select exists(select 1 from public.profiles where id=(select auth.uid())
 and role='administrator'::public.app_role and account_status='active'); $$;
revoke all on function public.is_administrator() from public;
grant execute on function public.is_administrator() to anon,authenticated;

-- Preserve administrator read access to applications while write privileges stay revoked.
drop policy if exists applications_admin_select on public.applications;
create policy applications_admin_select on public.applications
 for select to authenticated using ((select public.is_administrator()));

-- Reconcile participant insert policy and block all application browser writes.
drop policy if exists applications_participant_insert_with_guardian_consent on public.applications;
drop policy if exists applications_admin_manage on public.applications;
revoke insert,update,delete on public.applications from anon,authenticated;
grant select on public.applications to authenticated;

create or replace function public.admin_search_participants(p_query text default null,p_limit int default 25,p_offset int default 0)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_rows jsonb;
begin
 if not public.is_administrator() then raise exception 'Administrator required' using errcode='42501'; end if;
 if p_limit not between 1 and 100 or p_offset<0 then raise exception 'Invalid pagination' using errcode='22023'; end if;
 select coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) into v_rows from (
  select p.user_id,p.first_name,p.last_name,p.age,p.school,p.grade,pr.full_name,u.email,p.updated_at
  from public.participants p join public.profiles pr on pr.id=p.user_id
  join auth.users u on u.id=p.user_id
  where (p_query is null or btrim(p_query)='' or
   concat_ws(' ',p.first_name,p.last_name,pr.full_name,u.email,p.school) ilike '%'||btrim(p_query)||'%')
  order by p.updated_at desc limit p_limit offset p_offset
 ) q;
 return v_rows;
end;$$;

create or replace function public.admin_get_participant_details(p_user_id uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_result jsonb;
begin
 if not public.is_administrator() then raise exception 'Administrator required' using errcode='42501'; end if;
 select jsonb_build_object('profile',jsonb_build_object('id',pr.id,'full_name',pr.full_name,
 'role',pr.role,'account_status',pr.account_status,'created_at',pr.created_at,'email',u.email),
 'participant',to_jsonb(p),'registration',to_jsonb(r))
 into v_result from public.profiles pr join auth.users u on u.id=pr.id
 left join public.participants p on p.user_id=pr.id
 left join public.participant_registrations r on r.user_id=pr.id where pr.id=p_user_id;
 if v_result is null then raise exception 'Account not found' using errcode='P0002'; end if;
 return v_result;
end;$$;

create or replace function public.admin_dashboard_summary()
returns jsonb language plpgsql security definer set search_path=''
as $$
begin
 if not public.is_administrator() then raise exception 'Administrator required' using errcode='42501'; end if;
 return jsonb_build_object('participants',(select count(*) from public.participants),
 'active_participants',(select count(*) from public.profiles where account_status='active' and role='participant'::public.app_role),
 'deactivated',(select count(*) from public.profiles where account_status='deactivated'),
 'applications',(select count(*) from public.applications),
 'registered',(select count(*) from public.applications where status='registered'::public.application_status),
 'competitions',(select count(*) from public.competitions),
 'published',(select count(*) from public.competitions where status='published'::public.competition_status));
end;$$;

create or replace function public.admin_manage_competition(p_action text,p_id uuid default null,
 p_slug text default null,p_title text default null,p_description text default null,
 p_start timestamptz default null,p_end timestamptz default null,p_event_date date default null,
 p_fee numeric default null,p_status public.competition_status default null)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v public.competitions%rowtype;
begin
 if not public.is_administrator() then raise exception 'Administrator required' using errcode='42501'; end if;
 if p_action not in ('create','update','publish','archive') then raise exception 'Invalid operation' using errcode='22023'; end if;
 if p_fee is not null and p_fee<0 then raise exception 'Fee must be nonnegative' using errcode='23514'; end if;
 if p_start is not null and p_end is not null and p_start>=p_end then raise exception 'Invalid deadline window' using errcode='23514'; end if;
 if p_action='create' then
  if nullif(btrim(p_slug),'') is null or nullif(btrim(p_title),'') is null then raise exception 'Slug and title required' using errcode='22023'; end if;
  insert into public.competitions(slug,title,description,registration_start,registration_end,event_date,fee,status)
  values(btrim(p_slug),btrim(p_title),p_description,p_start,p_end,p_event_date,p_fee,coalesce(p_status,'draft'::public.competition_status)) returning * into v;
 elsif p_action='update' then
  select * into v from public.competitions where id=p_id for update;
  if not found then raise exception 'Competition not found' using errcode='P0002'; end if;
  update public.competitions set slug=coalesce(p_slug,slug),title=coalesce(p_title,title),
   description=coalesce(p_description,description),registration_start=p_start,registration_end=p_end,
   event_date=p_event_date,fee=p_fee,status=coalesce(p_status,status) where id=p_id returning * into v;
 elsif p_action='publish' then
  select * into v from public.competitions where id=p_id for update;
  if not found then raise exception 'Competition not found' using errcode='P0002'; end if;
  if v.registration_start is null or v.registration_end is null or v.registration_start>=v.registration_end
  then raise exception 'Valid registration window required' using errcode='23514'; end if;
  update public.competitions set status='published'::public.competition_status where id=p_id returning * into v;
 else
  update public.competitions set status='archived'::public.competition_status where id=p_id returning * into v;
  if not found then raise exception 'Competition not found' using errcode='P0002'; end if;
 end if;
 insert into public.audit_logs(actor_id,action,entity_table,entity_id) values(auth.uid(),'admin_competition_'||p_action,'competitions',v.id);
 return to_jsonb(v);
end;$$;

create or replace function public.admin_cancel_application(p_id uuid,p_reason text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v public.applications%rowtype;
begin
 if not public.is_administrator() then raise exception 'Administrator required' using errcode='42501'; end if;
 if nullif(btrim(p_reason),'') is null or length(btrim(p_reason))>500 then raise exception 'Reason required (max 500 chars)' using errcode='22023'; end if;
 select * into v from public.applications where id=p_id for update;
 if not found then raise exception 'Application not found' using errcode='P0002'; end if;
 if v.status<>'registered'::public.application_status then raise exception 'Only registered applications can be cancelled' using errcode='23514'; end if;
 update public.applications set status='cancelled'::public.application_status,cancelled_at=now() where id=p_id returning * into v;
 insert into public.audit_logs(actor_id,action,entity_table,entity_id,reason)
 values(auth.uid(),'admin_application_cancelled','applications',v.id,btrim(p_reason));
 return jsonb_build_object('application',to_jsonb(v),'reason',btrim(p_reason));
end;$$;

create or replace function public.admin_set_account_status(p_id uuid,p_status text,p_reason text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v public.profiles%rowtype;
begin
 if not public.is_administrator() then raise exception 'Administrator required' using errcode='42501'; end if;
 if p_status is null or p_status not in ('active','deactivated') or nullif(btrim(p_reason),'') is null or length(btrim(p_reason))>500
 then raise exception 'Status and reason required' using errcode='22023'; end if;
 if p_id=auth.uid() then raise exception 'Self-deactivation prohibited' using errcode='42501'; end if;
 select * into v from public.profiles where id=p_id for update;
 if not found then raise exception 'Account not found' using errcode='P0002'; end if;
 if v.role='administrator'::public.app_role then raise exception 'Admin accounts require owner authorization' using errcode='42501'; end if;
 update public.profiles set account_status=p_status,deactivated_at=case when p_status='deactivated' then now() else null end,
 deactivated_by=case when p_status='deactivated' then auth.uid() else null end,
 deactivation_reason=case when p_status='deactivated' then btrim(p_reason) else null end,
 sessions_revoked_at=case when p_status='deactivated' then now() else sessions_revoked_at end
 where id=p_id returning * into v;
 update auth.users set banned_until=case when p_status='deactivated' then now()+interval '100 years' else null end where id=p_id;
 if p_status='deactivated' then
  delete from auth.refresh_tokens where user_id=p_id::text;
  delete from auth.sessions where user_id=p_id;
 end if;
 insert into public.audit_logs(actor_id,action,entity_table,entity_id,reason)
 values(auth.uid(),'admin_account_'||p_status,'profiles',p_id,btrim(p_reason));
 return jsonb_build_object('id',v.id,'account_status',v.account_status,'deactivated_at',v.deactivated_at);
end;$$;

-- Effective account state is included in self-read access checks. Auth banning is also set by the
-- deactivation RPC; sensitive application RPCs require an active profile in the revised checks.
drop policy if exists profiles_read_self_or_admin on public.profiles;
create policy profiles_read_self_or_admin on public.profiles for select to authenticated
using ((id=(select auth.uid()) and public.is_account_active(id)) or (select public.is_administrator()));
drop policy if exists participants_read_self_or_admin on public.participants;
create policy participants_read_self_or_admin on public.participants for select to authenticated
using ((user_id=(select auth.uid()) and public.is_account_active(user_id)) or (select public.is_administrator()));

-- Narrow client permissions: all administrator write paths are RPC-mediated.
revoke insert,update,delete on public.competitions,public.participants from authenticated;
grant select on public.competitions,public.participants to authenticated;

revoke all on function public.admin_search_participants(text,int,int) from public,anon,authenticated;
revoke all on function public.admin_get_participant_details(uuid) from public,anon,authenticated;
revoke all on function public.admin_dashboard_summary() from public,anon,authenticated;
revoke all on function public.admin_manage_competition(text,uuid,text,text,text,timestamptz,timestamptz,date,numeric,public.competition_status) from public,anon,authenticated;
revoke all on function public.admin_cancel_application(uuid,text) from public,anon,authenticated;
revoke all on function public.admin_set_account_status(uuid,text,text) from public,anon,authenticated;
grant execute on function public.admin_search_participants(text,int,int) to authenticated;
grant execute on function public.admin_get_participant_details(uuid) to authenticated;
grant execute on function public.admin_dashboard_summary() to authenticated;
grant execute on function public.admin_manage_competition(text,uuid,text,text,text,timestamptz,timestamptz,date,numeric,public.competition_status) to authenticated;
grant execute on function public.admin_cancel_application(uuid,text) to authenticated;
grant execute on function public.admin_set_account_status(uuid,text,text) to authenticated;
