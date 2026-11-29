# Participant registration, guardian verification and consent

## Four-step workflow

1. Personal information: first name, last name, age and biography.
2. Education: school, grade and teacher.
3. Parent/guardian: full name, phone and email. A guardian is mandatory for every participant, regardless of age. The guardian email is verified through a single-use email link.
4. Legal agreements: participant acceptance of the current Terms and Conditions and Privacy Policy. The same guardian email link is used to review and decide on those documents and the current guardian-consent declaration.

The participant can leave and resume. The first unfinished step is calculated from database state, not from frontend state or a URL parameter. The dashboard is available only after the server-side completion function succeeds. A guardian's Agree action submits the exact Terms, Privacy and guardian-consent versions rendered on that page. The database compares all three values with the current versions inside the decision transaction. If any version changed after page load, the decision is not recorded and the token remains unused; the page reloads the current documents so the guardian can review them and retry with the same link.

## Single-page navigation

Account creation and all four participant-registration stages use the stable `/registration` URL. The current stage is internal page state and is restored from the saved registration record after sign-in or email confirmation. The public navigation keeps `/login` and `/registration` as separate destinations; `/register` is retained only as a redirect to `/registration`. Incomplete participants are redirected to `/registration`, while participants with a server-recorded `completed_at` timestamp can access `/dashboard`.

## Security and persistence

Participant writes use the save_participant_registration_step RPC; finalization uses complete_participant_registration. Registration rows are readable only by their owner and administrators. Direct client insert/update/delete privileges are revoked. The database checks the previous step, validates required values, verifies current legal-document versions and rechecks all requirements during completion.

Guardian tokens contain 256 bits of cryptographic randomness. Only SHA-256 hashes are stored. Tokens are tied to the participant user ID, guardian email, action purpose and—when used for consent—the accepted Terms, Privacy and guardian-consent document versions. They expire after 30 minutes, are single-use, and previous outstanding links are invalidated when a new one is issued. Sending is rate-limited to three requests per user per 15 minutes.

Email verification sets only the guardian verification fields. It does not set parental consent. The one guardian email is issued after the participant saves valid guardian details. It contains one link for email verification and the guardian's explicit Agree or Reject decision. The guardian page displays the current Terms, Privacy and guardian-consent declaration. Agree submits the exact three versions displayed; the database stores those exact versions only if they are still current at decision time. Reject remains an explicit decision, consumes the link, and does not create consent. A stale-version response does not consume the link; the page refreshes the documents and allows the guardian to retry after reviewing them. A subsequent send is treated as already completed only when the guardian identity and all three stored consent versions match the current documents.

## Legal documents

The migrations insert current Terms, Privacy and guardian-consent declaration records explicitly marked as **organization placeholders, not approved legal wording**. The SQL test fixtures intentionally retain these placeholder versions so automated tests can exercise the workflow. The current database decision RPC checks that submitted versions are current, but it does not require approved_at; the UI labels unapproved documents as temporary placeholders. Therefore, the code and SQL fixtures do not themselves establish legal approval or enforce a production launch gate. The organization must explicitly decide and verify that all three Georgian-language documents have been approved before enabling production registration and guardian consent. This is an operational production prerequisite, not a claim that the test fixtures are approved. Publish a new version rather than overwriting an accepted version. A version change causes a stale guardian review to be rejected without consuming its token.

The organization must supply and approve:

- Terms and Conditions text and version.
- Privacy Policy text and version.
- Parent/guardian consent declaration text and version.
- Confirmation that the checkbox action and consent process match the organization's approved legal requirements.

No legal wording is invented by this implementation. The UI's affirmative checkbox is only an explicit action accepting the approved declaration shown above it.

## Production email configuration

Two email paths must be configured independently:

- **Supabase Auth emails** (signup confirmation, password recovery and email changes): in the Supabase Dashboard open Authentication → SMTP Settings, enable custom SMTP, and provide the SMTP host, port, username, password, sender email and sender name. Use a verified sender domain with SPF, DKIM and DMARC configured. Also set the production Site URL and exact allowed redirect URLs for the frontend auth callback and password-reset route. Do not commit SMTP credentials or put them in Vite variables. The local Supabase stack uses its local email catcher and does not prove production delivery.
- **Guardian verification and consent email**: the Edge Function sends the existing single-link guardian verification/decision message through the Brevo transactional email API. Configure and verify the sender domain in Brevo (including SPF/DKIM/DMARC), then ensure `BREVO_API_KEY` and `GUARDIAN_VERIFICATION_FROM` are set as Supabase Edge Function secrets. The sender secret must contain the verified sender email address only; the function supplies the display name **Youth Leaders Academy**. Keep `SITE_URL` set to the production frontend origin. These are Edge Function secrets, never Vite/browser variables.

  In Supabase Dashboard, open **Edge Functions → Secrets** (or **Project Settings → Edge Functions → Secrets**, depending on the Dashboard layout) and add/update:
  - `BREVO_API_KEY`: the restricted Brevo API key with transactional email send permission.
  - `GUARDIAN_VERIFICATION_FROM`: the verified sender address, for example `verify@example.org`.
  - `SITE_URL`: the production frontend origin, for example `https://your-frontend.example.org`.

  To deploy the updated function from the Dashboard, open **Edge Functions → guardian-verification → Code**, replace the editor contents with the complete `supabase/functions/guardian-verification/index.ts` file from this repository branch, and save/deploy the function. Also create/update the sibling `email.ts` module in the Dashboard function editor if the editor exposes file tabs; otherwise use the Dashboard's function deployment editor to include the complete function bundle. Do not change the function's JWT verification setting.

