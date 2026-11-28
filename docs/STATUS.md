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
- Added cancellation/re-registration timestamps and explicit audit events.
- Added an RLS policy allowing a participant to read competition metadata for their own applications, including closed/archived competitions, without exposing unrelated unpublished competitions.
- Homepage competition data is fetched from Supabase. The CTA reflects sign-in, participant completion, guardian consent, eligibility and existing application state.
- Homepage and profile share application state through a provider. The profile displays multiple active applications; cancelled applications remain stored but are hidden from the active list.
- Added a reusable keyboard-accessible cancellation dialog with Escape handling, focus management, loading and error states.
- Added focused Vitest and pgTAP regression coverage.
- Added SQL Editor handover and a separate manual test-competition insert query.

## Verification status

- No Phase 7 CI run has been completed yet; the branch implementation is still in progress.
- Hosted migrations 009–011 have not been applied. Do not reapply Phase 6 migrations 001–008 or repair hosted migration history.
- The test competition has not been created in the hosted database.
- No Edge Function change or deployment is required.
- Local Supabase CLI/Docker are not required on the owner's laptop; GitHub Actions is the intended migration/pgTAP verification environment.
- The owner will run Prettier locally. Formatting checks may remain pending until those changes are pushed.
- A true parallel multi-session database stress test and live hosted RLS/manual acceptance remain outstanding.

## Older PR #3

PR #3 is an older, open draft implementation of the Phase 6 registration/dashboard workflow. Its schema and frontend paths are superseded by the Phase 6 implementation merged through PR #5. It does contain a distinct real-auth integration test/workflow not present in the current CI workflow; review or selectively port that test before closing PR #3. Do not merge PR #3 as-is.

## Next steps

1. Complete typecheck, lint, Vitest, build, Playwright and PostgreSQL/RLS CI after local formatting is applied.
2. Review and correct any CI findings.
3. Apply only Phase 7 migrations 009–011 manually in Supabase SQL Editor.
4. Create the temporary free published competition and run the manual acceptance checklist.
5. Open one PR targeting main; do not merge without explicit approval.
