-- Preserve participant legal acceptance across guardian-only re-verification.
-- A participant acceptance remains valid only for the exact current document version.
create or replace function public.preserve_participant_legal_acceptance()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_guardian_changed boolean;
  v_terms_version text;
  v_privacy_version text;
begin
  v_guardian_changed :=
    old.guardian_full_name is distinct from new.guardian_full_name
    or old.guardian_phone is distinct from new.guardian_phone
    or old.guardian_email is distinct from new.guardian_email;

  select version into v_terms_version
  from public.legal_documents
  where document_type = 'terms' and is_current
  order by created_at desc limit 1;

  select version into v_privacy_version
  from public.legal_documents
  where document_type = 'privacy' and is_current
  order by created_at desc limit 1;

  if v_guardian_changed then
    if old.terms_accepted_at is not null and old.terms_version = v_terms_version then
      new.terms_version := old.terms_version;
      new.terms_accepted_at := old.terms_accepted_at;
    end if;
    if old.privacy_accepted_at is not null and old.privacy_version = v_privacy_version then
      new.privacy_version := old.privacy_version;
      new.privacy_accepted_at := old.privacy_accepted_at;
    end if;
    new.step_4_completed_at := null;
    new.completed_at := null;
  elsif new.terms_version is not distinct from old.terms_version then
    new.terms_accepted_at := old.terms_accepted_at;
  end if;

  if not v_guardian_changed and new.privacy_version is not distinct from old.privacy_version then
    new.privacy_accepted_at := old.privacy_accepted_at;
  end if;

  return new;
end;
$$;

drop trigger if exists participant_registrations_preserve_legal_acceptance
  on public.participant_registrations;
create trigger participant_registrations_preserve_legal_acceptance
  before update on public.participant_registrations
  for each row execute function public.preserve_participant_legal_acceptance();

-- Invalidate only the acceptances whose document versions actually changed.
-- Existing audit rows are intentionally untouched.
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
  where document_type = 'terms' and is_current
  order by created_at desc limit 1;

  select version into v_privacy_version
  from public.legal_documents
  where document_type = 'privacy' and is_current
  order by created_at desc limit 1;

  select version into v_guardian_consent_version
  from public.legal_documents
  where document_type = 'guardian_consent' and is_current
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
      step_4_completed_at = case
        when r.terms_accepted_at is not null and r.terms_version = v_terms_version
          and r.privacy_accepted_at is not null and r.privacy_version = v_privacy_version
          and r.parental_consent_at is not null
          and r.parental_consent_terms_version = v_terms_version
          and r.parental_consent_privacy_version = v_privacy_version
          and r.parental_consent_version = v_guardian_consent_version
          then r.step_4_completed_at else null end,
      updated_at = now()
  where r.completed_at is null;

  return null;
end;
$$;

-- Once the guardian renews consent, step four is complete only when the
-- participant's two independent acceptances are still current as well.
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
  where document_type = 'terms' and is_current order by created_at desc limit 1;
  select version into v_privacy_version from public.legal_documents
  where document_type = 'privacy' and is_current order by created_at desc limit 1;
  select version into v_guardian_consent_version from public.legal_documents
  where document_type = 'guardian_consent' and is_current order by created_at desc limit 1;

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
      step_4_completed_at = case
        when p_agree
          and terms_accepted_at is not null and terms_version = v_terms_version
          and privacy_accepted_at is not null and privacy_version = v_privacy_version
          then now() else null end,
      completed_at = null,
      updated_at = now()
  where user_id = v_token.user_id and guardian_email = v_token.guardian_email
    and step_3_completed_at is not null;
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

revoke all on function public.preserve_participant_legal_acceptance()
  from public, anon, authenticated;
revoke all on function public.invalidate_incomplete_legal_acceptance()
  from public, anon, authenticated;
revoke all on function public.confirm_guardian_decision(text, boolean, text, text, text)
  from public, anon, authenticated;
grant execute on function public.confirm_guardian_decision(text, boolean, text, text, text)
  to service_role;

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
      where document_type = 'terms' and is_current and approved_at is not null
        and version = v_registration.terms_version)
    or not exists (select 1 from public.legal_documents
      where document_type = 'privacy' and is_current and approved_at is not null
        and version = v_registration.privacy_version)
    or not exists (select 1 from public.legal_documents
      where document_type = 'guardian_consent' and is_current and approved_at is not null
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

revoke all on function public.complete_participant_registration() from public, anon;
grant execute on function public.complete_participant_registration() to authenticated;
