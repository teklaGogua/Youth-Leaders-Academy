-- Exam results, stage-1 advancement threshold, and administrator scoring/publishing RPCs.
-- Supports integer and decimal scores of arbitrary non-negative scale via numeric(10, 2).
-- Direct table writes remain revoked; all mutations go through administrator-guarded RPCs.

alter table public.competitions
  add column if not exists stage_1_threshold numeric(10, 2);

alter table public.competitions
  drop constraint if exists competitions_stage_1_threshold_nonnegative;

alter table public.competitions
  add constraint competitions_stage_1_threshold_nonnegative
  check (stage_1_threshold is null or stage_1_threshold >= 0);

create table if not exists public.exam_results (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications (id) on delete cascade,
  stage smallint not null default 1 check (stage in (1, 2)),
  score numeric(10, 2) check (score is null or score >= 0),
  is_published boolean not null default false,
  published_at timestamptz,
  published_by uuid references public.profiles (id) on delete set null,
  passed_to_next_stage boolean,
  graded_by uuid references public.profiles (id) on delete set null,
  graded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint exam_results_application_stage_unique unique (application_id, stage),
  constraint exam_results_published_timestamp_check check (
    not is_published or published_at is not null
  )
);

create index if not exists exam_results_application_stage_idx
  on public.exam_results (application_id, stage);

create index if not exists exam_results_published_idx
  on public.exam_results (is_published, stage);

drop trigger if exists exam_results_set_updated_at on public.exam_results;
create trigger exam_results_set_updated_at
before update on public.exam_results
for each row execute function public.set_updated_at();

alter table public.exam_results enable row level security;

revoke all on table public.exam_results from anon, authenticated;
grant select on table public.exam_results to authenticated;
grant all on table public.exam_results to service_role;

drop policy if exists exam_results_admin_select on public.exam_results;
create policy exam_results_admin_select
on public.exam_results
for select
to authenticated
using ((select public.is_administrator()));

drop policy if exists exam_results_student_select_published on public.exam_results;
create policy exam_results_student_select_published
on public.exam_results
for select
to authenticated
using (
  is_published = true
  and exists (
    select 1
    from public.applications a
    join public.participants p on p.id = a.participant_id
    where a.id = exam_results.application_id
      and p.user_id = (select auth.uid())
  )
);

