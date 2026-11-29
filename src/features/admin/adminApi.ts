import { z } from 'zod';
import { supabase } from '../../lib/supabase';

const nullableText = z.string().nullable();
export const participantSchema = z.object({
  user_id: z.string(),
  first_name: nullableText,
  last_name: nullableText,
  full_name: nullableText,
  email: nullableText,
  school: nullableText,
  account_status: z.enum(['active', 'deactivated']),
});
export const applicationSchema = z.object({
  id: z.string(),
  participant_name: z.string(),
  competition_title: z.string(),
  status: z.enum(['registered', 'pending', 'approved', 'rejected', 'cancelled']),
  created_at: z.string(),
});
export const summarySchema = z.object({
  participants: z.number(),
  active_participants: z.number(),
  deactivated: z.number(),
  applications: z.number(),
  registered: z.number(),
  competitions: z.number(),
  published: z.number(),
});
export const detailsSchema = z.object({
  profile: z.object({
    id: z.string(),
    full_name: nullableText,
    email: nullableText,
    account_status: z.enum(['active', 'deactivated']),
  }),
  registration: z
    .object({
      age: z.number().nullable(),
      school: nullableText,
      grade: nullableText,
      biography: nullableText,
      teacher_name: nullableText,
      guardian_full_name: nullableText,
      guardian_email: nullableText,
      guardian_phone: nullableText,
      completed_at: nullableText,
      parental_consent_at: nullableText,
      parental_consent_rejected_at: nullableText,
      guardian_consent_pending_at: nullableText,
    })
    .nullable(),
});

export function adminClient() {
  if (!supabase) throw new Error('სისტემასთან კავშირი მიუწვდომელია.');
  return supabase;
}

export function checked<T>(result: { data: T; error: unknown }): T {
  if (result.error) throw result.error;
  return result.data;
}

export function formatDate(value: string | null) {
  if (!value) return '—';
  return new Intl.DateTimeFormat('ka-GE', {
    timeZone: 'Asia/Tbilisi',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(value));
}

export function toTbilisiTimestamp(value: string) {
  return value ? new Date(value + ':00+04:00').toISOString() : undefined;
}

export function toTbilisiInput(value: string | null) {
  return value ? new Date(new Date(value).getTime() + 4 * 3600000).toISOString().slice(0, 16) : '';
}
