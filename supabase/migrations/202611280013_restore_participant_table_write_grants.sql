-- Restore table-level INSERT/UPDATE privileges so administrator CRUD works under RLS.
-- Participant direct writes remain denied by the administrator-only policies.
-- Profile edits for participants continue through the validated save_participant_profile RPC.

grant insert, update on table public.participants to authenticated;
