-- Correct guardian-only re-verification without rewriting deployed migration history.
-- Preserve participant acceptance only for guardian-only edits, not when earlier stages reset.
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
    new.step_4_completed_at := null;
    new.completed_at := null;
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

-- This trigger was defined as a function in the previous migration but was never attached.
-- Attach it so publishing a legal version invalidates only stale acceptance records.
drop trigger if exists invalidate_incomplete_legal_acceptance
  on public.legal_documents;
create trigger invalidate_incomplete_legal_acceptance
after update of version, is_current, approved_at on public.legal_documents
for each row execute function public.invalidate_incomplete_legal_acceptance();

-- Guardian links are bound to the saved guardian declaration, not a UI step timestamp.
-- A profile-only guardian edit must still be able to verify and consent.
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
      step_4_completed_at = case
        when p_agree
          and terms_accepted_at is not null and terms_version = v_terms_version
          and privacy_accepted_at is not null and privacy_version = v_privacy_version
          then now() else null end,
      completed_at = null,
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

revoke all on function public.preserve_participant_legal_acceptance()
  from public, anon, authenticated;
revoke all on function public.validate_guardian_decision_token(text)
  from public, anon, authenticated;
revoke all on function public.confirm_guardian_decision(text, boolean, text, text, text)
  from public, anon, authenticated;
grant execute on function public.validate_guardian_decision_token(text) to service_role;
grant execute on function public.confirm_guardian_decision(text, boolean, text, text, text)
  to service_role;
