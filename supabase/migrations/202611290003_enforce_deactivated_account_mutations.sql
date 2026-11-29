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
using (id = (select auth.uid()) and account_status = 'active')
with check (id = (select auth.uid()) and account_status = 'active');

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
