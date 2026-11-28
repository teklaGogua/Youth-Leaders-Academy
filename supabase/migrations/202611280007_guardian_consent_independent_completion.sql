-- Keep historical completion independent from the current guardian-consent gate.
-- The marker represents outstanding guardian re-verification; it does not reopen registration.
alter table public.participant_registrations
  drop constraint if exists participant_registrations_completed_consent;

alter table public.participant_registrations
  add constraint participant_registrations_completed_consent check (
    completed_at is null
    or guardian_consent_pending_at is not null
    or (
      guardian_verified_at is not null
      and guardian_verified_email is not null
      and guardian_verified_email = guardian_email
      and parental_consent_at is not null
      and parental_consent_rejected_at is null
    )
  );

-- A published legal version invalidates only the affected participant acceptance and
-- current guardian consent. It never erases the original completion timestamp or stage history.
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
          and r.parental_consent_rejected_at is null
          and r.parental_consent_terms_version = v_terms_version
          and r.parental_consent_privacy_version = v_privacy_version
          and r.parental_consent_version = v_guardian_consent_version
          then r.parental_consent_at else null end,
      parental_consent_terms_version = case
        when r.parental_consent_at is not null
          and r.parental_consent_rejected_at is null
          and r.parental_consent_terms_version = v_terms_version
          and r.parental_consent_privacy_version = v_privacy_version
          and r.parental_consent_version = v_guardian_consent_version
          then r.parental_consent_terms_version else null end,
      parental_consent_privacy_version = case
        when r.parental_consent_at is not null
          and r.parental_consent_rejected_at is null
          and r.parental_consent_terms_version = v_terms_version
          and r.parental_consent_privacy_version = v_privacy_version
          and r.parental_consent_version = v_guardian_consent_version
          then r.parental_consent_privacy_version else null end,
      parental_consent_version = case
        when r.parental_consent_at is not null
          and r.parental_consent_rejected_at is null
          and r.parental_consent_terms_version = v_terms_version
          and r.parental_consent_privacy_version = v_privacy_version
          and r.parental_consent_version = v_guardian_consent_version
          then r.parental_consent_version else null end,
      guardian_consent_pending_at = case
        when r.guardian_verified_at is not null
          and r.guardian_verified_email = r.guardian_email
          and r.parental_consent_at is not null
          and r.parental_consent_rejected_at is null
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

-- A guardian rejection is a completed decision, but it leaves consent pending.
-- Keep completed_at and all historical stage timestamps unchanged.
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
as $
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
      guardian_consent_pending_at = case
        when p_agree then null else coalesce(guardian_consent_pending_at, now()) end,
      updated_at = now()
  where user_id = v_token.user_id
    and guardian_email = v_token.guardian_email
    and length(btrim(coalesce(guardian_full_name, ''))) >= 3
    and length(btrim(coalesce(guardian_phone, ''))) >= 6
    and lower(btrim(coalesce(guardian_email, ''))) ~
      '^[a-z0-9._%+-]+@[a-z0-9.-]+[.][a-z]{2,}

-- Existing completed participants with an invalid or missing guardian decision remain
-- historically complete but are marked as needing renewed consent.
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
;
  if not found then return 'invalid'; end if;

  update public.guardian_verification_tokens set used_at = now()
  where id = v_token.id and used_at is null;
  if not found then return 'invalid'; end if;

  insert into public.audit_logs (actor_id, action, entity_table, entity_id, created_at)
  values (null, case when p_agree then 'guardian_consent_accepted'
    else 'guardian_consent_rejected' end, 'participant_registrations', v_token.user_id, now());
  return 'success';
end;
$;

revoke all on function public.confirm_guardian_decision(text, boolean, text, text, text)
  from public, anon, authenticated;
grant execute on function public.confirm_guardian_decision(text, boolean, text, text, text)
  to service_role;

revoke all on function public.invalidate_incomplete_legal_acceptance()
  from public, anon, authenticated;

-- Existing completed participants with an invalid or missing guardian decision remain
-- historically complete but are marked as needing renewed consent.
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
