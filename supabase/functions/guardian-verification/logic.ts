export type GuardianAction = 'send' | 'validate' | 'decide';

export function isGuardianAction(value: unknown): value is GuardianAction {
  return value === 'send' || value === 'validate' || value === 'decide';
}

export function isGuardianToken(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{32,256}$/.test(value);
}

export function isGuardianDecision(value: unknown): value is 'agree' | 'reject' {
  return value === 'agree' || value === 'reject';
}

export function isValidGuardianEmail(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i.test(value);
}

export function hasValidGuardianDetails(
  fullName: unknown,
  phone: unknown,
  email: unknown,
): boolean {
  return (
    typeof fullName === 'string' &&
    fullName.trim().length >= 3 &&
    typeof phone === 'string' &&
    phone.trim().length >= 6 &&
    isValidGuardianEmail(email)
  );
}

/** Explicit origin allowlist; never reflect an untrusted Origin header. */
export function getGuardianAllowedOrigins(siteUrl?: string, extraOrigins?: string): Set<string> {
  const allowed = new Set<string>();
  for (const value of [siteUrl ?? 'http://localhost:5173', ...(extraOrigins ?? '').split(',')]) {
    try {
      const url = new URL(value.trim());
      if (
        (url.protocol === 'https:' || url.protocol === 'http:') &&
        !url.username &&
        !url.password &&
        url.pathname === '/' &&
        !url.search &&
        !url.hash
      ) {
        allowed.add(url.origin);
      }
    } catch {
      // Invalid configuration must not allow an arbitrary origin.
    }
  }
  return allowed;
}

export function isSameGuardianEmail(
  guardianEmail: string | null | undefined,
  participantEmail: string | null | undefined,
): boolean {
  return Boolean(
    guardianEmail?.trim() &&
      participantEmail?.trim() &&
      guardianEmail.trim().toLowerCase() === participantEmail.trim().toLowerCase(),
  );
}
