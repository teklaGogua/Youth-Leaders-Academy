begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(61);


insert into auth.users (
  id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values (
  '99999999-9999-4999-8999-999999999999',
  'authenticated', 'authenticated', 'registration-test@example.test',
  extensions.crypt('SyntheticPassword123', extensions.gen_salt('bf')),
  now(), '{"provider":"email","providers":["email"]}'::jsonb,
  '{"full_name":"Registration Test"}'::jsonb, now(), now()
);

insert into auth.users (
  id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values (
  '88888888-8888-4888-8888-888888888888',
  'authenticated', 'authenticated', 'other-registration@example.test',
  extensions.crypt('SyntheticPassword123', extensions.gen_salt('bf')),
  now(), '{"provider":"email","providers":["email"]}'::jsonb,
  '{"full_name":"Other Participant"}'::jsonb, now(), now()
);
insert into public.participant_registrations (user_id)
values ('88888888-8888-4888-8888-888888888888');


select ok(
  (select count(*) >= 3 and bool_and(approved_at is null)
   from public.legal_documents where is_current),
  'current placeholder legal documents remain explicitly unapproved'
);
select is(
  (select count(*)::integer from pg_proc p
   join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.prokind = 'f'
     and lower(pg_get_functiondef(p.oid)) like '%approved_at is not null%'),
  0, 'registration and consent functions do not require legal-document approval'
);
select has_table('public', 'participant_registrations', 'registration table exists');
select has_table('public', 'guardian_verification_tokens', 'guardian token table exists');
select ok(not has_table_privilege('authenticated', 'public.participant_registrations', 'INSERT'),
  'participants cannot insert registration rows directly');
select ok(not has_table_privilege('authenticated', 'public.participant_registrations', 'UPDATE'),
  'participants cannot update registration rows directly');
select ok(not has_table_privilege('authenticated', 'public.participant_registrations', 'DELETE'),
  'participants cannot delete registration rows directly');
select ok(not has_function_privilege('authenticated', 'public.confirm_guardian_decision(text,boolean,text,text,text)', 'EXECUTE'),
  'participants cannot invoke the private guardian decision RPC');
select ok(not has_function_privilege('authenticated', 'public.validate_guardian_decision_token(text)', 'EXECUTE'),
  'participants cannot invoke the private guardian token validation RPC');
select ok(has_function_privilege('service_role', 'public.validate_guardian_decision_token(text)', 'EXECUTE'),
  'the edge-function service role can validate guardian decision tokens');
select ok(has_function_privilege('service_role', 'public.confirm_guardian_decision(text,boolean,text,text,text)', 'EXECUTE'),
  'the edge-function service role can record guardian decisions');
select ok(has_function_privilege('authenticated', 'public.has_current_guardian_consent(uuid)', 'EXECUTE'),
  'participants can check the current guardian-consent gate');
select ok(has_function_privilege('authenticated', 'public.save_participant_registration_step(integer,jsonb)', 'EXECUTE'),
  'participants can save registration steps through the guarded RPC');
select ok(has_function_privilege('authenticated', 'public.complete_participant_registration()', 'EXECUTE'),
  'participants can complete registration through the guarded RPC');

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"99999999-9999-4999-8999-999999999999","role":"authenticated"}', true);

select throws_ok(
  $test$select public.save_participant_registration_step(2, '{"school":"School","grade":"8","teacherName":"Teacher"}'::jsonb)$test$,
  '23514', null, 'education cannot be saved before personal information'
);
select lives_ok(
  $test$select public.save_participant_registration_step(1, '{"firstName":"Ana","lastName":"Test","age":14,"biography":"A participant biography."}'::jsonb)$test$,
  'valid personal information can be saved'
);
select lives_ok(
  $test$select public.save_participant_registration_step(2, '{"school":"School 1","grade":"8","teacherName":"Teacher Test"}'::jsonb)$test$,
  'valid education information can be saved'
);
select lives_ok(
  $test$select public.save_participant_registration_step(3, '{"guardianFullName":"Parent Test","guardianPhone":"+995555123456","guardianEmail":"parent@example.test"}'::jsonb)$test$,
  'guardian information is mandatory and can be saved'
);
select is(
  (select guardian_verified_at is null from public.participant_registrations
   where user_id = '99999999-9999-4999-8999-999999999999'),
  true, 'saving guardian details does not imply email verification'
);
select throws_ok(
  'select public.complete_participant_registration()',
  '23514', null, 'incomplete registration cannot be finalized'
);
select is(
  (select count(*)::integer from public.participant_registrations),
  1, 'participants can read only their own registration row'
);

reset role;
insert into public.guardian_verification_tokens (
  user_id, guardian_email, token_hash, purpose, expires_at
) values (
  '99999999-9999-4999-8999-999999999999',
  'parent@example.test', repeat('a', 64), 'verification', now() + interval '30 minutes'
);
set local role service_role;
select is(public.validate_guardian_decision_token(repeat('a', 64)),
  true, 'valid guardian decision token can be validated without being consumed');
select is(public.confirm_guardian_decision(repeat('a', 64), true, '0.1-placeholder', '0.1-placeholder', '0.1-placeholder'),
  'success'::text, 'guardian agree verifies email and records consent in one transaction');
reset role;
set local role authenticated;
select is(
  (select guardian_verified_at is not null
      and guardian_verified_email = guardian_email
      and parental_consent_at is not null
      and parental_consent_terms_version = '0.1-placeholder'
      and parental_consent_privacy_version = '0.1-placeholder'
      and parental_consent_version = '0.1-placeholder'
    from public.participant_registrations
    where user_id = '99999999-9999-4999-8999-999999999999'),
  true, 'guardian email verification and explicit consent are recorded atomically'
);
reset role;
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"99999999-9999-4999-8999-999999999999","role":"authenticated"}', true);
select is(public.has_current_guardian_consent('99999999-9999-4999-8999-999999999999'::uuid),
  true, 'current guardian consent is recognized for consent-gated actions');
