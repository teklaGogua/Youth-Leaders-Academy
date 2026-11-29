-- Account-state enforcement at database mutation boundaries.
-- Existing sessions are unable to mutate application/participant registration state after deactivation.
create or replace function public.enforce_active_account_mutation()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
 if (select auth.uid()) is not null and not public.is_account_active((select auth.uid())) then
  raise exception 'Active account required' using errcode='42501';
 end if;
 return new;
end;$$;
revoke all on function public.enforce_active_account_mutation() from public,anon,authenticated,service_role;

drop trigger if exists active_account_application_guard on public.applications;
create trigger active_account_application_guard before insert or update on public.applications
for each row execute function public.enforce_active_account_mutation();

drop trigger if exists active_account_registration_guard on public.participant_registrations;
create trigger active_account_registration_guard before insert or update on public.participant_registrations
for each row execute function public.enforce_active_account_mutation();

-- Auth banning is a separate immediate login gate. Database triggers protect mutation paths
-- from still-valid JWTs until the session expires or refresh is rejected.

-- Revoke independent column grants as well as table grants, including hosted drift.
do $$
declare
  v_table text;
  v_columns text;
begin
  foreach v_table in array array['applications','competitions','participants'] loop
    select string_agg(quote_ident(attname), ', ' order by attnum)
      into v_columns
    from pg_attribute
    where attrelid = format('public.%I', v_table)::regclass
      and attnum > 0 and not attisdropped;
    execute format('revoke insert (%s), update (%s) on public.%I from public, anon, authenticated',
      v_columns, v_columns, v_table);
    execute format('revoke insert, update, delete on public.%I from public, anon, authenticated', v_table);
  end loop;
end;
$$;

-- Existing JWTs must not retain access to private registration data.
drop policy if exists participant_registrations_read_self_or_admin on public.participant_registrations;
create policy participant_registrations_read_self_or_admin
on public.participant_registrations for select to authenticated
using ((user_id = (select auth.uid()) and public.is_account_active(user_id))
  or (select public.is_administrator()));

drop policy if exists profiles_update_self on public.profiles;
create policy profiles_update_self on public.profiles for update to authenticated
using (id = (select auth.uid()) and public.is_account_active(id))
with check (id = (select auth.uid()) and public.is_account_active(id));

drop policy if exists applications_read_own_or_admin on public.applications;
create policy applications_read_own_or_admin on public.applications for select to authenticated
using ((select public.is_administrator()) or exists (
  select 1 from public.participants p
  where p.id = applications.participant_id and p.user_id = (select auth.uid())
  and public.is_account_active(p.user_id)
));

-- Serialize new guardian token creation with account deactivation.
create or replace function public.enforce_guardian_token_account()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  perform 1 from public.profiles
  where id = new.user_id and account_status = 'active' for share;
  if not found then
    raise exception 'Active account required' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.enforce_guardian_token_account() from public, anon, authenticated, service_role;
create trigger guardian_token_active_account before insert on public.guardian_verification_tokens
for each row execute function public.enforce_guardian_token_account();

create or replace function public.revoke_deactivated_guardian_tokens()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  update public.guardian_verification_tokens set used_at = now()
  where user_id = new.id and used_at is null;
  return new;
end;
$$;
revoke all on function public.revoke_deactivated_guardian_tokens() from public, anon, authenticated, service_role;
create trigger profiles_revoke_deactivated_guardian_tokens
after update of account_status on public.profiles
for each row when (old.account_status is distinct from new.account_status and new.account_status = 'deactivated')
execute function public.revoke_deactivated_guardian_tokens();

-- Serialize participant operations with deactivation before locking workflow rows.
create or replace function public.require_active_account()
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform 1 from public.profiles
  where id = (select auth.uid()) and account_status = 'active' for share;
  if not found or not public.is_account_active((select auth.uid())) then
    raise exception 'Active account required' using errcode = '42501';
  end if;
end;
$$;
revoke all on function public.require_active_account() from public, anon, authenticated, service_role;

