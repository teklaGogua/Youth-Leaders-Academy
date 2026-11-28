-- Restore the original account-then-four-stage registration experience.
-- Current placeholder documents remain usable for recorded acceptance, but are never marked approved.
-- Replace only the approval predicates in already-deployed public workflow functions.
-- Keep document version checks, consent timestamps, token validation and audit writes intact.

do $$
declare
  v_function record;
  v_definition text;
  v_rewritten text;
  v_updated integer := 0;
begin
  for v_function in
    select p.oid
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prokind = 'f'
      and pg_get_functiondef(p.oid) ~* 'approved_at[[:space:]]+is[[:space:]]+not[[:space:]]+null'
  loop
    v_definition := pg_get_functiondef(v_function.oid);
    v_rewritten := regexp_replace(
      v_definition,
      '[[:space:]]+and[[:space:]]+([a-z_][a-z0-9_]*[.])?approved_at[[:space:]]+is[[:space:]]+not[[:space:]]+null',
      '', 'gi'
    );
    v_rewritten := regexp_replace(
      v_rewritten,
      '([a-z_][a-z0-9_]*[.])?approved_at[[:space:]]+is[[:space:]]+not[[:space:]]+null[[:space:]]+and[[:space:]]+',
      '', 'gi'
    );
    if v_rewritten = v_definition then
      raise exception 'Could not remove the legal approval predicate from function %', v_function.oid;
    end if;
    execute v_rewritten;
    v_updated := v_updated + 1;
  end loop;

  if v_updated = 0 then
    raise exception 'Expected registration functions with approved_at predicates, but none were found';
  end if;
end;
$$;

-- The previous migration marked historical records as pending solely because the
-- placeholder rows had no approved_at timestamp. Re-evaluate against current versions
-- without changing historical completion or participant acceptance timestamps.
update public.participant_registrations r
set guardian_consent_pending_at = case
  when r.guardian_verified_at is not null
    and r.guardian_verified_email = r.guardian_email
    and r.parental_consent_at is not null
    and r.parental_consent_rejected_at is null
    and exists (
      select 1 from public.legal_documents d
      where d.document_type = 'terms' and d.is_current
        and d.version = r.parental_consent_terms_version
    )
    and exists (
      select 1 from public.legal_documents d
      where d.document_type = 'privacy' and d.is_current
        and d.version = r.parental_consent_privacy_version
    )
    and exists (
      select 1 from public.legal_documents d
      where d.document_type = 'guardian_consent' and d.is_current
        and d.version = r.parental_consent_version
    )
  then null
  else coalesce(r.guardian_consent_pending_at, now())
end,
updated_at = now()
where r.completed_at is not null;
