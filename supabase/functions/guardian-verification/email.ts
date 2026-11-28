const BREVO_EMAIL_ENDPOINT = 'https://api.brevo.com/v3/smtp/email';
export const GUARDIAN_EMAIL_TIMEOUT_MS = 10_000;

interface GuardianVerificationEmail {
  apiKey: string;
  from: string;
  recipient: string;
  verificationUrl: string;
}

export function sendGuardianVerificationEmail(
  { apiKey, from, recipient, verificationUrl }: GuardianVerificationEmail,
  fetcher: typeof fetch = fetch,
): Promise<Response> {
  return fetcher(BREVO_EMAIL_ENDPOINT, {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'api-key': apiKey,
      'content-type': 'application/json',
    },
    signal: AbortSignal.timeout(GUARDIAN_EMAIL_TIMEOUT_MS),
    body: JSON.stringify({
      sender: {
        name: 'Youth Leaders Academy',
        email: from,
      },
      to: [{ email: recipient }],
      subject: 'Youth Leaders Academy — confirm your guardian decision',
      textContent: [
        'A participant entered this address as their parent or guardian contact.',
        'Review the documents, then choose Agree or Reject using this link:',
        verificationUrl,
        'This single-use link expires in 30 minutes. Opening it does not record consent.',
      ].join('\n\n'),
    }),
  });
}
