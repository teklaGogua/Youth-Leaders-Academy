import { describe, expect, it } from 'vitest';
import {
  getAuthenticatedHomeRoute,
  getPasswordRequirements,
  getPasswordResetDestination,
  isSafeRedirectPath,
  loginSchema,
  passwordResetSchema,
  registrationSchema,
} from './auth.schemas';

describe('authentication validation', () => {
  it('accepts a valid login and rejects an invalid email', () => {
    expect(loginSchema.safeParse({ email: 'person@example.com', password: 'pass' }).success).toBe(
      true,
    );
    expect(loginSchema.safeParse({ email: 'not-an-email', password: 'pass' }).success).toBe(false);
  });

  it('requires a password of at least eight characters for new accounts', () => {
    const result = registrationSchema.safeParse({
      firstName: 'ანა',
      lastName: 'ბერიძე',
      email: 'ana@example.com',
      password: 'short',
      passwordConfirmation: 'short',
    });
    expect(result.success).toBe(false);
  });

  it('requires at least 8 characters, one uppercase letter, one number, and one symbol for registration', () => {
    expect(
      registrationSchema.safeParse({
        firstName: 'ანა',
        lastName: 'ბერიძე',
        email: 'ana@example.com',
        password: 'password1!',
        passwordConfirmation: 'password1!',
      }).success,
    ).toBe(false);

    expect(
      registrationSchema.safeParse({
        firstName: 'ანა',
        lastName: 'ბერიძე',
        email: 'ana@example.com',
        password: 'Password1',
        passwordConfirmation: 'Password1',
      }).success,
    ).toBe(false);

    expect(
      registrationSchema.safeParse({
        firstName: 'ანა',
        lastName: 'ბერიძე',
        email: 'ana@example.com',
        password: 'Password!',
        passwordConfirmation: 'Password!',
      }).success,
    ).toBe(false);

    expect(
      registrationSchema.safeParse({
        firstName: 'ანა',
        lastName: 'ბერიძე',
        email: 'ana@example.com',
        password: 'Password1!',
        passwordConfirmation: 'Password1!',
      }).success,
    ).toBe(true);

    expect(getPasswordRequirements('abc').map((rule) => rule.met)).toEqual([
      false,
      false,
      false,
      false,
    ]);
    expect(getPasswordRequirements('Password1!').map((rule) => rule.met)).toEqual([
      true,
      true,
      true,
      true,
    ]);
  });

  it('requires matching password confirmation', () => {
    const result = passwordResetSchema.safeParse({
      password: 'secure-pass-123',
      passwordConfirmation: 'different-pass',
    });
    expect(result.success).toBe(false);
  });

  it('does not accept protocol-relative redirect destinations', () => {
    expect(isSafeRedirectPath('/dashboard')).toBe(true);
    expect(isSafeRedirectPath('//evil.example')).toBe(false);
    expect(isSafeRedirectPath('https://evil.example')).toBe(false);
  });

  it('returns the homepage after successful authentication', () => {
    expect(getAuthenticatedHomeRoute()).toBe('/');
  });
});

import { getGeorgianAuthError, SIGNUP_REJECTED_MESSAGE } from './auth.errors';

describe('authentication error messages', () => {
  it('handles HTTP 429 and provider rate-limit errors in Georgian', () => {
    expect(
      getGeorgianAuthError({ status: 429, message: 'too many requests' }, 'register'),
    ).toContain('ძალიან ბევრი');
    expect(getGeorgianAuthError({ code: 'over_email_send_rate_limit' }, 'recovery')).toContain(
      'ძალიან ბევრი',
    );
    expect(getGeorgianAuthError({ message: 'Email rate limit exceeded' }, 'register')).toContain(
      'ძალიან ბევრი',
    );
  });

  it('provides safe and actionable messages', () => {
    expect(getGeorgianAuthError({ message: 'User already registered' }, 'register')).toBe(
      SIGNUP_REJECTED_MESSAGE,
    );
    expect(getGeorgianAuthError({ code: 'invalid_credentials' }, 'login')).toContain('არასწორია');
    expect(getGeorgianAuthError({ message: 'secret technical detail' }, 'register')).not.toContain(
      'secret technical detail',
    );
  });
});

describe('password recovery destination', () => {
  it('routes completed participants to their profile', () => {
    expect(getPasswordResetDestination('participant', true)).toBe('/profile');
  });

  it('routes incomplete participants to registration', () => {
    expect(getPasswordResetDestination('participant', false)).toBe('/registration');
  });

  it('routes administrators to administration regardless of registration progress', () => {
    expect(getPasswordResetDestination('administrator', false)).toBe('/admin');
    expect(getPasswordResetDestination('administrator', true)).toBe('/admin');
  });

  it('does not assume a participant role when the role is unavailable', () => {
    expect(getPasswordResetDestination(null, true)).toBe('/registration');
  });
});
