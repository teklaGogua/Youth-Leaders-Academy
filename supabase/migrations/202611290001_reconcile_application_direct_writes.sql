-- Phase 8 security correction: eliminate direct application table writes.
-- Existing participant registration and cancellation continue through validated RPCs.
drop policy if exists applications_participant_insert_with_guardian_consent on public.applications;
drop policy if exists applications_admin_manage on public.applications;
revoke insert, update, delete on public.applications from anon, authenticated;
grant select on public.applications to authenticated;
comment on table public.applications is 'Client writes are RPC-only. Participant registration/cancellation and administrator cancellation are validated transactions.';
