import { describe, expect, it } from 'vitest';
import { parseProfileRpcResponse } from './ProfilePage';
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
