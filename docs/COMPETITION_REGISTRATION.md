# Phase 7 — competition registration and application management

## Workflow and eligibility

Participants can register immediately, without administrator approval, for a free competition only when the account is authenticated and has the server-recorded completed participant registration, current guardian verification/consent and current terms/privacy/guardian-consent versions. The competition must be published and its registration window open. Both registration_start and registration_end must be set, and the current time must fall within those bounds; missing dates fail closed. Draft, archived, paid, future and closed competitions are rejected by the database RPC.

A participant has one row per competition, protected by the existing unique (participant_id, competition_id) constraint. The supported participant transitions are:

- No application → registered.
- registered → cancelled.
- cancelled → registered, after eligibility is rechecked.

Repeated registration/cancellation requests are idempotent. Pending, approved and rejected statuses remain available for later administrator workflows and cannot be changed by participants. Cancellation is allowed only while the competition registration window is open and does not require current guardian consent. Registration does require current guardian consent.

## Database migrations

The hosted project already contains Phase 6 migrations through 202611280008, some applied manually. Do not rerun those migrations, modify their SQL, or repair hosted migration history.

Apply Phase 7 migrations 009–012 in this exact order (Phase 8 migrations are documented separately): Execute each file as a separate SQL Editor run and wait for it to complete before running the next one. The enum value must be committed by migration 009 before migration 010 references it. Migration 012 reconciles participant administrator write policies. The repository migration history ends at 012. The previously referenced migration 013 restoring broad table write grants is obsolete and does not exist. Do not recreate it. Phase 8 further revokes direct application writes and retains RPC-only application mutations.

1. [202611280009_add_cancelled_application_status.sql](https://github.com/teklaGogua/Youth-Leaders-Academy/blob/feat/competition-registration/supabase/migrations/202611280009_add_cancelled_application_status.sql)
2. [202611280010_competition_registration_rpcs.sql](https://github.com/teklaGogua/Youth-Leaders-Academy/blob/feat/competition-registration/supabase/migrations/202611280010_competition_registration_rpcs.sql)
3. [202611280011_competition_read_own_applications.sql](https://github.com/teklaGogua/Youth-Leaders-Academy/blob/feat/competition-registration/supabase/migrations/202611280011_competition_read_own_applications.sql)
4. [202611280012_reconcile_participant_admin_write_policies.sql](https://github.com/teklaGogua/Youth-Leaders-Academy/blob/feat/competition-registration/supabase/migrations/202611280012_reconcile_participant_admin_write_policies.sql)

Before running, verify that cancelled is not already in the application_status enum and that the Phase 7 columns/functions are not already present. If any part of a migration was manually applied previously, stop and inspect the schema rather than rerunning it.

```sql
select e.enumlabel
from pg_type t
join pg_enum e on e.enumtypid = t.oid
join pg_namespace n on n.oid = t.typnamespace
where n.nspname = 'public' and t.typname = 'application_status'
order by e.enumsortorder;

select table_name, column_name
from information_schema.columns
where table_schema = 'public'
  and table_name = 'applications'
  and column_name in ('cancelled_at', 'last_registered_at')
order by column_name;

select to_regprocedure('public.register_for_competition(uuid)') as register_rpc,
       to_regprocedure('public.cancel_competition_registration(uuid)') as cancel_rpc;
```

After applying all five, verify:

```sql
select
  exists (
    select 1 from pg_enum e
    join pg_type t on t.oid = e.enumtypid
    join pg_namespace n on n.oid = t.typnamespace
    where n.nspname = 'public' and t.typname = 'application_status'
      and e.enumlabel = 'cancelled'
  ) as cancelled_status_exists,
  to_regprocedure('public.register_for_competition(uuid)') is not null as register_rpc_exists,
  to_regprocedure('public.cancel_competition_registration(uuid)') is not null as cancel_rpc_exists;
```

No approved_at requirement is introduced. Placeholder legal documents are not modified or approved.

## Safe hosted test competition

This is a separate, manual SQL Editor query. It is not part of a production migration and does not run automatically. Use a unique slug; if it already exists, inspect the existing row rather than overwriting it.

```sql
insert into public.competitions (
  slug, title, description, registration_start, registration_end, event_date, fee, status
)
values (
  'phase7-manual-test-2026-11-28',
  'სატესტო უფასო კონკურსი',
  'დროებითი კონკურსი Phase 7 რეგისტრაციისა და გაუქმების ხელით შესამოწმებლად.',
  now() - interval '1 hour',
  now() + interval '30 days',
  (current_date + 45)::date,
  0,
  'published'
)
returning id, slug, title, registration_start, registration_end, event_date, fee, status;
```

Delete this test competition only after all associated test applications have been removed or retained intentionally for audit. Do not insert demonstration competitions through a production migration.

## Frontend startup

No Supabase CLI, Docker or local database is required on the owner's laptop.

1. Run npm ci.
2. Copy .env.example to .env.
3. Set VITE_SUPABASE_URL and the public VITE_SUPABASE_ANON_KEY.
4. Run npm run dev.

The frontend retrieves published competitions and the participant's own applications from Supabase. It does not contain a hardcoded competition record. The homepage and profile share one application-state provider; successful RPC mutations refresh that shared state.

No Edge Function changes are part of Phase 7. Do not redeploy guardian-verification.

## Manual acceptance checklist

- [ ] Signed-out homepage button says რეგისტრაცია and opens authentication.
- [ ] Incomplete participant is sent to the correct continuation stage at /registration.
- [ ] Participant with pending/outdated guardian consent is sent to /profile.
- [ ] Eligible participant registers for the published free competition immediately.
- [ ] Homepage reflects რეგისტრაციის გაუქმება after successful registration.
- [ ] Profile displays the competition name, date, რეგისტრირებული status and free indicator.
- [ ] Opening cancellation does not change the application.
- [ ] Escape and უკან დაბრუნება close the dialog without cancelling.
- [ ] Confirming cancellation shows loading, then success; the active profile entry disappears.
- [ ] Re-registering before the deadline reuses the existing application row.
- [ ] A participant cannot read or cancel another participant's application.
- [ ] Incomplete registration, pending/outdated guardian consent, draft/archived/closed/paid competitions are rejected by the database.
- [ ] Cancellation remains possible when guardian consent is pending, provided the registration period is open.
- [ ] Cancellation is unavailable after the registration deadline.
- [ ] Existing Phase 6 signup, four-stage registration, guardian confirmation, profile editing, login and password recovery still work.

## Test coverage and limitations

The Phase 7 pgTAP suite covers eligibility gates, duplicate/idempotent requests, registration/cancellation/re-registration, ownership isolation, direct-write denial, administrator policy preservation, lifecycle audit events and closed/draft/archived/paid competition rejection. It verifies audit history using the privileged test role while separately asserting that participants cannot read those audit records. Vitest covers homepage state derivation and cancellation-dialog interaction states. CI is the intended database migration/test environment.

A true parallel multi-session stress test and live hosted manual acceptance still need to be completed. Do not treat unit tests or a clean migration run as proof of remote production configuration.

## Public competition catalog

The homepage lists every published competition in the current competitions section; its hero registration link opens the catalog so visitors can choose a competition. The public `/competition` route lists every published competition, and `/competition/:competitionId` displays the selected competition with its own registration and cancellation controls. Draft, archived and unknown records cannot be opened through the public detail route, including when an administrator is signed in. Existing `/apply` links lead to the competition catalog registration anchor. No database migration is required.
