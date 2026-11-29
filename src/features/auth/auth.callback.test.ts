import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { processAuthCallback } from './auth.callback';

function createAuth() {
  const session = { access_token: 'issued-access-token' };
  const setSession = vi.fn().mockResolvedValue({ data: { session }, error: null });
  const exchangeCodeForSession = vi.fn().mockResolvedValue({ data: { session }, error: null });
  const verifyOtp = vi.fn().mockResolvedValue({ data: { session }, error: null });
  return {
    auth: { setSession, exchangeCodeForSession, verifyOtp } as unknown as Pick<
      SupabaseClient['auth'],
      'setSession' | 'exchangeCodeForSession' | 'verifyOtp'
    >,
    setSession,
    exchangeCodeForSession,
    verifyOtp,
  };
}

describe('Supabase auth callback', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('establishes a signup session from the implicit-flow hash token URL', async () => {
    const auth = createAuth();
    const callbackUrl =
      'http://localhost:5173/auth/callback#access_token=issued-access-token&refresh_token=issued-refresh-token&type=signup';

    await expect(processAuthCallback(auth.auth, callbackUrl)).resolves.toEqual({
      status: 'success',
    });
    expect(auth.setSession).toHaveBeenCalledTimes(1);
    expect(auth.setSession).toHaveBeenCalledWith({
      access_token: 'issued-access-token',
      refresh_token: 'issued-refresh-token',
    });
    expect(auth.exchangeCodeForSession).not.toHaveBeenCalled();
  });

  it('processes the same implicit callback only once when the effect runs twice', async () => {
    const auth = createAuth();
    const callbackUrl =
      'http://localhost:5173/auth/callback#access_token=strict-mode-access&refresh_token=strict-mode-refresh&type=signup';

    const first = processAuthCallback(auth.auth, callbackUrl);
    const second = processAuthCallback(auth.auth, callbackUrl);

    expect(second).toBe(first);
    await expect(Promise.all([first, second])).resolves.toEqual([
      { status: 'success' },
      { status: 'success' },
    ]);
    expect(auth.setSession).toHaveBeenCalledTimes(1);
  });

  it('continues to support PKCE confirmation links', async () => {
    const auth = createAuth();

    await expect(
      processAuthCallback(auth.auth, 'http://localhost:5173/auth/callback?code=pkce-code'),
    ).resolves.toEqual({ status: 'success' });

    expect(auth.exchangeCodeForSession).toHaveBeenCalledTimes(1);
    expect(auth.exchangeCodeForSession).toHaveBeenCalledWith('pkce-code');
    expect(auth.setSession).not.toHaveBeenCalled();
  });

  it('verifies signup token hashes in a fresh browser without a PKCE verifier', async () => {
    const auth = createAuth();
    await expect(
      processAuthCallback(
        auth.auth,
        'https://example.test/auth/callback?token_hash=signup&type=signup',
      ),
    ).resolves.toEqual({ status: 'success' });
    expect(auth.verifyOtp).toHaveBeenCalledWith({ token_hash: 'signup', type: 'signup' });
    expect(auth.exchangeCodeForSession).not.toHaveBeenCalled();
  });

  it('rejects missing, incomplete, and non-signup implicit callback tokens', async () => {
    const auth = createAuth();
    const urls = [
      'http://localhost:5173/auth/callback',
      'http://localhost:5173/auth/callback#access_token=only-access&type=signup',
      'http://localhost:5173/auth/callback#access_token=a&refresh_token=b&type=recovery',
    ];

    for (const url of urls) {
      await expect(processAuthCallback(auth.auth, url)).resolves.toEqual({
        status: 'invalid_link',
      });
    }
    expect(auth.setSession).not.toHaveBeenCalled();
    expect(auth.exchangeCodeForSession).not.toHaveBeenCalled();
  });

  it('reports a rejected token pair as an invalid or expired link', async () => {
    const auth = createAuth();
    auth.setSession.mockResolvedValue({
      data: { session: null },
      error: { message: 'Invalid JWT' },
    } as never);

    await expect(
      processAuthCallback(
        auth.auth,
        'http://localhost:5173/auth/callback#access_token=bad&refresh_token=bad-refresh&type=signup',
      ),
    ).resolves.toEqual({ status: 'invalid_link' });
  });

  it('rejects expired signup tokens without establishing a session', async () => {
    const auth = createAuth();
    auth.verifyOtp.mockResolvedValueOnce({
      data: { session: null },
      error: { status: 403, code: 'otp_expired' },
    });
    await expect(
      processAuthCallback(
        auth.auth,
        'https://example.test/auth/callback?token_hash=expired&type=signup',
      ),
    ).resolves.toEqual({ status: 'invalid_link' });
    expect(auth.setSession).not.toHaveBeenCalled();
  });

  it('allows a retry after a temporary network failure', async () => {
    const auth = createAuth();
    auth.verifyOtp.mockRejectedValueOnce(new Error('offline'));
    const url = 'https://example.test/auth/callback?token_hash=retry&type=signup';
    await expect(processAuthCallback(auth.auth, url)).resolves.toEqual({ status: 'session_error' });
    await expect(processAuthCallback(auth.auth, url)).resolves.toEqual({ status: 'success' });
    expect(auth.verifyOtp).toHaveBeenCalledTimes(2);
  });
  it('establishes a recovery session from the default email link hash', async () => {
    const auth = createAuth();
    const url =
      'https://example.test/reset-password#access_token=recovery-a&refresh_token=recovery-r&type=recovery';
    await expect(processAuthCallback(auth.auth, url, 'recovery')).resolves.toEqual({
      status: 'success',
    });
    expect(auth.setSession).toHaveBeenCalledWith({
      access_token: 'recovery-a',
      refresh_token: 'recovery-r',
    });
  });

  it('verifies a recovery token hash in a separate browser', async () => {
    const auth = createAuth();
    const url = 'https://example.test/reset-password?token_hash=recover&type=recovery';
    await expect(processAuthCallback(auth.auth, url, 'recovery')).resolves.toEqual({
      status: 'success',
    });
    expect(auth.verifyOtp).toHaveBeenCalledWith({ token_hash: 'recover', type: 'recovery' });
  });

  it('rejects signup credentials and empty recovery links', async () => {
    const auth = createAuth();
    for (const url of [
      'https://example.test/reset-password',
      'https://example.test/reset-password?token_hash=signup&type=signup',
      'https://example.test/reset-password#access_token=a&refresh_token=b&type=signup',
    ]) {
      await expect(processAuthCallback(auth.auth, url, 'recovery')).resolves.toEqual({
        status: 'invalid_link',
      });
    }
    expect(auth.setSession).not.toHaveBeenCalled();
    expect(auth.verifyOtp).not.toHaveBeenCalled();
  });
});
