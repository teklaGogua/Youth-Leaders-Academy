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
