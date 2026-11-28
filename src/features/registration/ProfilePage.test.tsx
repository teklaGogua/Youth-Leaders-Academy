import { describe, expect, it } from 'vitest';
import { isGuardianReverificationPending, parseProfileRpcResponse } from './ProfilePage';
describe('profile RPC response validation', () => {
  it('rejects null and malformed RPC response shapes', () => {
    expect(parseProfileRpcResponse(null).success).toBe(false);
    expect(parseProfileRpcResponse({ registration: {}, guardianChanged: 'yes' }).success).toBe(
      false,
    );
  });
  it('accepts a structurally valid RPC response', () => {
    const registration = {
      user_id: 'user-id',
      completed_at: null,
      first_name: 'Ana',
      last_name: 'Beridze',
      age: 16,
      biography: 'Biography',
      school: 'School',
      grade: '10',
      teacher_name: 'Teacher',
      guardian_full_name: 'Parent',
      guardian_phone: '123456',
      guardian_email: 'parent@example.com',
    };
    expect(parseProfileRpcResponse({ registration, guardianChanged: false }).success).toBe(true);
  });
});

describe('guardian re-verification profile navigation', () => {
  const registration = {
    completed_at: null,
    step_3_completed_at: '2026-11-28T10:00:00Z',
    guardian_verified_at: null,
    guardian_verified_email: null,
    guardian_email: 'parent@example.com',
    parental_consent_at: null,
  };
  it('identifies guardian verification and consent as the only outstanding stage', () => {
    expect(isGuardianReverificationPending(registration)).toBe(true);
  });
  it('does not show guardian re-verification after renewed consent and completion', () => {
    expect(
      isGuardianReverificationPending({
        ...registration,
        completed_at: '2026-11-28T11:00:00Z',
        guardian_verified_at: '2026-11-28T10:30:00Z',
        guardian_verified_email: 'parent@example.com',
        parental_consent_at: '2026-11-28T10:45:00Z',
      }),
    ).toBe(false);
  });
  it('keeps genuinely incomplete registrations on the generic continuation path', () => {
    expect(
      isGuardianReverificationPending({
        ...registration,
        step_3_completed_at: null,
      }),
    ).toBe(false);
  });
});