Supabase supplies SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to deployed Edge Functions. The function has JWT verification disabled because guardian email links are opened without a participant session. Its send action independently validates the participant bearer JWT with Supabase Auth; the public verify and consent actions accept only single-use token hashes. Never expose the service-role key or Brevo API key to the browser.

For local development, set the same three secrets with the Supabase CLI after starting local Supabase and use a verified Brevo sender/domain. The frontend calls /functions/v1/guardian-verification. Configure the exact frontend URL in Supabase Auth redirect allow-lists.

## Operational requirements

- Apply all migrations to a local Supabase database first and run supabase test db.
- Deploy the Edge Function only after the migrations are applied.
- Configure Resend and verify the single guardian email, including both email verification and the explicit Agree/Reject decision.
- Replace all three legal placeholders before production registration is enabled.
- Test invalid, expired, reused, superseded and wrong-email tokens, and consent against outdated document versions.
- Never run local test migrations or seed data against production.

## Cross-device verification

Signup confirmation can use the existing implicit flow or a one-time signup token hash. For cross-device-safe token-hash confirmation, configure only the Supabase **Confirm signup** email template link as `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=signup`. Keep the password recovery template unchanged. Apply this configuration only after the new frontend is deployed with owner approval. Do not put passwords or session tokens into application-managed storage. A browser without a valid local session must sign in through the registration continuation link; it cannot inspect another browser's session or query anonymous email status.

Guardian decisions remain on a dedicated confirmation view, independent of participant authentication. The original participant view refreshes the saved registration every five seconds while waiting, for at most 30 minutes, and on focus, visibility and network restoration. Background reads update saved state without replacing unsaved form fields. Final completion and current legal versions remain enforced by the database. Test actual email links in separate browser profiles before release; CI uses synthetic fixtures, not hosted email delivery.

### Testing guardian verification from localhost

The Edge Function accepts the exact production origin from `SITE_URL`. To temporarily enable local testing against hosted Supabase, set the optional Edge Function secret `GUARDIAN_ALLOWED_ORIGINS` to `http://localhost:5173` (comma-separated exact origins if needed) and deploy the updated function bundle with owner approval. Remove the optional origin after testing. Do not change `SITE_URL`: it determines the destination of guardian email links. The origin allowlist is not an authentication mechanism; participant JWT checks and single-use guardian token checks remain mandatory.

### Automatic participant email confirmation continuation

The original registration page retains the just-entered credentials only in component memory for up to ten minutes and attempts standard password sign-in at most once per 30 seconds while visible. It stops on success, non-retryable authentication errors, timeout or navigation away. No anonymous email-status endpoint is used. After reload or timeout, use the sign-in continuation link. The signup resend action uses Supabase Auth with a 60-second client cooldown; server-side rate limits still apply. The confirmation link independently establishes a session in its opening browser and routes to the saved registration step. Only a non-sensitive waiting-screen flag is stored in sessionStorage.

### Guardian email and signup feedback

Signup stays on the form with neutral failure feedback when Supabase rejects signup or returns an obfuscated user with an explicitly empty identities list. Existing users can sign in or recover their password. No new account lookup endpoint is introduced. This UI distinction can reveal confirmed account existence where Supabase returns that response; it is not an anti-enumeration guarantee. Unconfirmed accounts may still enter the confirmation flow according to Supabase Auth behavior. Guardian email must differ from the authenticated participant email, ignoring case and surrounding whitespace. Registration, profile edits and the guardian-send Edge Function enforce this rule. The database guard migration must be applied before claiming database enforcement.

### Password recovery

The reset-password route consumes recovery-only implicit token pairs, PKCE codes, or recovery token hashes using the shared callback processor. A normal signed-in session alone does not unlock the reset form. The existing default Supabase password recovery template remains compatible; no template change is required for implicit links. After successful verification the URL credentials are removed. Reloading the reset page requires a fresh recovery link.
