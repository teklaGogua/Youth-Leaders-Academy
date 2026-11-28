-- Keep historical registration completion immutable while guardian consent is renewed
-- independently from initial registration.
alter table public.participant_registrations
  add column if not exists guardian_consent_pending_at timestamptz;

create or replace function public.preserve_participant_legal_acceptance()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_guardian_changed boolean;
  v_earlier_stage_reset boolean;
  v_terms_version text;
  v_privacy_version text;
begin
  v_guardian_changed :=
    old.guardian_full_name is distinct from new.guardian_full_name
    or old.guardian_phone is distinct from new.guardian_phone
    or old.guardian_email is distinct from new.guardian_email;
  v_earlier_stage_reset :=
    old.step_1_completed_at is distinct from new.step_1_completed_at
    or old.step_2_completed_at is distinct from new.step_2_completed_at;

  select version into v_terms_version
  from public.legal_documents
  where document_type = 'terms' and is_current and approved_at is not null
  order by created_at desc limit 1;

  select version into v_privacy_version
  from public.legal_documents
  where document_type = 'privacy' and is_current and approved_at is not null
  order by created_at desc limit 1;

  if v_guardian_changed and not v_earlier_stage_reset then
    if old.terms_accepted_at is not null and old.terms_version = v_terms_version then
      new.terms_version := old.terms_version;
      new.terms_accepted_at := old.terms_accepted_at;
    end if;
    if old.privacy_accepted_at is not null and old.privacy_version = v_privacy_version then
      new.privacy_version := old.privacy_version;
      new.privacy_accepted_at := old.privacy_accepted_at;
    end if;
    new.guardian_consent_pending_at := coalesce(new.guardian_consent_pending_at, now());
  elsif not v_guardian_changed then
    if new.terms_version is not distinct from old.terms_version then
      new.terms_accepted_at := old.terms_accepted_at;
    end if;
    if new.privacy_version is not distinct from old.privacy_version then
      new.privacy_accepted_at := old.privacy_accepted_at;
    end if;
  end if;

  return new;
end;
$$;

-- Profile edits are intentionally independent of initial registration stages.
-- Guardian-only changes invalidate the current guardian decision, but never erase
-- completed_at, historical stage timestamps, or still-current participant acceptances.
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
  v_terms_version text;
  v_privacy_version text;
  v_guardian_consent_version text;
begin
  if p_agree is null then return 'invalid'; end if;

  select * into v_token
  from public.guardian_verification_tokens
  where token_hash = p_token_hash and purpose = 'verification'
    and used_at is null and expires_at > now()
  for update;
  if not found then return 'invalid'; end if;

  select version into v_terms_version from public.legal_documents
  where document_type = 'terms' and is_current and approved_at is not null
  order by created_at desc limit 1;
  select version into v_privacy_version from public.legal_documents
  where document_type = 'privacy' and is_current and approved_at is not null
  order by created_at desc limit 1;
  select version into v_guardian_consent_version from public.legal_documents
  where document_type = 'guardian_consent' and is_current and approved_at is not null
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
      guardian_consent_pending_at = null,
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

-- A valid consent is required only for actions that require guardian consent.
-- Viewing the profile/dashboard and historical registration completion remain available.
create or replace function public.has_current_guardian_consent(p_user_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.participant_registrations r
    join public.legal_documents terms
      on terms.document_type = 'terms' and terms.is_current
        and terms.approved_at is not null and terms.version = r.parental_consent_terms_version
    join public.legal_documents privacy
      on privacy.document_type = 'privacy' and privacy.is_current
        and privacy.approved_at is not null and privacy.version = r.parental_consent_privacy_version
    join public.legal_documents guardian
      on guardian.document_type = 'guardian_consent' and guardian.is_current
        and guardian.approved_at is not null and guardian.version = r.parental_consent_version
    where r.user_id = p_user_id
      and (p_user_id = (select auth.uid()) or public.is_administrator())
      and r.guardian_verified_at is not null
      and r.guardian_verified_email = r.guardian_email
      and r.parental_consent_at is not null
      and r.parental_consent_rejected_at is null
  );
$$;

revoke all on function public.update_participant_profile(text, jsonb) from public, anon;
grant execute on function public.update_participant_profile(text, jsonb) to authenticated;
revoke all on function public.has_current_guardian_consent(uuid) from public, anon;
grant execute on function public.has_current_guardian_consent(uuid) to authenticated, service_role;