reset role;
reset role;
set local role service_role;
select is(public.confirm_guardian_decision(repeat('a', 64), true, '0.1-placeholder', '0.1-placeholder', '0.1-placeholder'),
  'invalid'::text, 'a guardian decision token cannot be reused');
reset role;
insert into public.guardian_verification_tokens (
  user_id, guardian_email, token_hash, purpose, expires_at
) values (
  '99999999-9999-4999-8999-999999999999',
  'parent@example.test', repeat('f', 64), 'verification', now() + interval '30 minutes'
);
update public.legal_documents set version = '0.2-test'
where document_type = 'terms' and is_current;
set local role service_role;
select is(public.confirm_guardian_decision(repeat('f', 64), true,
  '0.1-placeholder', '0.1-placeholder', '0.1-placeholder'),
  'stale'::text, 'a changed document version prevents recording the stale review');
select is((select used_at is null from public.guardian_verification_tokens
  where token_hash = repeat('f', 64)), true,
  'a stale review does not consume the guardian link');
reset role;
update public.legal_documents set version = '0.1-placeholder'
where document_type = 'terms' and is_current;
set local role service_role;
select is(public.confirm_guardian_decision(repeat('f', 64), true,
  '0.1-placeholder', '0.1-placeholder', '0.1-placeholder'),
  'success'::text, 'the same unconsumed link succeeds after the guardian reviews current versions');
reset role;
insert into public.guardian_verification_tokens (
  user_id, guardian_email, token_hash, purpose, expires_at
) values (
  '99999999-9999-4999-8999-999999999999',
  'parent@example.test', repeat('c', 64), 'verification', now() - interval '1 minute'
);
set local role service_role;
select is(public.confirm_guardian_decision(repeat('c', 64), true, '0.1-placeholder', '0.1-placeholder', '0.1-placeholder'),
  'invalid'::text, 'expired guardian decision tokens are rejected');
