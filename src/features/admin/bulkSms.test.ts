import { describe, expect, it } from 'vitest';
import type { Participant } from './adminApi';
import {
  countSmsSegments,
  filterParticipantsForSms,
  formatParticipantLabel,
  smsTemplates,
} from './bulkSms';

const sampleParticipants: Participant[] = [
  {
    user_id: 'u-1',
    first_name: 'ნინო',
    last_name: 'ბერიძე',
    full_name: 'ნინო ბერიძე',
    email: 'nino@example.test',
    school: 'თბილისის №1 სკოლა',
    account_status: 'active',
  },
  {
    user_id: 'u-2',
    first_name: null,
    last_name: null,
    full_name: null,
    email: 'luka@example.test',
    school: 'ბათუმის №2 სკოლა',
    account_status: 'deactivated',
  },
];

describe('bulk SMS helpers', () => {
  it('formats participant labels with fallbacks', () => {
    expect(formatParticipantLabel(sampleParticipants[0])).toBe('ნინო ბერიძე');
    expect(formatParticipantLabel(sampleParticipants[1])).toBe('luka@example.test');
  });

  it('filters participants by name, email, or school', () => {
    expect(filterParticipantsForSms(sampleParticipants, '')).toHaveLength(2);
    expect(filterParticipantsForSms(sampleParticipants, 'ბათუმის')).toEqual([
      sampleParticipants[1],
    ]);
    expect(filterParticipantsForSms(sampleParticipants, 'nino@')).toEqual([sampleParticipants[0]]);
  });

  it('counts SMS segments for Georgian Unicode and ASCII messages', () => {
    expect(countSmsSegments('')).toBe(0);
    expect(countSmsSegments('გ'.repeat(70))).toBe(1);
    expect(countSmsSegments('გ'.repeat(71))).toBe(2);
    expect(countSmsSegments('A'.repeat(160))).toBe(1);
    expect(countSmsSegments('A'.repeat(161))).toBe(2);
  });

  it('provides editable placeholder templates without inventing official dates', () => {
    expect(smsTemplates.length).toBeGreaterThan(0);
    for (const template of smsTemplates) {
      expect(template.text).toContain('[თარიღი]');
    }
  });
});
