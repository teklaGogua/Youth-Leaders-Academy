-- Keep public.profiles.full_name synchronized when participant registration names are updated.
create or replace function public.sync_profile_full_name()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_full_name text;
begin
  if tg_op = 'UPDATE'
    and new.first_name is not distinct from old.first_name
    and new.last_name is not distinct from old.last_name then
    return new;
  end if;

  v_full_name := nullif(
    btrim(coalesce(new.first_name, '') || ' ' || coalesce(new.last_name, '')),
    ''
  );
  if v_full_name is not null then
    update public.profiles
    set full_name = v_full_name,
        updated_at = now()
    where id = new.user_id;
  end if;

  return new;
end;
$$;

revoke all on function public.sync_profile_full_name()
from public, anon, authenticated, service_role;

drop trigger if exists sync_profile_full_name_on_registration on public.participant_registrations;
create trigger sync_profile_full_name_on_registration
after insert or update of first_name, last_name on public.participant_registrations
for each row execute function public.sync_profile_full_name();