reset role;
insert into public.guardian_verification_tokens (
  user_id, guardian_email, token_hash, purpose, expires_at
) values (
  '99999999-9999-4999-8999-999999999999',
  'someone-else@example.test', repeat('d', 64), 'verification', now() + interval '30 minutes'
);
set local role service_role;
select is(public.confirm_guardian_decision(repeat('d', 64), true, '0.1-placeholder', '0.1-placeholder', '0.1-placeholder'),
  'invalid'::text, 'decision tokens are bound to the exact guardian email');
reset role;
-- A rejection consumes the token and never creates consent.
reset role;
update public.participant_registrations set
  guardian_full_name = 'Other Parent', guardian_phone = '+995555000000',
  guardian_email = 'other-parent@example.test', step_3_completed_at = now()
where user_id = '88888888-8888-4888-8888-888888888888';
insert into public.guardian_verification_tokens (user_id, guardian_email, token_hash, purpose, expires_at)
values ('88888888-8888-4888-8888-888888888888', 'other-parent@example.test', repeat('e', 64), 'verification', now() + interval '30 minutes');
set local role service_role;
select is(public.confirm_guardian_decision(repeat('e', 64), false, null, null, null),
  'success'::text, 'guardian rejection is explicitly recorded');
reset role;
select is((select parental_consent_at is null and parental_consent_rejected_at is not null
    from public.participant_registrations
    where user_id = '88888888-8888-4888-8888-888888888888'),
  true, 'guardian rejection is timestamped without creating parental consent');
insert into public.guardian_verification_tokens (user_id, guardian_email, token_hash, purpose, expires_at)
values ('88888888-8888-4888-8888-888888888888', 'other-parent@example.test', repeat('g', 64),
  'verification', now() + interval '30 minutes');
update public.participant_registrations set step_1_completed_at = now(), step_2_completed_at = now()
where user_id = '88888888-8888-4888-8888-888888888888';
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"88888888-8888-4888-8888-888888888888","role":"authenticated"}', true);
select lives_ok(
  $test$select public.save_participant_registration_step(3, '{"guardianFullName":"Other Parent Updated","guardianPhone":"+995555000000","guardianEmail":"other-parent@example.test"}'::jsonb)$test$,
  'editing guardian details with the same email remains a valid save');
reset role;
select is((select used_at is not null from public.guardian_verification_tokens
  where token_hash = repeat('g', 64)), true,
  'editing guardian name or phone invalidates an outstanding link even when email is unchanged');
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"88888888-8888-4888-8888-888888888888","role":"authenticated"}', true);
select throws_ok('select public.complete_participant_registration()',
  '23514', null, 'a rejected guardian decision cannot complete participant registration');
reset role;

-- A guardian's approval is tied to the current guardian declaration version.
reset role;
update public.legal_documents
set version = '0.2-test'
where document_type = 'guardian_consent' and is_current;
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"99999999-9999-4999-8999-999999999999","role":"authenticated"}', true);
select throws_ok(
  $test$select public.save_participant_registration_step(4, '{"termsAccepted":true,"privacyAccepted":true,"termsVersion":"0.1-placeholder","privacyVersion":"0.1-placeholder"}'::jsonb)$test$,
  '23514', null, 'Step 4 rejects guardian consent captured against an outdated guardian declaration'
);
reset role;
update public.legal_documents
set version = '0.1-placeholder'
where document_type = 'guardian_consent' and is_current;
insert into public.guardian_verification_tokens (
  user_id, guardian_email, token_hash, purpose, expires_at
) values (
  '99999999-9999-4999-8999-999999999999',
  'parent@example.test', repeat('h', 64), 'verification', now() + interval '30 minutes'
);
set local role service_role;
select is(public.confirm_guardian_decision(repeat('h', 64), true,
  '0.1-placeholder', '0.1-placeholder', '0.1-placeholder'),
  'success'::text, 'guardian gives fresh consent after the legal document change');
