-- Phase 8 corrections: participant search, competition lifecycle and FAQ grants.
create or replace function public.admin_search_participants(p_query text default null,p_limit int default 25,p_offset int default 0)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_rows jsonb;
begin
 if not public.is_administrator() then raise exception 'Administrator required' using errcode='42501'; end if;
 if p_limit is null or p_offset is null or p_limit not between 1 and 100 or p_offset<0
 then raise exception 'Invalid pagination' using errcode='22023'; end if;
 select coalesce(jsonb_agg(to_jsonb(q) order by q.updated_at desc nulls last,q.user_id),'[]'::jsonb)
 into v_rows from (
  select pr.id as user_id,p.first_name,p.last_name,p.age,p.school,p.grade,pr.full_name,u.email,pr.updated_at,pr.account_status
  from public.profiles pr join auth.users u on u.id=pr.id
  left join public.participants p on p.user_id=pr.id
  where pr.role='participant'::public.app_role and
   (p_query is null or btrim(p_query)='' or concat_ws(' ',p.first_name,p.last_name,pr.full_name,u.email,p.school) ilike '%'||btrim(p_query)||'%')
  order by pr.updated_at desc nulls last,pr.id limit p_limit offset p_offset
 ) q;
 return v_rows;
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
 if p_action is null or p_action not in ('create','update','publish','archive') then raise exception 'Invalid operation' using errcode='22023'; end if;
 if p_status is not null and p_action<>'create' then
  raise exception 'Status changes require publish/archive actions' using errcode='22023';
 end if;
 if p_fee is not null and p_fee<0 then raise exception 'Fee must be nonnegative' using errcode='23514'; end if;
 if p_action='create' then
  if nullif(btrim(p_slug),'') is null or nullif(btrim(p_title),'') is null then raise exception 'Slug and title required' using errcode='22023'; end if;
  if p_status is not null and p_status<>'draft'::public.competition_status then
   raise exception 'Create must start in draft state' using errcode='22023'; end if;
  insert into public.competitions(slug,title,description,registration_start,registration_end,event_date,fee,status)
  values(btrim(p_slug),btrim(p_title),p_description,p_start,p_end,p_event_date,coalesce(p_fee,0),'draft') returning * into v;
 elsif p_action='update' then
  select * into v from public.competitions where id=p_id for update;
  if not found then raise exception 'Competition not found' using errcode='P0002'; end if;
  if v.status='archived' then raise exception 'Archived competition is read-only' using errcode='23514'; end if;
  update public.competitions set slug=coalesce(p_slug,slug),title=coalesce(p_title,title),
   description=coalesce(p_description,description),registration_start=coalesce(p_start,registration_start),
   registration_end=coalesce(p_end,registration_end),event_date=coalesce(p_event_date,event_date),
   fee=coalesce(p_fee,fee) where id=p_id returning * into v;
 elsif p_action='publish' then
  select * into v from public.competitions where id=p_id for update;
  if not found then raise exception 'Competition not found' using errcode='P0002'; end if;
  if v.status <> 'draft' then raise exception 'Only drafts can be published' using errcode='23514'; end if;
  if v.registration_start is null or v.registration_end is null or v.registration_start>v.registration_end
  then raise exception 'Valid registration window required' using errcode='23514'; end if;
  update public.competitions set status='published'::public.competition_status where id=p_id returning * into v;
 else
  update public.competitions set status='archived'::public.competition_status where id=p_id returning * into v;
  if not found then raise exception 'Competition not found' using errcode='P0002'; end if;
 end if;
 if nullif(btrim(v.slug),'') is null or nullif(btrim(v.title),'') is null then
  raise exception 'Slug and title required' using errcode='22023';
 end if;
 if v.registration_start is not null and v.registration_end is not null
   and v.registration_start > v.registration_end then
  raise exception 'Invalid deadline window' using errcode='23514';
 end if;
 if v.status='published' and (v.registration_start is null or v.registration_end is null or v.fee is distinct from 0::numeric) then
  raise exception 'Published competition requires a registration window and zero fee' using errcode='23514';
 end if;
 insert into public.audit_logs(actor_id,action,entity_table,entity_id) values(auth.uid(),'admin_competition_'||p_action,'competitions',v.id);
 return to_jsonb(v);
end;$$;

-- Keep FAQ management grants intact; existing RLS policies authorize writes.
grant select,insert,update,delete on public.faq_entries to authenticated;

-- Paginated application list; only the administrator receives names and competition titles.
create or replace function public.admin_list_applications(
  p_query text default null, p_status public.application_status default null,
  p_limit integer default 25, p_offset integer default 0
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_administrator() then
    raise exception 'Administrator required' using errcode = '42501';
  end if;
  if p_limit is null or p_offset is null or p_limit not between 1 and 100 or p_offset < 0 then
    raise exception 'Invalid pagination' using errcode = '22023';
  end if;
  return coalesce((
    select jsonb_agg(to_jsonb(q) order by q.created_at desc, q.id)
    from (
      select a.id, a.status, a.created_at, a.last_registered_at, a.cancelled_at,
        concat_ws(' ', p.first_name, p.last_name) as participant_name,
        c.title as competition_title
      from public.applications a
      join public.participants p on p.id = a.participant_id
      join public.competitions c on c.id = a.competition_id
      where (p_status is null or a.status = p_status)
        and (p_query is null or concat_ws(' ', p.first_name, p.last_name, c.title)
          ilike '%' || btrim(p_query) || '%')
      order by a.created_at desc, a.id limit p_limit offset p_offset
    ) q
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.admin_list_applications(text,public.application_status,integer,integer)
from public, anon, authenticated, service_role;
grant execute on function public.admin_list_applications(text,public.application_status,integer,integer)
to authenticated;
