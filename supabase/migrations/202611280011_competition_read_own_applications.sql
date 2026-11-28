-- Participants may read competition metadata for applications they own,
-- including competitions that were later closed or archived. No other
-- unpublished competition data is exposed.
create policy competitions_read_own_applications
on public.competitions
for select
to authenticated
using (
  exists (
    select 1
    from public.applications a
    join public.participants p on p.id = a.participant_id
    where a.competition_id = competitions.id
      and p.user_id = (select auth.uid())
  )
);