create or replace function public.save_participant_registration_step(
  p_step integer,
  p_payload jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_registration public.participant_registrations%rowtype;
  v_email text;
  v_terms_version text;
  v_privacy_version text;
  v_guardian_consent_version text;
begin
  perform public.require_active_account();
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_step is null or p_step not between 1 and 4
    or p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'Invalid registration step' using errcode = '22023';
  end if;
  if not exists (select 1 from public.profiles
    where id = v_user_id and role = 'participant'::public.app_role) then
    raise exception 'Participant account required' using errcode = '42501';
  end if;

  insert into public.participant_registrations (user_id)
  values (v_user_id) on conflict (user_id) do nothing;
  select * into v_registration from public.participant_registrations
    where user_id = v_user_id for update;

  if v_registration.completed_at is not null then
    raise exception 'Completed registration cannot be edited' using errcode = '23514';
  end if;
  if p_step > 1 and v_registration.step_1_completed_at is null then
    raise exception 'Complete personal information first' using errcode = '23514';
  end if;
  if p_step > 2 and v_registration.step_2_completed_at is null then
    raise exception 'Complete education information first' using errcode = '23514';
  end if;
  if p_step > 3 and (
    v_registration.step_3_completed_at is null
    or v_registration.guardian_verified_at is null
    or v_registration.guardian_verified_email is distinct from v_registration.guardian_email
    or v_registration.parental_consent_at is null
  ) then
    raise exception 'Guardian verification and explicit consent are required' using errcode = '23514';
  end if;

  if p_step = 1 then
    if length(btrim(coalesce(p_payload->>'firstName',''))) < 2
      or length(btrim(coalesce(p_payload->>'lastName',''))) < 2
      or coalesce((p_payload->>'age')::integer, 0) < 1
      or length(btrim(coalesce(p_payload->>'biography',''))) < 10 then
      raise exception 'Personal information is incomplete or invalid' using errcode = '23514';
    end if;
    update public.participant_registrations set
      first_name = btrim(p_payload->>'firstName'),
      last_name = btrim(p_payload->>'lastName'),
      age = (p_payload->>'age')::smallint,
      biography = btrim(p_payload->>'biography'),
      school = null, grade = null, teacher_name = null,
      guardian_full_name = null, guardian_phone = null, guardian_email = null,
      guardian_verified_at = null, guardian_verified_email = null,
      parental_consent_at = null, parental_consent_rejected_at = null,
      parental_consent_terms_version = null,
      parental_consent_privacy_version = null, parental_consent_version = null,
      step_1_completed_at = now(), step_2_completed_at = null,
      step_3_completed_at = null, step_4_completed_at = null,
      terms_version = null, terms_accepted_at = null,
      privacy_version = null, privacy_accepted_at = null,
      updated_at = now()
    where user_id = v_user_id;
  elsif p_step = 2 then
    if length(btrim(coalesce(p_payload->>'school',''))) < 2
      or length(btrim(coalesce(p_payload->>'grade',''))) < 1
      or length(btrim(coalesce(p_payload->>'teacherName',''))) < 2 then
      raise exception 'Education information is incomplete or invalid' using errcode = '23514';
    end if;
    update public.participant_registrations set
      school = btrim(p_payload->>'school'), grade = btrim(p_payload->>'grade'),
      teacher_name = btrim(p_payload->>'teacherName'),
      guardian_full_name = null, guardian_phone = null, guardian_email = null,
      guardian_verified_at = null, guardian_verified_email = null,
      parental_consent_at = null, parental_consent_rejected_at = null,
      parental_consent_terms_version = null,
      parental_consent_privacy_version = null, parental_consent_version = null,
      step_2_completed_at = now(), step_3_completed_at = null,
      step_4_completed_at = null, terms_version = null, terms_accepted_at = null,
      privacy_version = null, privacy_accepted_at = null, updated_at = now()
    where user_id = v_user_id;
  elsif p_step = 3 then
    v_email := lower(btrim(coalesce(p_payload->>'guardianEmail','')));
    if length(btrim(coalesce(p_payload->>'guardianFullName',''))) < 3
      or length(btrim(coalesce(p_payload->>'guardianPhone',''))) < 6
      or v_email !~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$' then
      raise exception 'Guardian information is incomplete or invalid' using errcode = '23514';
    end if;
    update public.participant_registrations set
      guardian_verified_at = case when guardian_full_name is distinct from btrim(p_payload->>'guardianFullName')
        or guardian_phone is distinct from btrim(p_payload->>'guardianPhone')
        or guardian_email is distinct from v_email then null else guardian_verified_at end,
      guardian_verified_email = case when guardian_full_name is distinct from btrim(p_payload->>'guardianFullName')
        or guardian_phone is distinct from btrim(p_payload->>'guardianPhone')
        or guardian_email is distinct from v_email then null else guardian_verified_email end,
      parental_consent_rejected_at = case when guardian_email is distinct from v_email
        or guardian_full_name is distinct from btrim(p_payload->>'guardianFullName')
        or guardian_phone is distinct from btrim(p_payload->>'guardianPhone') then null else parental_consent_rejected_at end,
      parental_consent_at = case when guardian_email is distinct from v_email
        or guardian_full_name is distinct from btrim(p_payload->>'guardianFullName')
        or guardian_phone is distinct from btrim(p_payload->>'guardianPhone') then null else parental_consent_at end,
      parental_consent_terms_version = case when guardian_email is distinct from v_email
        or guardian_full_name is distinct from btrim(p_payload->>'guardianFullName')
        or guardian_phone is distinct from btrim(p_payload->>'guardianPhone') then null else parental_consent_terms_version end,
      parental_consent_privacy_version = case when guardian_email is distinct from v_email
        or guardian_full_name is distinct from btrim(p_payload->>'guardianFullName')
        or guardian_phone is distinct from btrim(p_payload->>'guardianPhone') then null else parental_consent_privacy_version end,
      parental_consent_version = case when guardian_email is distinct from v_email
        or guardian_full_name is distinct from btrim(p_payload->>'guardianFullName')
        or guardian_phone is distinct from btrim(p_payload->>'guardianPhone') then null else parental_consent_version end,
      guardian_full_name = btrim(p_payload->>'guardianFullName'),
      guardian_phone = btrim(p_payload->>'guardianPhone'), guardian_email = v_email,
      step_3_completed_at = now(), step_4_completed_at = null,
      terms_version = null, terms_accepted_at = null,
      privacy_version = null, privacy_accepted_at = null, updated_at = now()
    where user_id = v_user_id;
  else
    if coalesce((p_payload->>'termsAccepted')::boolean, false) is not true
      or coalesce((p_payload->>'privacyAccepted')::boolean, false) is not true then
      raise exception 'Both legal agreements must be accepted' using errcode = '23514';
    end if;
    select version into v_terms_version from public.legal_documents
      where document_type = 'terms' and is_current order by created_at desc limit 1;
    select version into v_privacy_version from public.legal_documents
      where document_type = 'privacy' and is_current order by created_at desc limit 1;
    select version into v_guardian_consent_version from public.legal_documents
      where document_type = 'guardian_consent' and is_current
      order by created_at desc limit 1;
    if v_terms_version is null or v_privacy_version is null
      or v_guardian_consent_version is null
      or p_payload->>'termsVersion' is distinct from v_terms_version
      or p_payload->>'privacyVersion' is distinct from v_privacy_version then
      raise exception 'Legal documents changed; review the current versions' using errcode = '23514';
    end if;
    if v_registration.parental_consent_at is null
      or v_registration.parental_consent_terms_version is distinct from v_terms_version
      or v_registration.parental_consent_privacy_version is distinct from v_privacy_version
      or v_registration.parental_consent_version is distinct from v_guardian_consent_version then
      raise exception 'Guardian consent for the current legal versions is required' using errcode = '23514';
    end if;
    update public.participant_registrations set
      terms_version = v_terms_version, terms_accepted_at = now(),
      privacy_version = v_privacy_version, privacy_accepted_at = now(),
      step_4_completed_at = now(), updated_at = now()
    where user_id = v_user_id;
  end if;

  select * into v_registration from public.participant_registrations where user_id = v_user_id;
  return to_jsonb(v_registration) || jsonb_build_object(
    'next_step', case
      when v_registration.step_1_completed_at is null then 1
      when v_registration.step_2_completed_at is null then 2
      when v_registration.step_3_completed_at is null
        or v_registration.guardian_verified_at is null
        or v_registration.guardian_verified_email is distinct from v_registration.guardian_email
        or v_registration.parental_consent_at is null then 3
      when v_registration.step_4_completed_at is null then 4
      else 5 end
  );
end;
$$;

create or replace function public.complete_participant_registration()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_registration public.participant_registrations%rowtype;
begin
  perform public.require_active_account();
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles
    where id = v_user_id and role = 'participant'::public.app_role) then
    raise exception 'Participant account required' using errcode = '42501';
  end if;

  select * into v_registration from public.participant_registrations
  where user_id = v_user_id for update;

  if not found
    or v_registration.step_1_completed_at is null
    or v_registration.step_2_completed_at is null
    or v_registration.step_3_completed_at is null
    or v_registration.step_4_completed_at is null
    or v_registration.guardian_verified_at is null
    or v_registration.guardian_verified_email is distinct from v_registration.guardian_email
    or v_registration.terms_accepted_at is null
    or v_registration.privacy_accepted_at is null
    or v_registration.parental_consent_at is null
    or v_registration.parental_consent_terms_version is distinct from v_registration.terms_version
    or v_registration.parental_consent_privacy_version is distinct from v_registration.privacy_version
    or not exists (select 1 from public.legal_documents
      where document_type = 'terms' and is_current
        and version = v_registration.terms_version)
    or not exists (select 1 from public.legal_documents
      where document_type = 'privacy' and is_current
        and version = v_registration.privacy_version)
    or not exists (select 1 from public.legal_documents
      where document_type = 'guardian_consent' and is_current
        and version = v_registration.parental_consent_version) then
    raise exception 'Registration requirements are not complete' using errcode = '23514';
  end if;

  insert into public.participants (
    user_id, first_name, last_name, age, biography, school, grade, teacher_name,
    parent_contact_name, parent_contact_phone, parent_contact_email
  ) values (
    v_user_id, v_registration.first_name, v_registration.last_name, v_registration.age,
    v_registration.biography, v_registration.school, v_registration.grade,
    v_registration.teacher_name, v_registration.guardian_full_name,
    v_registration.guardian_phone, v_registration.guardian_email
  )
  on conflict (user_id) do update set
    first_name = excluded.first_name, last_name = excluded.last_name, age = excluded.age,
    biography = excluded.biography, school = excluded.school, grade = excluded.grade,
    teacher_name = excluded.teacher_name, parent_contact_name = excluded.parent_contact_name,
    parent_contact_phone = excluded.parent_contact_phone,
    parent_contact_email = excluded.parent_contact_email;

  update public.participant_registrations
  set completed_at = coalesce(completed_at, now()), updated_at = now()
  where user_id = v_user_id;
  return true;
