import { describe, expect, it } from 'vitest';
import {
  applicationSchema,
  participantSchema,
  toTbilisiInput,
  toTbilisiTimestamp,
} from './adminApi';

describe('administrator data contracts', () => {
  it('accepts incomplete participant accounts', () => {
    expect(
      participantSchema.parse({
        user_id: 'test',
        first_name: null,
        last_name: null,
        full_name: 'Test',
        email: 'test@example.test',
        school: null,
        account_status: 'active',
      }).account_status,
    ).toBe('active');
  });

  it('accepts optional export metadata returned by participant search', () => {
    const parsed = participantSchema.parse({
      user_id: 'test-2',
      first_name: 'Nino',
      last_name: 'Beridze',
      full_name: 'Nino Beridze',
      email: 'nino@example.test',
      age: 16,
      school: 'School 1',
      grade: '10',
      updated_at: '2026-12-19T12:00:00Z',
      account_status: 'active',
    });

    expect(parsed.age).toBe(16);
    expect(parsed.grade).toBe('10');
    expect(parsed.updated_at).toBe('2026-12-19T12:00:00Z');
  });

  it('rejects unknown application statuses', () => {
    expect(
      applicationSchema.safeParse({
        id: 'test',
        participant_name: 'Test',
        competition_title: 'Test',
        status: 'unknown',
        created_at: '2026-11-29T12:00:00Z',
      }).success,
    ).toBe(false);
  });

  it('round trips Tbilisi registration deadlines independent of browser timezone', () => {
    expect(toTbilisiTimestamp('2026-11-29T18:30')).toBe('2026-11-29T14:30:00.000Z');
    expect(toTbilisiInput('2026-11-29T14:30:00.000Z')).toBe('2026-11-29T18:30');
  });
});
