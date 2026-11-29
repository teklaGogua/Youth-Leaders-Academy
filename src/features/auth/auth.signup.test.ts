import { describe, expect, it } from 'vitest';
import { getGeorgianAuthError, SIGNUP_REJECTED_MESSAGE } from './auth.errors';
import { requiresSignupConfirmation } from './auth.signup';

describe('signup response handling', () => {
  it('continues to confirmation for a new account with an identity', () => {
    expect(requiresSignupConfirmation({ user: { identities: [{}] }, session: null })).toBe(true);
  });

  it('keeps obfuscated duplicate responses out of the confirmation flow', () => {
    expect(() => requiresSignupConfirmation({ user: { identities: [] }, session: null })).toThrow(
      'Signup rejected',
    );
    expect(getGeorgianAuthError({ code: 'signup_rejected' }, 'register')).toBe(
      SIGNUP_REJECTED_MESSAGE,
    );
  });

  it('handles explicit duplicate errors without revealing the reason in the message', () => {
    expect(getGeorgianAuthError({ code: 'user_already_exists' }, 'register')).toBe(
      SIGNUP_REJECTED_MESSAGE,
    );
    expect(getGeorgianAuthError({ code: 'email_exists' }, 'register')).toBe(
      SIGNUP_REJECTED_MESSAGE,
    );
  });

  it('preserves immediate authenticated signup and does not guess missing identity metadata', () => {
    expect(requiresSignupConfirmation({ user: {}, session: {} })).toBe(false);
    expect(requiresSignupConfirmation({ user: {}, session: null })).toBe(true);
  });
});