end;
$$;

create or replace function public.update_participant_profile(p_section text, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_row public.participant_registrations%rowtype;
  v_changed boolean := false;
begin
  perform public.require_active_account();
  if v_user_id is null or not exists (
    select 1 from public.profiles
    where id = v_user_id and role = 'participant'::public.app_role
  ) then
    raise exception 'Participant account required' using errcode = '42501';
  end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'Invalid payload' using errcode = '22023';
  end if;

  insert into public.participant_registrations(user_id)
  values (v_user_id) on conflict (user_id) do nothing;
  select * into v_row
  from public.participant_registrations
  where user_id = v_user_id for update;

  if p_section = 'personal' then
    if length(btrim(coalesce(p_payload->>'firstName', ''))) < 2
      or length(btrim(coalesce(p_payload->>'lastName', ''))) < 2
      or coalesce((p_payload->>'age')::int, 0) not between 1 and 100
      or length(btrim(coalesce(p_payload->>'biography', ''))) not between 10 and 1500 then
      raise exception 'Invalid personal information' using errcode = '23514';
    end if;
    update public.participant_registrations
    set first_name = btrim(p_payload->>'firstName'),
        last_name = btrim(p_payload->>'lastName'),
        age = (p_payload->>'age')::smallint,
        biography = btrim(p_payload->>'biography'),
        updated_at = now()
    where user_id = v_user_id;
  elsif p_section = 'education' then
    if length(btrim(coalesce(p_payload->>'school', ''))) < 2
      or length(btrim(coalesce(p_payload->>'grade', ''))) < 1
      or length(btrim(coalesce(p_payload->>'teacherName', ''))) < 2 then
      raise exception 'Invalid education information' using errcode = '23514';
    end if;
    update public.participant_registrations
    set school = btrim(p_payload->>'school'),
        grade = btrim(p_payload->>'grade'),
        teacher_name = btrim(p_payload->>'teacherName'),
        updated_at = now()
    where user_id = v_user_id;
  elsif p_section = 'guardian' then
    if length(btrim(coalesce(p_payload->>'guardianFullName', ''))) < 3
      or length(btrim(coalesce(p_payload->>'guardianPhone', ''))) < 6
      or lower(btrim(coalesce(p_payload->>'guardianEmail', ''))) !~
        '^[a-z0-9._%+-]+@[a-z0-9.-]+[.][a-z]{2,}$' then
      raise exception 'Invalid guardian information' using errcode = '23514';
    end if;

    v_changed :=
      v_row.guardian_full_name is distinct from btrim(p_payload->>'guardianFullName')
      or v_row.guardian_phone is distinct from btrim(p_payload->>'guardianPhone')
      or v_row.guardian_email is distinct from lower(btrim(p_payload->>'guardianEmail'));

    update public.participant_registrations
    set guardian_full_name = btrim(p_payload->>'guardianFullName'),
        guardian_phone = btrim(p_payload->>'guardianPhone'),
        guardian_email = lower(btrim(p_payload->>'guardianEmail')),
        guardian_verified_at = case when v_changed then null else guardian_verified_at end,
        guardian_verified_email = case when v_changed then null else guardian_verified_email end,
        parental_consent_at = case when v_changed then null else parental_consent_at end,
        parental_consent_rejected_at = case when v_changed then null else parental_consent_rejected_at end,
        parental_consent_terms_version = case when v_changed then null else parental_consent_terms_version end,
        parental_consent_privacy_version = case when v_changed then null else parental_consent_privacy_version end,
        parental_consent_version = case when v_changed then null else parental_consent_version end,
        guardian_consent_pending_at = case when v_changed then now() else guardian_consent_pending_at end,
        updated_at = now()
    where user_id = v_user_id;
  else
    raise exception 'Unsupported section' using errcode = '22023';
  end if;

  select * into v_row from public.participant_registrations where user_id = v_user_id;
  if v_row.completed_at is not null then
    insert into public.participants (
      user_id, first_name, last_name, age, biography, school, grade, teacher_name,
      parent_contact_name, parent_contact_phone, parent_contact_email
    ) values (
      v_user_id, v_row.first_name, v_row.last_name, v_row.age, v_row.biography,
      v_row.school, v_row.grade, v_row.teacher_name, v_row.guardian_full_name,
      v_row.guardian_phone, v_row.guardian_email
    )
    on conflict (user_id) do update set
      first_name = excluded.first_name,
      last_name = excluded.last_name,
      age = excluded.age,
      biography = excluded.biography,
      school = excluded.school,
      grade = excluded.grade,
      teacher_name = excluded.teacher_name,
      parent_contact_name = excluded.parent_contact_name,
      parent_contact_phone = excluded.parent_contact_phone,
      parent_contact_email = excluded.parent_contact_email;
  end if;

  return jsonb_build_object('registration', to_jsonb(v_row), 'guardianChanged', v_changed);
end;
$$;

create or replace function public.register_for_competition(p_competition_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_user_id uuid := (select auth.uid());
  v_role public.app_role;
  v_registration public.participant_registrations%rowtype;
  v_participant_id uuid;
  v_competition public.competitions%rowtype;
  v_application public.applications%rowtype;
begin
  perform public.require_active_account();
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  select role into v_role from public.profiles where id = v_user_id;
  if v_role is distinct from 'participant'::public.app_role then
    raise exception 'Participant account required' using errcode = '42501';
  end if;

  -- Lock the participant registration first to serialize all of this participant's requests.
  select * into v_registration from public.participant_registrations
  where user_id = v_user_id for update;
  if not found or v_registration.completed_at is null then
    raise exception 'Participant registration is incomplete' using errcode = '23514';
  end if;

  select id into v_participant_id from public.participants
  where user_id = v_user_id for update;
  if v_participant_id is null then
    raise exception 'Completed participant record is unavailable' using errcode = '23514';
  end if;

  -- Check current versions only. Placeholder documents remain usable as recorded versions;
  -- this intentionally does not introduce an approved_at requirement.
  if v_registration.guardian_consent_pending_at is not null
    or v_registration.guardian_verified_at is null
    or v_registration.guardian_verified_email is distinct from v_registration.guardian_email
    or v_registration.parental_consent_at is null
    or v_registration.parental_consent_rejected_at is not null
    or v_registration.terms_accepted_at is null
    or v_registration.privacy_accepted_at is null
    or v_registration.terms_version is null
    or v_registration.privacy_version is null
    or v_registration.parental_consent_terms_version is distinct from v_registration.terms_version
    or v_registration.parental_consent_privacy_version is distinct from v_registration.privacy_version
    or v_registration.parental_consent_version is null
    or not exists (select 1 from public.legal_documents d where d.document_type='terms'
      and d.is_current and d.version=v_registration.terms_version)
    or not exists (select 1 from public.legal_documents d where d.document_type='privacy'
      and d.is_current and d.version=v_registration.privacy_version)
    or not exists (select 1 from public.legal_documents d where d.document_type='guardian_consent'
      and d.is_current and d.version=v_registration.parental_consent_version) then
    raise exception 'Current guardian consent is required' using errcode = '23514';
  end if;

  select * into v_competition from public.competitions
  where id = p_competition_id for update;
  if not found or v_competition.status <> 'published'::public.competition_status then
    raise exception 'Competition is not published' using errcode = '23514';
  end if;
  if v_competition.fee is distinct from 0::numeric then
    raise exception 'Only free competitions can be registered' using errcode = '23514';
  end if;
  if v_competition.registration_start is null
    or v_competition.registration_end is null
    or v_competition.registration_start > v_competition.registration_end
    or v_competition.registration_start > now()
    or v_competition.registration_end < now() then
    raise exception 'Competition registration period is closed' using errcode = '23514';
  end if;

  select * into v_application from public.applications
  where participant_id = v_participant_id and competition_id = p_competition_id for update;
  if found then
    if v_application.status = 'registered'::public.application_status then
      return to_jsonb(v_application);
    end if;
    if v_application.status <> 'cancelled'::public.application_status then
      raise exception 'Application cannot be registered from its current status'
        using errcode = '23514';
    end if;
    update public.applications
    set status='registered'::public.application_status, cancelled_at=null,
        last_registered_at=now(), updated_at=now()
    where id=v_application.id returning * into v_application;
    insert into public.audit_logs(actor_id,action,entity_table,entity_id)
    values(v_user_id,'application_re_registered','applications',v_application.id);
    return to_jsonb(v_application);
  end if;

  insert into public.applications(participant_id,competition_id,status,last_registered_at)
  values(v_participant_id,p_competition_id,'registered'::public.application_status,now())
  returning * into v_application;
  insert into public.audit_logs(actor_id,action,entity_table,entity_id)
  values(v_user_id,'application_registered','applications',v_application.id);
  return to_jsonb(v_application);
end;
$$;

create or replace function public.cancel_competition_registration(p_application_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_user_id uuid := (select auth.uid());
  v_role public.app_role;
  v_registration public.participant_registrations%rowtype;
  v_participant_id uuid;
  v_competition_id uuid;
  v_competition public.competitions%rowtype;
  v_application public.applications%rowtype;
begin
  perform public.require_active_account();
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  select role into v_role from public.profiles where id=v_user_id;
  if v_role is distinct from 'participant'::public.app_role then
    raise exception 'Participant account required' using errcode = '42501';
  end if;

  -- Same participant-first lock order as registration. Cancellation does not require consent.
  select * into v_registration from public.participant_registrations
  where user_id=v_user_id for update;
  select id into v_participant_id from public.participants
  where user_id=v_user_id for update;
  if v_participant_id is null then
    raise exception 'Application not found' using errcode = '42501';
  end if;

  select competition_id into v_competition_id from public.applications
  where id=p_application_id and participant_id=v_participant_id;
  if v_competition_id is null then
    raise exception 'Application not found' using errcode = '42501';
  end if;

  select * into v_competition from public.competitions
  where id=v_competition_id for update;
  if not found then
    raise exception 'Competition registration period is closed' using errcode = '23514';
  end if;

  select * into v_application from public.applications
  where id=p_application_id and participant_id=v_participant_id for update;
  if not found then
    raise exception 'Application not found' using errcode = '42501';
  end if;
  if v_application.status = 'cancelled'::public.application_status then
    return to_jsonb(v_application);
  end if;
  if v_competition.status <> 'published'::public.competition_status
    or v_competition.registration_start is null
    or v_competition.registration_end is null
    or v_competition.registration_start > v_competition.registration_end
    or v_competition.registration_start > now()
    or v_competition.registration_end < now() then
    raise exception 'Competition registration period is closed' using errcode = '23514';
  end if;
  if v_application.status <> 'registered'::public.application_status then
    raise exception 'Only registered applications can be cancelled' using errcode = '23514';
  end if;

  update public.applications set status='cancelled'::public.application_status,
    cancelled_at=now(), updated_at=now()
  where id=v_application.id returning * into v_application;
  insert into public.audit_logs(actor_id,action,entity_table,entity_id)
  values(v_user_id,'application_cancelled','applications',v_application.id);
  return to_jsonb(v_application);
end;
$$;

create or replace function public.validate_guardian_decision_token(p_token_hash text)
returns boolean
language sql
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.guardian_verification_tokens t
    join public.participant_registrations r
      on r.user_id = t.user_id and r.guardian_email = t.guardian_email
    join public.profiles p on p.id = t.user_id and p.account_status = 'active'
    where t.token_hash = p_token_hash
      and t.purpose = 'verification'
      and t.used_at is null
      and t.expires_at > now()
      and length(btrim(coalesce(r.guardian_full_name, ''))) >= 3
      and length(btrim(coalesce(r.guardian_phone, ''))) >= 6
      and lower(btrim(coalesce(r.guardian_email, ''))) ~
        '^[a-z0-9._%+-]+@[a-z0-9.-]+[.][a-z]{2,}$'
  );
$$;

create or replace function public.confirm_guardian_decision(
  p_token_hash text,
  p_agree boolean,
  p_terms_version text,
  p_privacy_version text,
  p_guardian_consent_version text
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token public.guardian_verification_tokens%rowtype;
  v_user_id uuid;
  v_terms_version text;
  v_privacy_version text;
  v_guardian_consent_version text;
begin
  if p_agree is null then return 'invalid'; end if;

  -- Use the same profile/registration/token lock order as participant edits.
  select user_id into v_user_id from public.guardian_verification_tokens
  where token_hash = p_token_hash and purpose = 'verification'
    and used_at is null and expires_at > now();
  if not found then return 'invalid'; end if;
  perform 1 from public.profiles
  where id = v_user_id and account_status = 'active' for share;
  if not found then return 'invalid'; end if;
  perform 1 from public.participant_registrations where user_id = v_user_id for update;
  if not found then return 'invalid'; end if;

  select * into v_token
  from public.guardian_verification_tokens
  where token_hash = p_token_hash and user_id = v_user_id and purpose = 'verification'
    and used_at is null and expires_at > now()
  for update;
  if not found then return 'invalid'; end if;

  select version into v_terms_version from public.legal_documents
  where document_type = 'terms' and is_current
  order by created_at desc limit 1;
  select version into v_privacy_version from public.legal_documents
  where document_type = 'privacy' and is_current
  order by created_at desc limit 1;
  select version into v_guardian_consent_version from public.legal_documents
  where document_type = 'guardian_consent' and is_current
  order by created_at desc limit 1;

  if p_agree and (
    v_terms_version is null or v_privacy_version is null or v_guardian_consent_version is null
    or p_terms_version is distinct from v_terms_version
    or p_privacy_version is distinct from v_privacy_version
    or p_guardian_consent_version is distinct from v_guardian_consent_version
  ) then
    return 'stale';
  end if;

  update public.participant_registrations
  set guardian_verified_at = now(),
      guardian_verified_email = v_token.guardian_email,
      parental_consent_at = case when p_agree then now() else null end,
      parental_consent_rejected_at = case when p_agree then null else now() end,
      parental_consent_terms_version = case when p_agree then v_terms_version else null end,
      parental_consent_privacy_version = case when p_agree then v_privacy_version else null end,
      parental_consent_version = case when p_agree then v_guardian_consent_version else null end,
      guardian_consent_pending_at = case
        when p_agree then null else coalesce(guardian_consent_pending_at, now()) end,
      updated_at = now()
  where user_id = v_token.user_id
    and guardian_email = v_token.guardian_email
    and length(btrim(coalesce(guardian_full_name, ''))) >= 3
    and length(btrim(coalesce(guardian_phone, ''))) >= 6
    and lower(btrim(coalesce(guardian_email, ''))) ~
      '^[a-z0-9._%+-]+@[a-z0-9.-]+[.][a-z]{2,}$';
  if not found then return 'invalid'; end if;

  update public.guardian_verification_tokens set used_at = now()
  where id = v_token.id and used_at is null;
  if not found then return 'invalid'; end if;

  insert into public.audit_logs (actor_id, action, entity_table, entity_id, created_at)
  values (null, case when p_agree then 'guardian_consent_accepted'
    else 'guardian_consent_rejected' end, 'participant_registrations', v_token.user_id, now());
  return 'success';
end;
$$;

