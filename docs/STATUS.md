# Project status

## Completed and owner-verified baseline

- Phases 1–3: public homepage, competition information, about and FAQ pages; responsive navigation; design tokens; official emblem; Noto Sans Georgian.
- Phases 4–5: Supabase Auth, PostgreSQL schema, RLS, participant/admin roles, recovery and session persistence.
- Phase 6: separate account creation, participant email confirmation, the original four-stage registration workflow, guardian consent, profile editing and profile-only guardian re-verification. PR #5 was merged and the owner reports manual verification.

## Phase 7 — current implementation

Branch: feat/competition-registration

- Added cancelled as an application status in a standalone enum migration.
- Added transactional registration/cancellation RPCs. They derive participant identity from auth.uid(), check completion/current guardian consent/free published competition/open registration period, verify ownership and serialize same-participant requests with row locks.
- Existing participant/competition uniqueness and administrator application-management RLS policy are retained.
- Added migration 012 to reconcile hosted participant INSERT/UPDATE policy names, remove duplicate legacy/self-write policies and recreate exactly one administrator-only policy per operation.
- Added cancellation/re-registration timestamps and explicit audit events.
- Added an RLS policy allowing a participant to read competition metadata for their own applications, including closed/archived competitions, without exposing unrelated unpublished competitions.
- Homepage competition data is fetched from Supabase. The CTA reflects sign-in, participant completion, guardian consent, eligibility and existing application state.
- Homepage and profile share application state through a provider. The profile displays multiple active applications; cancelled applications remain stored but are hidden from the active list.
- Added a reusable keyboard-accessible cancellation dialog with Escape handling, focus management, loading and error states.
- Added focused Vitest and pgTAP regression coverage.
- Added SQL Editor handover and a separate manual test-competition insert query.

## Verification status

- CI run 46180104913 applied all migrations successfully and passed 36/37 Phase 7 pgTAP assertions. The remaining failure queried admin-only audit rows while still running as the participant role. The test now explicitly asserts that the participant cannot read audit records, resets to the privileged test role, and then verifies the two persisted cancellation events. The original data-modifying CTE assertion was also replaced with a direct RLS-filtered UPDATE followed by an independent persisted-state assertion.
- Hosted migrations 009–012 have not been applied. Do not reapply Phase 6 migrations 001–008 or repair hosted migration history.
- The test competition has not been created in the hosted database.
- No Edge Function change or deployment is required.
- Local Supabase CLI/Docker are not required on the owner's laptop; GitHub Actions is the intended migration/pgTAP verification environment.
- The owner will run Prettier locally. Formatting checks may remain pending until those changes are pushed.
- A true parallel multi-session database stress test and live hosted RLS/manual acceptance remain outstanding.

## Phase 8 — administrator management (implementation branch)

Branch: feat/phase-8-admin-management. Focused administrator RPCs, direct application-write revocation, deactivation/reactivation, security tests and documentation are in progress. Hosted SQL is not applied. CI must validate migration order and regressions before the PR is considered review-ready.

## Older PR #3

PR #3 is an older, open draft implementation of the Phase 6 registration/dashboard workflow. Its schema and frontend paths are superseded by the Phase 6 implementation merged through PR #5. It does contain a distinct real-auth integration test/workflow not present in the current CI workflow; review or selectively port that test before closing PR #3. Do not merge PR #3 as-is.

## Next steps

1. Complete typecheck, lint, Vitest, build, Playwright and PostgreSQL/RLS CI after local formatting is applied.
2. Review and correct any CI findings.
3. Apply only Phase 7 migrations 009–012 manually in Supabase SQL Editor.
4. Create the temporary free published competition and run the manual acceptance checklist.
5. Open one PR targeting main; do not merge without explicit approval.