-- Participants may create a competition application only while guardian consent is current.
drop policy if exists applications_participant_insert_with_guardian_consent on public.applications;
create policy applications_participant_insert_with_guardian_consent
on public.applications for insert to authenticated
with check (
  exists (
    select 1 from public.participants p
    where p.id = applications.participant_id and p.user_id = (select auth.uid())
  )
  and public.has_current_guardian_consent((select auth.uid()))
);

-- Legal document publication also invalidates stale consent for participants whose
-- initial registration was already completed, without rewriting that history.
create or replace function public.invalidate_incomplete_legal_acceptance()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_terms_version text;
  v_privacy_version text;
  v_guardian_consent_version text;
begin
  select version into v_terms_version
  from public.legal_documents
  where document_type = 'terms' and is_current and approved_at is not null
  order by created_at desc limit 1;
  select version into v_privacy_version
  from public.legal_documents
  where document_type = 'privacy' and is_current and approved_at is not null
  order by created_at desc limit 1;
  select version into v_guardian_consent_version
  from public.legal_documents
  where document_type = 'guardian_consent' and is_current and approved_at is not null
  order by created_at desc limit 1;

  update public.participant_registrations r
  set terms_version = case
        when r.terms_accepted_at is not null and r.terms_version = v_terms_version
          then r.terms_version else null end,
      terms_accepted_at = case
        when r.terms_accepted_at is not null and r.terms_version = v_terms_version
          then r.terms_accepted_at else null end,
      privacy_version = case
        when r.privacy_accepted_at is not null and r.privacy_version = v_privacy_version
          then r.privacy_version else null end,
      privacy_accepted_at = case
        when r.privacy_accepted_at is not null and r.privacy_version = v_privacy_version
          then r.privacy_accepted_at else null end,
      parental_consent_at = case
        when r.parental_consent_at is not null
          and r.parental_consent_terms_version = v_terms_version
          and r.parental_consent_privacy_version = v_privacy_version
          and r.parental_consent_version = v_guardian_consent_version
          then r.parental_consent_at else null end,
      parental_consent_terms_version = case
        when r.parental_consent_at is not null
          and r.parental_consent_terms_version = v_terms_version
          and r.parental_consent_privacy_version = v_privacy_version
          and r.parental_consent_version = v_guardian_consent_version
          then r.parental_consent_terms_version else null end,
      parental_consent_privacy_version = case
        when r.parental_consent_at is not null
          and r.parental_consent_terms_version = v_terms_version
          and r.parental_consent_privacy_version = v_privacy_version
          and r.parental_consent_version = v_guardian_consent_version
          then r.parental_consent_privacy_version else null end,
      parental_consent_version = case
        when r.parental_consent_at is not null
          and r.parental_consent_terms_version = v_terms_version
          and r.parental_consent_privacy_version = v_privacy_version
          and r.parental_consent_version = v_guardian_consent_version
          then r.parental_consent_version else null end,
      guardian_consent_pending_at = case
        when r.parental_consent_at is not null
          and r.parental_consent_terms_version = v_terms_version
          and r.parental_consent_privacy_version = v_privacy_version
          and r.parental_consent_version = v_guardian_consent_version
          then null else coalesce(r.guardian_consent_pending_at, now()) end,
      updated_at = now()
  where r.guardian_verified_at is not null
     or r.parental_consent_at is not null
     or r.completed_at is not null;

  return null;
end;
$$;

revoke all on function public.invalidate_incomplete_legal_acceptance()
  from public, anon, authenticated;

-- Mark pre-existing completed registrations whose guardian decision is no longer
-- valid, without changing their historical completed_at value.
update public.participant_registrations r
set guardian_consent_pending_at = coalesce(r.guardian_consent_pending_at, now())
where r.completed_at is not null
  and (
    r.guardian_verified_at is null
    or r.guardian_verified_email is distinct from r.guardian_email
    or r.parental_consent_at is null
    or r.parental_consent_rejected_at is not null
    or not exists (
      select 1 from public.legal_documents d
      where d.document_type = 'terms' and d.is_current and d.approved_at is not null
        and d.version = r.parental_consent_terms_version
    )
    or not exists (
      select 1 from public.legal_documents d
      where d.document_type = 'privacy' and d.is_current and d.approved_at is not null
        and d.version = r.parental_consent_privacy_version
    )
    or not exists (
      select 1 from public.legal_documents d
      where d.document_type = 'guardian_consent' and d.is_current and d.approved_at is not null
        and d.version = r.parental_consent_version
    )
  );