create or replace function public.admin_set_exam_score(
  p_application_id uuid,
  p_score numeric,
  p_stage smallint default 1
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid := (select auth.uid());
  v_app public.applications%rowtype;
  v_threshold numeric(10, 2);
  v_passed boolean;
  v_result public.exam_results%rowtype;
begin
  if not public.is_administrator() then
    raise exception 'Administrator required' using errcode = '42501';
  end if;

  if p_stage is null or p_stage not in (1, 2) then
    raise exception 'Invalid exam stage' using errcode = '22023';
  end if;

  if p_score is not null and p_score < 0 then
    raise exception 'Score must be nonnegative' using errcode = '23514';
  end if;

  select * into v_app
  from public.applications
  where id = p_application_id
  for update;

  if not found then
    raise exception 'Application not found' using errcode = 'P0002';
  end if;

  if v_app.status = 'cancelled'::public.application_status then
    raise exception 'Cannot score a cancelled application' using errcode = '23514';
  end if;

  if p_stage = 1 then
    select c.stage_1_threshold into v_threshold
    from public.competitions c
    where c.id = v_app.competition_id;
  end if;

  if p_stage = 1 and v_threshold is not null and p_score is not null then
    v_passed := (round(p_score, 2) >= v_threshold);
  else
    v_passed := null;
  end if;

  insert into public.exam_results (
    application_id,
    stage,
    score,
    passed_to_next_stage,
    graded_by,
    graded_at
  )
  values (
    p_application_id,
    p_stage,
    case when p_score is null then null else round(p_score, 2) end,
    v_passed,
    v_actor_id,
    case when p_score is null then null else now() end
  )
  on conflict (application_id, stage) do update
  set
    score = excluded.score,
    passed_to_next_stage = excluded.passed_to_next_stage,
    graded_by = excluded.graded_by,
    graded_at = excluded.graded_at
  returning * into v_result;

  insert into public.audit_logs (actor_id, action, entity_table, entity_id)
  values (v_actor_id, 'admin_set_exam_score', 'exam_results', v_result.id);

  return to_jsonb(v_result);
end;
$$;

revoke all on function public.admin_set_exam_score(uuid, numeric, smallint)
from public, anon, authenticated, service_role;
grant execute on function public.admin_set_exam_score(uuid, numeric, smallint)
to authenticated;

create or replace function public.admin_bulk_set_exam_scores(
  p_entries jsonb,
  p_stage smallint default 1
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid := (select auth.uid());
  v_entry jsonb;
  v_app_id uuid;
  v_score numeric;
  v_app public.applications%rowtype;
  v_threshold numeric(10, 2);
  v_passed boolean;
  v_count integer := 0;
begin
  if not public.is_administrator() then
    raise exception 'Administrator required' using errcode = '42501';
  end if;

  if p_stage is null or p_stage not in (1, 2) then
    raise exception 'Invalid exam stage' using errcode = '22023';
  end if;

  if p_entries is null or jsonb_typeof(p_entries) <> 'array' then
    raise exception 'Entries must be a JSON array' using errcode = '22023';
  end if;

  for v_entry in select value from jsonb_array_elements(p_entries)
  loop
    if jsonb_typeof(v_entry) <> 'object' or nullif(btrim(v_entry->>'application_id'), '') is null then
      raise exception 'Each entry requires application_id' using errcode = '22023';
    end if;

    v_app_id := (v_entry->>'application_id')::uuid;

    if v_entry ? 'score' and v_entry->'score' <> 'null'::jsonb then
      v_score := (v_entry->>'score')::numeric;
      if v_score < 0 then
        raise exception 'Score must be nonnegative' using errcode = '23514';
      end if;
    else
      v_score := null;
    end if;

    select * into v_app
    from public.applications
    where id = v_app_id
    for update;

    if not found then
      raise exception 'Application not found' using errcode = 'P0002';
    end if;

    if v_app.status = 'cancelled'::public.application_status then
      raise exception 'Cannot score a cancelled application' using errcode = '23514';
    end if;

    v_threshold := null;
    if p_stage = 1 then
      select c.stage_1_threshold into v_threshold
      from public.competitions c
      where c.id = v_app.competition_id;
    end if;

    if p_stage = 1 and v_threshold is not null and v_score is not null then
      v_passed := (round(v_score, 2) >= v_threshold);
    else
      v_passed := null;
    end if;

    insert into public.exam_results (
      application_id,
      stage,
      score,
      passed_to_next_stage,
      graded_by,
      graded_at
    )
    values (
      v_app_id,
      p_stage,
      case when v_score is null then null else round(v_score, 2) end,
      v_passed,
      v_actor_id,
      case when v_score is null then null else now() end
    )
    on conflict (application_id, stage) do update
    set
      score = excluded.score,
      passed_to_next_stage = excluded.passed_to_next_stage,
      graded_by = excluded.graded_by,
      graded_at = excluded.graded_at;

    v_count := v_count + 1;
  end loop;

  insert into public.audit_logs (actor_id, action, entity_table, entity_id, reason)
  values (
    v_actor_id,
    'admin_bulk_set_exam_scores',
    'exam_results',
    null,
    'stage=' || p_stage::text || ',count=' || v_count::text
  );

  return jsonb_build_object('updated_count', v_count, 'stage', p_stage);
end;
$$;

revoke all on function public.admin_bulk_set_exam_scores(jsonb, smallint)
from public, anon, authenticated, service_role;
grant execute on function public.admin_bulk_set_exam_scores(jsonb, smallint)
to authenticated;

create or replace function public.admin_set_stage_threshold(
  p_competition_id uuid,
  p_threshold numeric
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid := (select auth.uid());
  v_comp public.competitions%rowtype;
  v_rounded numeric(10, 2);
begin
  if not public.is_administrator() then
    raise exception 'Administrator required' using errcode = '42501';
  end if;

  if p_threshold is not null and p_threshold < 0 then
    raise exception 'Threshold must be nonnegative' using errcode = '23514';
  end if;

  v_rounded := case when p_threshold is null then null else round(p_threshold, 2) end;

  update public.competitions
  set stage_1_threshold = v_rounded
  where id = p_competition_id
  returning * into v_comp;

  if not found then
    raise exception 'Competition not found' using errcode = 'P0002';
  end if;

  update public.exam_results er
  set passed_to_next_stage = case
    when v_rounded is null or er.score is null then null
    else er.score >= v_rounded
  end
  from public.applications a
  where er.application_id = a.id
    and a.competition_id = p_competition_id
    and er.stage = 1;

  insert into public.audit_logs (actor_id, action, entity_table, entity_id)
  values (v_actor_id, 'admin_set_stage_threshold', 'competitions', v_comp.id);

  return to_jsonb(v_comp);
end;
$$;

revoke all on function public.admin_set_stage_threshold(uuid, numeric)
from public, anon, authenticated, service_role;
grant execute on function public.admin_set_stage_threshold(uuid, numeric)
to authenticated;

create or replace function public.admin_publish_exam_results(
  p_competition_id uuid,
  p_stage smallint default 1,
  p_publish boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid := (select auth.uid());
  v_comp public.competitions%rowtype;
  v_count integer := 0;
begin
  if not public.is_administrator() then
    raise exception 'Administrator required' using errcode = '42501';
  end if;

  if p_stage is null or p_stage not in (1, 2) then
    raise exception 'Invalid exam stage' using errcode = '22023';
  end if;

  if p_publish is null then
    raise exception 'Publish flag is required' using errcode = '22023';
  end if;

  select * into v_comp
  from public.competitions
  where id = p_competition_id
  for update;

  if not found then
    raise exception 'Competition not found' using errcode = 'P0002';
  end if;

  update public.exam_results er
  set
    is_published = p_publish,
    published_at = case when p_publish then coalesce(er.published_at, now()) else null end,
    published_by = case when p_publish then v_actor_id else null end,
    passed_to_next_stage = case
      when p_stage = 1 and v_comp.stage_1_threshold is not null and er.score is not null
        then er.score >= v_comp.stage_1_threshold
      else er.passed_to_next_stage
    end
  from public.applications a
  where er.application_id = a.id
    and a.competition_id = p_competition_id
    and er.stage = p_stage
    and (not p_publish or er.score is not null);

  get diagnostics v_count = row_count;

  insert into public.audit_logs (actor_id, action, entity_table, entity_id, reason)
  values (
    v_actor_id,
    case when p_publish then 'admin_publish_exam_results' else 'admin_unpublish_exam_results' end,
    'competitions',
    p_competition_id,
    'stage=' || p_stage::text || ',count=' || v_count::text
  );

  return jsonb_build_object(
    'competition_id', p_competition_id,
    'stage', p_stage,
    'is_published', p_publish,
    'affected_count', v_count
  );
end;
$$;

revoke all on function public.admin_publish_exam_results(uuid, smallint, boolean)
from public, anon, authenticated, service_role;
grant execute on function public.admin_publish_exam_results(uuid, smallint, boolean)
to authenticated;

create or replace function public.admin_list_applications(
  p_query text default null,
  p_status public.application_status default null,
  p_limit integer default 25,
  p_offset integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = ''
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
      select
        a.id,
        a.competition_id,
        a.status,
        a.created_at,
        a.last_registered_at,
        a.cancelled_at,
        concat_ws(' ', p.first_name, p.last_name) as participant_name,
        c.title as competition_title,
        c.stage_1_threshold,
        er.score as exam_1_score,
        coalesce(er.is_published, false) as exam_1_published,
        er.published_at as exam_1_published_at,
        er.passed_to_next_stage
      from public.applications a
      join public.participants p on p.id = a.participant_id
      join public.competitions c on c.id = a.competition_id
      left join public.exam_results er on er.application_id = a.id and er.stage = 1
      where (p_status is null or a.status = p_status)
        and (
          p_query is null
          or concat_ws(' ', p.first_name, p.last_name, c.title) ilike '%' || btrim(p_query) || '%'
        )
      order by a.created_at desc, a.id
      limit p_limit offset p_offset
    ) q
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.admin_list_applications(text, public.application_status, integer, integer)
from public, anon, authenticated, service_role;
grant execute on function public.admin_list_applications(text, public.application_status, integer, integer)
to authenticated;