reset role;
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"99999999-9999-4999-8999-999999999999","role":"authenticated"}', true);
select lives_ok(
  $test$select public.save_participant_registration_step(4, '{"termsAccepted":true,"privacyAccepted":true,"termsVersion":"0.1-placeholder","privacyVersion":"0.1-placeholder"}'::jsonb)$test$,
  'participant can accept current placeholder legal documents after fresh guardian consent'
);
select is(public.complete_participant_registration(),
  true, 'registration completes after guardian consent and participant acceptance');
reset role;
select is(
  (select completed_at is not null from public.participant_registrations
   where user_id = '99999999-9999-4999-8999-999999999999'),
  true, 'completion timestamp is persisted'
);


-- Profile editing regression coverage on a completed participant.
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"99999999-9999-4999-8999-999999999999","role":"authenticated"}', true);
select lives_ok(
  $test$select public.update_participant_profile('personal', '{"firstName":"Ana","lastName":"Test","age":"14","biography":"A participant biography updated."}'::jsonb)$test$,
  'personal profile edit succeeds after registration completion'
);
select is((select completed_at is not null from public.participant_registrations
  where user_id = '99999999-9999-4999-8999-999999999999'), true,
  'ordinary personal edit preserves completed registration');
select lives_ok(
  $test$select public.update_participant_profile('education', '{"school":"Updated School","grade":"11","teacherName":"Updated Teacher"}'::jsonb)$test$,
  'educational profile edit saves directly after registration completion'
);
select is((select school = 'Updated School' and grade = '11' and teacher_name = 'Updated Teacher'
    and completed_at is not null from public.participant_registrations
    where user_id = '99999999-9999-4999-8999-999999999999'), true,
  'educational profile edit preserves historical registration completion');

select throws_ok(
  $test$select public.update_participant_profile('guardian', '{"guardianFullName":"Parent Test","guardianPhone":"+995555123456","guardianEmail":"invalid-email"}'::jsonb)$test$,
  '23514', null, 'guardian profile rejects malformed email addresses'
);
reset role;
create temporary table participant_legal_acceptance_snapshot as
select terms_version, terms_accepted_at, privacy_version, privacy_accepted_at, completed_at
from public.participant_registrations
where user_id = '99999999-9999-4999-8999-999999999999';

insert into public.guardian_verification_tokens (user_id, guardian_email, token_hash, purpose, expires_at)
values ('99999999-9999-4999-8999-999999999999','parent@example.test',repeat('z',64),'verification',now()+interval '30 minutes');
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"99999999-9999-4999-8999-999999999999","role":"authenticated"}', true);
select lives_ok(
  $test$select public.update_participant_profile('guardian', '{"guardianFullName":"Parent Changed","guardianPhone":"+995555123457","guardianEmail":"parent.changed@example.test"}'::jsonb)$test$,
  'valid changed guardian details can be saved'
);
reset role;
select is((select used_at is not null from public.guardian_verification_tokens
  where token_hash = repeat('z',64)), true,
  'guardian details edit invalidates the prior outstanding verification link');
select is((select guardian_verified_at is null and guardian_verified_email is null
    and parental_consent_at is null and parental_consent_rejected_at is null
    and guardian_consent_pending_at is not null
    and completed_at is not null and step_4_completed_at is not null
  from public.participant_registrations
  where user_id = '99999999-9999-4999-8999-999999999999'), true,
  'guardian profile edit tracks pending consent while preserving historical completion');

select is((select r.completed_at = snapshot.completed_at
    from public.participant_registrations r cross join participant_legal_acceptance_snapshot snapshot
    where r.user_id = '99999999-9999-4999-8999-999999999999'), true,
  'guardian-only edits preserve the original registration completion timestamp');
