import { describe, expect, it, vi } from 'vitest';
import {
  GUARDIAN_EMAIL_TIMEOUT_MS,
  sendGuardianVerificationEmail,
} from '../../../supabase/functions/guardian-verification/email.ts';

describe('sendGuardianVerificationEmail', () => {
  it('sends the existing guardian message through Brevo with the configured sender', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 201 }));
    const verificationUrl = 'https://academy.example/guardian-verification#token=single-use-token';

    const response = await sendGuardianVerificationEmail(
      {
        apiKey: 'brevo-test-key',
        from: 'verify@example.org',
        recipient: 'guardian@example.org',
        verificationUrl,
      },
      fetcher,
    );

    expect(response.status).toBe(201);
    expect(fetcher).toHaveBeenCalledOnce();
    const [url, request] = fetcher.mock.calls[0] ?? [];
    expect(url).toBe('https://api.brevo.com/v3/smtp/email');
    expect(request?.method).toBe('POST');
    expect(request?.headers).toEqual({
      accept: 'application/json',
      'api-key': 'brevo-test-key',
      'content-type': 'application/json',
    });
    expect(request?.signal).toBeInstanceOf(AbortSignal);
    expect(GUARDIAN_EMAIL_TIMEOUT_MS).toBe(10_000);
    expect(JSON.parse(String(request?.body))).toEqual({
      sender: { name: 'Youth Leaders Academy', email: 'verify@example.org' },
      to: [{ email: 'guardian@example.org' }],
      subject: 'Youth Leaders Academy — confirm your guardian decision',
      textContent: [
        'A participant entered this address as their parent or guardian contact.',
        'Review the documents, then choose Agree or Reject using this link:',
        verificationUrl,
        'This single-use link expires in 30 minutes. Opening it does not record consent.',
      ].join('\n\n'),
    });
  });

  it('returns provider failures to the caller for the existing token cleanup path', async () => {
    const providerFailure = new Response('rejected', { status: 401 });
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(providerFailure);

    const response = await sendGuardianVerificationEmail(
      {
        apiKey: 'invalid-key',
        from: 'verify@example.org',
        recipient: 'guardian@example.org',
        verificationUrl: 'https://academy.example/guardian-verification#token=token',
      },
      fetcher,
    );

    expect(response).toBe(providerFailure);
  });
});
