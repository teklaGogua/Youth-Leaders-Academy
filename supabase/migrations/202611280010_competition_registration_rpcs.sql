-- Phase 7 transactional participant application registration and cancellation.
-- The cancelled enum value is committed by the preceding migration.

alter table public.applications
  add column cancelled_at timestamptz,
  add column last_registered_at timestamptz;

update public.applications set last_registered_at = created_at
where last_registered_at is null;

alter table public.applications alter column last_registered_at set default now();

alter table public.applications
  add constraint applications_cancelled_timestamp_check
  check (status <> 'cancelled'::public.application_status or cancelled_at is not null);

create index applications_participant_active_idx
  on public.applications (participant_id, competition_id)
  where status <> 'cancelled'::public.application_status;

create or replace function public.track_application_status_timestamps()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status is distinct from old.status then
    if new.status = 'cancelled'::public.application_status then
      new.cancelled_at := coalesce(new.cancelled_at, now());
    else
      new.cancelled_at := null;
    end if;
    if new.status = 'registered'::public.application_status then
      new.last_registered_at := now();
    end if;
  end if;
  return new;
end;
$$;

create trigger applications_track_status_timestamps
before update of status on public.applications
for each row execute function public.track_application_status_timestamps();

revoke all on function public.track_application_status_timestamps()
from public, anon, authenticated, service_role;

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

revoke all on function public.register_for_competition(uuid) from public, anon, authenticated;
revoke all on function public.cancel_competition_registration(uuid) from public, anon, authenticated;
grant execute on function public.register_for_competition(uuid) to authenticated;
grant execute on function public.cancel_competition_registration(uuid) to authenticated;

comment on column public.applications.cancelled_at is
  'Most recent cancellation timestamp; cleared when the participant re-registers.';
comment on column public.applications.last_registered_at is
  'Most recent registered transition; audit_logs retains the complete transition history.';
comment on function public.register_for_competition(uuid) is
  'Atomically validates participant completion, current guardian consent, free published competition and registration window.';
comment on function public.cancel_competition_registration(uuid) is
  'Atomically cancels only the authenticated participant''s registered application during its open registration period; consent renewal is not required.';
