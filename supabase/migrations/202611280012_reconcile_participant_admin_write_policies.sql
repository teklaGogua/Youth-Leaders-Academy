-- Reconcile participant administrator write policies after the hosted security audit.
-- Older deployments may have used participants_insert_admin / participants_update_admin,
-- while the current Phase 6 baseline uses participants_admin_insert / participants_admin_update.
-- Remove both naming variants and any self-write policies before recreating one canonical
-- administrator-only policy for each write operation. Read/delete policies and table grants
-- are intentionally left unchanged.

drop policy if exists participants_insert_self on public.participants;
drop policy if exists participants_update_self_or_admin on public.participants;

drop policy if exists participants_insert_admin on public.participants;
drop policy if exists participants_update_admin on public.participants;

drop policy if exists participants_admin_insert on public.participants;
drop policy if exists participants_admin_update on public.participants;

create policy participants_admin_insert
on public.participants
for insert
to authenticated
with check ((select public.is_administrator()));

create policy participants_admin_update
on public.participants
for update
to authenticated
using ((select public.is_administrator()))
with check ((select public.is_administrator()));

comment on policy participants_admin_insert on public.participants is
  'Only administrators may insert participant records directly; participant data changes use validated RPCs.';

comment on policy participants_admin_update on public.participants is
  'Only administrators may update participant records directly; participant data changes use validated RPCs.';
