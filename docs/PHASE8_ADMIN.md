# Phase 8 — administrator backend

Phase 8 adds narrow administrator RPCs for participant search/details, aggregate dashboard counts, competition management, controlled application cancellation and account deactivation/reactivation. Client writes to applications and administrator-managed tables are not enabled by broad authenticated grants.

## Manual migration order

1. Run `202611290001_reconcile_application_direct_writes.sql`.
2. Run `202611290002_admin_management_rpcs.sql`.
3. Run `202611290003_enforce_deactivated_account_mutations.sql`.
4. Run `202611290004_phase8_search_lifecycle_fixes.sql`.
5. Verify the Phase 8 pgTAP regression suite in CI before hosted deployment.

Review SQL and inspect the hosted catalog before applying. These migrations are not automatically applied to hosted Supabase.

## Application write security

The legacy participant INSERT policy is dropped and authenticated INSERT/UPDATE/DELETE on applications is revoked. Participant registration and cancellation remain RPC-mediated and must preserve eligibility, guardian consent, competition publication/free status, and `registration_start`/`registration_end` checks.

## Administrator operations

- `admin_search_participants(text,int,int)`: paginated search, minimum result fields.
- `admin_get_participant_details(uuid)`: scoped profile, participant and registration data.
- `admin_dashboard_summary()`: aggregate totals.
- `admin_manage_competition(...)`: create/update/publish/archive.
- `admin_cancel_application(uuid,text)`: registered-only cancellation with reason.
- `admin_set_account_status(uuid,text,text)`: deactivation/reactivation. Self-action and administrator targets are rejected; Supabase auth ban is set for deactivation and cleared for reactivation.

Every operation validates active administrator status. Mutating operations write a minimal audit entry; cancellation and account-status reasons are stored in the administrator-only audit table. Generic row-change events remain separate from explicit business events. RPCs are SECURITY DEFINER with empty search_path and restricted EXECUTE grants. Do not expose auth.users directly to the client.

## Deferred

Permanent deletion and retention, selection-mode review, payments, notifications and settings.

## Documentation reconciliation

The old Phase 7 document's reference to migration 013 restoring authenticated participant table write grants is obsolete and incorrect. Phase 7 migrations stop at 012; the missing migration must not be recreated. Hosted reconciliation removes direct application write access.

## Verification

Use the pgTAP regression file in CI. Manual hosted application is owner-controlled after review of each SQL file. No migration or deployment is applied automatically to the hosted project.

## Release sequence

Keep the existing draft PR until both CI jobs pass on its final commit. Back up the hosted database before applying the four Phase 8 migrations in order in SQL Editor. Do not replay older migrations or repair migration history automatically. After SQL, deploy the updated guardian-verification Edge Function from the same commit, preserving its Brevo secrets and public verification configuration. Then merge only with owner approval and verify Netlify deployment. Use synthetic accounts to test administrator access, participant denial, competition creation/publication, cancellation, audit reasons, deactivation, stale sessions and reactivation. Never test with real minors' information. Cross-device verification UX is a separate follow-up.
