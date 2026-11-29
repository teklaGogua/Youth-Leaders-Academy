import type { SupabaseClient } from '@supabase/supabase-js';

type CallbackAuth = Pick<
  SupabaseClient['auth'],
  'exchangeCodeForSession' | 'setSession' | 'verifyOtp'
>;

export type AuthCallbackResult =
  | { status: 'success' }
  | { status: 'invalid_link' }
  | { status: 'session_error' };

// React Strict Mode may mount the callback effect twice. Share the same promise
// for an identical callback URL so a one-time code/token pair is consumed once.
const callbackAttempts = new Map<string, Promise<AuthCallbackResult>>();

export function processAuthCallback(
  auth: CallbackAuth,
  callbackUrl: string,
  purpose: 'signup' | 'recovery' = 'signup',
): Promise<AuthCallbackResult> {
  const url = new URL(callbackUrl);
  const code = url.searchParams.get('code');
  const tokenHash = url.searchParams.get('token_hash');
  const otp = tokenHash && url.searchParams.get('type') === purpose;
  const hash = new URLSearchParams(url.hash.slice(1));
  const accessToken = hash.get('access_token');
  const refreshToken = hash.get('refresh_token');
  const type = hash.get('type');

  if (!otp && !code && (!accessToken || !refreshToken || type !== purpose)) {
    return Promise.resolve({ status: 'invalid_link' });
  }

  const key =
    purpose +
    ':' +
    (otp
      ? 'otp:' + tokenHash
      : code
        ? 'pkce:' + code
        : 'implicit:' + accessToken + ':' + refreshToken);
  const existing = callbackAttempts.get(key);
  if (existing) return existing;

  const attempt = (async (): Promise<AuthCallbackResult> => {
    try {
      const { data, error } = otp
        ? await auth.verifyOtp({ token_hash: tokenHash, type: purpose })
        : code
          ? await auth.exchangeCodeForSession(code)
          : await auth.setSession({
              access_token: accessToken!,
              refresh_token: refreshToken!,
            });

      if (error && (error.status === 0 || (error.status ?? 0) >= 500)) {
        return { status: 'session_error' };
      }
      if (error || !data.session) return { status: 'invalid_link' };
      return { status: 'success' };
    } catch {
      return { status: 'session_error' };
    }
  })();

  callbackAttempts.set(key, attempt);
  void attempt.then((result) => {
    if (result.status === 'session_error') callbackAttempts.delete(key);
  });
  if (callbackAttempts.size > 10) {
    const oldestKey = callbackAttempts.keys().next().value;
    if (oldestKey) callbackAttempts.delete(oldestKey);
  }
  return attempt;
}
