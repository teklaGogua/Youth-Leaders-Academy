-- Prevent new self-guardian addresses and new consent using a participant's own email.
create or replace function public.enforce_distinct_guardian_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.guardian_email is null then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if new.guardian_email is not distinct from old.guardian_email
      and new.guardian_verified_at is not distinct from old.guardian_verified_at
      and new.parental_consent_at is not distinct from old.parental_consent_at then
      return new;
    end if;
  end if;

  if exists (
    select 1 from auth.users u
    where u.id = new.user_id
      and lower(btrim(u.email)) = lower(btrim(new.guardian_email))
  ) then
    raise exception 'Guardian email must differ from participant email' using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_distinct_guardian_email()
from public, anon, authenticated, service_role;

create trigger distinct_guardian_email_guard
before insert or update on public.participant_registrations
for each row execute function public.enforce_distinct_guardian_email();
