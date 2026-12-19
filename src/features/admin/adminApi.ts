import { z } from 'zod';
import { supabase } from '../../lib/supabase';

const nullableText = z.string().nullable();
export const participantSchema = z.object({
  user_id: z.string(),
  first_name: nullableText,
  last_name: nullableText,
  full_name: nullableText,
  email: nullableText,
  age: z.number().nullable().optional(),
  school: nullableText,
  grade: nullableText.optional(),
  updated_at: nullableText.optional(),
  account_status: z.enum(['active', 'deactivated']),
});
export type Participant = z.infer<typeof participantSchema>;

const exportPageSize = 100;
const maxExportBatches = 100;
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

export async function fetchAllParticipantsForExport(query: string): Promise<Participant[]> {
  const participantsById = new Map<string, Participant>();

  for (let batchIndex = 0; batchIndex < maxExportBatches; batchIndex += 1) {
    const batch = participantSchema.array().parse(
      checked(
        await adminClient().rpc('admin_search_participants', {
          p_query: query,
          p_limit: exportPageSize,
          p_offset: batchIndex * exportPageSize,
        }),
      ),
    );

    for (const participant of batch) {
      if (!participantsById.has(participant.user_id)) {
        participantsById.set(participant.user_id, participant);
      }
    }

    if (batch.length < exportPageSize) {
      return Array.from(participantsById.values());
    }
  }

  throw new Error('მონაწილეების რაოდენობა აჭარბებს ერთჯერადი ექსპორტის ლიმიტს.');
}
