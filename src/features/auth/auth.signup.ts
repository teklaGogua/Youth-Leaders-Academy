type SignupResponse = {
  user: { identities?: readonly unknown[] } | null;
  session: unknown;
};

/** An empty identities list is the obfuscated duplicate-signup response. */
export function requiresSignupConfirmation(data: SignupResponse): boolean {
  if (data.session) return false;
  if (!data.user || data.user.identities?.length === 0) {
    throw Object.assign(new Error('Signup rejected'), { code: 'signup_rejected' });
  }
  return true;
}
