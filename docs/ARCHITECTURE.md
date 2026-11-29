# Architecture — application platform

## Runtime boundaries

- The browser uses only the Supabase project URL and public anon/publishable key.
- Supabase Auth manages passwords and sessions. The application never stores passwords in its own tables.
- Public signup creates a `profiles` row with the `participant` role. The signup trigger may copy the supplied `full_name` into the profile; participant application details are collected separately and never control authorization.
- React route guards control navigation only. PostgreSQL grants and row-level security (RLS) are the authorization boundary.
- The service-role key and database password must never be added to Vite variables or browser code.

## Data model

- `auth.users` has a one-to-one relationship with `public.profiles`.
- `public.profiles` has a one-to-zero-or-one relationship with `public.participants`.
- A participant can have multiple `public.applications`; each application belongs to one competition.
- `(participant_id, competition_id)` is unique, preventing duplicate applications to the same competition.
- `public.faq_entries` stores published and unpublished FAQ content.
- `public.audit_logs` stores minimal administrative change metadata, never row contents, credentials or tokens.

Participant registration is stored in participant_registrations; every participant must provide a parent/guardian regardless of age. Guardian email verification and explicit parental consent are separate server-recorded events. Current legal documents are versioned placeholders until the organization replaces them; workflows compare exact current versions and intentionally do not require approved_at. Competition statuses are draft, published and archived. Application statuses are registered, pending, approved, rejected and cancelled. The participant flow creates a registered application immediately for a free published competition.

## Authorization matrix

| Resource                  | Anonymous      | Participant                                                  | Administrator                                |
| ------------------------- | -------------- | ------------------------------------------------------------ | -------------------------------------------- |
| Profiles                  | No access      | Read own; update display name                                | Read all; role changes are owner-provisioned |
| Participants              | No access      | Read own completed record                                    | Read/update/delete records                   |
| Participant registrations | No access      | Read own; writes through validated RPCs                      | Read all; trusted provisioning only          |
| Legal documents           | Read current   | Read current                                                 | Read current; trusted SQL publication        |
| Guardian tokens           | No access      | No access                                                    | Service-role only                            |
| Competitions              | Read published | Read published and competitions linked to own applications   | Full management                              |
| Applications              | No access      | Read own; writes only through registration/cancellation RPCs | Full management                              |
| FAQ entries               | Read published | Read published                                               | Full management                              |
| Audit logs                | No access      | No access                                                    | Read only                                    |

Phase 8 revokes authenticated direct INSERT, UPDATE and DELETE privileges on applications and removes the legacy participant INSERT policy. Administrator application cancellation is RPC-mediated. Administrator management functions are narrowly scoped SECURITY DEFINER RPCs with restricted execute grants. Participant application writes remain unavailable through direct table operations. The applications_admin_manage policy is retained for administrators; participants use only register_for_competition(uuid) and cancel_competition_registration(uuid). Both are narrow SECURITY DEFINER transactions deriving the user from auth.uid(). Registration locks the participant registration row, validates completion and current guardian consent versions, locks the competition, checks published/free/open status, and then creates or reactivates the unique participant/competition application. Cancellation locks the same participant row, verifies application ownership and the open registration period, and permits only registered → cancelled; it deliberately does not require current guardian consent. Repeated requests are idempotent. Participants cannot choose arbitrary statuses.

The cancelled enum value is added in a standalone migration before any migration references it, because PostgreSQL does not allow a newly added enum value to be used until the transaction that adds it has committed. Cancellation and re-registration timestamps are stored on the application row; explicit lifecycle events are also appended to audit_logs so repeated cycles remain auditable. The existing unique (participant_id, competition_id) constraint is retained.

The homepage and participant profile share a single React provider for competition/application state. It refreshes after RPC mutations and when the page regains focus. Cancelled rows remain stored but are excluded from the active profile list. A narrow competition-read RLS policy exposes metadata for a competition only when the authenticated participant owns an application for it, allowing historical/closed application names to remain visible without exposing other unpublished competitions.

## Database security

- RLS is enabled on every application table.
- The profile creation trigger assigns the participant role server-side and ignores role-related signup metadata.
- The `is_administrator()` check is a `SECURITY DEFINER` function with an empty `search_path` and fully qualified table references. It is safe to call for anonymous users and returns only a boolean.
- The browser has no `UPDATE` grant on `profiles.role`. A database trigger also rejects role changes from client sessions, including administrator sessions; trusted owner provisioning is performed through the SQL editor.
- Participant registration writes use validated RPCs; direct participant registration-table writes are revoked.
- Guardian verification and consent tokens are cryptographically random, hashed at rest, single-use, expire after 30 minutes, and are accessible only to the service role.
- Audit triggers write table/action/record identifiers only. They never copy personal row data or authentication secrets.
- Audit rows are not writable through the public client.

## Administrator provisioning

Do not expose an administrator signup route. Create the user through normal signup, verify their identity through a trusted channel, then promote the account from the Supabase SQL editor using the procedure in [SUPABASE_SETUP.md](./SUPABASE_SETUP.md).

## Phase 6 verified baseline

The owner reports that the separate account-creation flow, four participant-registration stages, guardian email confirmation/consent, profile editing and guardian re-verification were manually verified after PR #5 was merged. Preserve the current placeholder legal documents and do not add an approved_at prerequisite.

## Verification boundary

The repository contains versioned local migrations, synthetic seed data and pgTAP database-security regression tests. These files are not proof that a remote Supabase project has been configured or migrated. Verify them against a local Supabase stack before connecting production. Live email delivery, remote RLS behavior and administrator access remain unverified until the owner configures and tests a project.