select is((select terms_version = '0.1-placeholder' and terms_accepted_at is not null
    from public.participant_registrations
    where user_id = '99999999-9999-4999-8999-999999999999'), true,
  'guardian-only edits preserve participant Terms acceptance when its version is unchanged');
select is((select r.terms_accepted_at = snapshot.terms_accepted_at
    from public.participant_registrations r cross join participant_legal_acceptance_snapshot snapshot
    where r.user_id = '99999999-9999-4999-8999-999999999999'), true,
  'guardian-only edits preserve the original Terms acceptance timestamp');
select is((select privacy_version = '0.1-placeholder' and privacy_accepted_at is not null
    from public.participant_registrations
    where user_id = '99999999-9999-4999-8999-999999999999'), true,
  'guardian-only edits preserve participant Privacy acceptance when its version is unchanged');
select is((select r.privacy_accepted_at = snapshot.privacy_accepted_at
    from public.participant_registrations r cross join participant_legal_acceptance_snapshot snapshot
    where r.user_id = '99999999-9999-4999-8999-999999999999'), true,
  'guardian-only edits preserve the original Privacy acceptance timestamp');

insert into public.guardian_verification_tokens (user_id, guardian_email, token_hash, purpose, expires_at)
values ('99999999-9999-4999-8999-999999999999','parent.changed@example.test',repeat('x',64),'verification',now()+interval '30 minutes');
set local role service_role;
select is(public.confirm_guardian_decision(repeat('x',64), false, null, null, null),
  'success'::text, 'a completed participant guardian rejection is recorded without reopening registration');
reset role;
select is((select completed_at is not null and guardian_consent_pending_at is not null
    and parental_consent_at is null and parental_consent_rejected_at is not null
    from public.participant_registrations
    where user_id = '99999999-9999-4999-8999-999999999999'), true,
  'guardian rejection preserves historical completion and leaves consent pending');

insert into public.guardian_verification_tokens (user_id, guardian_email, token_hash, purpose, expires_at)
values ('99999999-9999-4999-8999-999999999999','parent.changed@example.test',repeat('y',64),'verification',now()+interval '30 minutes');
set local role service_role;
select is(public.confirm_guardian_decision(repeat('y',64), true,
  '0.1-placeholder','0.1-placeholder','0.1-placeholder'),
  'success'::text, 'renewed guardian decision succeeds without repeating unchanged participant acceptances');
reset role;
select is((select step_4_completed_at is not null and terms_accepted_at is not null
    and privacy_accepted_at is not null and completed_at is not null
    and guardian_consent_pending_at is null
    from public.participant_registrations
    where user_id = '99999999-9999-4999-8999-999999999999'), true,
  'renewed guardian consent clears pending state while preserving historical completion');

update public.legal_documents set version = '0.2-terms-test'
where document_type = 'terms' and is_current;
select is((select terms_version is null and terms_accepted_at is null
    and privacy_version = '0.1-placeholder' and privacy_accepted_at is not null
    and parental_consent_at is null
  from public.participant_registrations
  where user_id = '99999999-9999-4999-8999-999999999999'), true,
  'a Terms version change invalidates only Terms acceptance and the guardian decision');

select is((select completed_at is not null and guardian_consent_pending_at is not null
    from public.participant_registrations
    where user_id = '99999999-9999-4999-8999-999999999999'), true,
  'a legal-version change preserves historical completion and marks guardian consent pending');

update public.legal_documents set version = '0.1-placeholder'
where document_type = 'terms' and is_current;
update public.legal_documents set version = '0.2-privacy-test'
where document_type = 'privacy' and is_current;
select is((select terms_version is null and privacy_version is null
    and privacy_accepted_at is null
  from public.participant_registrations
  where user_id = '99999999-9999-4999-8999-999999999999'), true,
  'a Privacy version change independently invalidates Privacy acceptance without restoring stale Terms acceptance');
update public.legal_documents set version = '0.1-placeholder'
where document_type = 'privacy' and is_current;



select * from finish();
rollback;
