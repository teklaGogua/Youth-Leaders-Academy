# Roadmap

## Completed

- Phases 1–3: public Georgian pages, responsive layouts, branding, shared components and design tokens.
- Phases 4–5: Supabase Auth, PostgreSQL schema, RLS, administrator role provisioning, recovery and session persistence.
- Phase 6: separate account creation and four-stage participant registration; guardian email confirmation/consent; profile editing and independent guardian re-verification. PR #5 is merged and the owner reports manual verification.

## Phase 7 — competition registration and application management

Implementation is on feat/competition-registration and targets one PR to main.

- Free registration and cancellation are enforced through transactional PostgreSQL RPCs.
- The homepage uses live Supabase competition data and routes participants according to trusted registration/consent state.
- The profile displays all non-cancelled applications and uses a shared accessible cancellation dialog.
- Cancelled applications remain in the database and audit history; re-registration reuses the unique participant/competition row.
- Hosted migrations are applied manually by the owner in SQL Editor; no Edge Function change is required.

Before release:

1. Apply only Phase 7 migrations 009–012, in order, to the hosted database. Migration 012 reconciles the previously identified duplicate participant administrator write-policy names. Do not re-run Phase 6 migrations.
2. Create a temporary free published competition using the documented SQL Editor query.
3. Complete the manual acceptance checklist and review CI results.
4. Close older PR #3 only after its unique auth-integration test workflow has been reviewed and either ported or explicitly discarded.

## Phase 8 — administrator backend

A dedicated feature branch is implementing administrator participant search/details, aggregate dashboard statistics, competition lifecycle RPCs, controlled application cancellation, account deactivation/reactivation, audit logging and direct-write security tests. Permanent deletion, selection-based review, payments, notifications and settings remain deferred. Hosted migrations require owner review.

## Later phases

- Administrator competition management and manual application review.
- Payment processing, only if the organization approves a paid competition workflow.
- FAQ administration and chatbot functionality.
- Competition results, certificates and notifications.
