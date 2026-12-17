-- Remove guardian_consent_pending_at trigger assignment, completed_consent parental gate,
-- and parental-consent gating on competition registration.
alter table public.participant_registrations
  drop constraint if exists participant_registrations_completed_consent;

alter table public.participant_registrations
  add constraint participant_registrations_completed_consent check (
    completed_at is null
    or (
      step_1_completed_at is not null
      and step_2_completed_at is not null
      and step_3_completed_at is not null
      and step_4_completed_at is not null
    )
  );

update public.participant_registrations
set guardian_consent_pending_at = null
where guardian_consent_pending_at is not null;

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
    new.guardian_consent_pending_at := null;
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

  -- Check current participant legal acceptance versions only.
  if v_registration.terms_accepted_at is null
    or v_registration.privacy_accepted_at is null
    or v_registration.terms_version is null
    or v_registration.privacy_version is null
    or not exists (select 1 from public.legal_documents d where d.document_type='terms'
      and d.is_current and d.version=v_registration.terms_version)
    or not exists (select 1 from public.legal_documents d where d.document_type='privacy'
      and d.is_current and d.version=v_registration.privacy_version) then
    raise exception 'Current legal acceptance is required' using errcode = '23514';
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
