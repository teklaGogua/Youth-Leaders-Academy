import type { Participant } from './adminApi';

export type SmsTemplate = {
  id: string;
  label: string;
  text: string;
};

export const maxSmsMessageLength = 500;

export const smsTemplates: SmsTemplate[] = [
  {
    id: 'event-location',
    label: 'ოლიმპიადის დრო და ადგილი',
    text: 'გაცნობებთ, რომ [კონკურსის სახელი] გაიმართება [თარიღი], [დრო], მისამართზე: [მისამართი]. გთხოვთ, გამოცხადდეთ დროულად.',
  },
  {
    id: 'reminder',
    label: 'ზოგადი შეხსენება',
    text: 'შეგახსენებთ, რომ [კონკურსის სახელი] ჩატარდება [თარიღი]. დამატებითი ინფორმაციისთვის ეწვიეთ პლატფორმას.',
  },
];

export function formatParticipantLabel(participant: Participant): string {
  const combinedName = [participant.first_name, participant.last_name].filter(Boolean).join(' ');
  return combinedName || participant.full_name || participant.email || '—';
}

export function filterParticipantsForSms(
  participants: Participant[],
  query: string,
): Participant[] {
  const normalizedQuery = query.trim().toLowerCase();
  if (!normalizedQuery) {
    return participants;
  }

  return participants.filter((participant) => {
    const searchable = [
      participant.first_name,
      participant.last_name,
      participant.full_name,
      participant.email,
      participant.school,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();

    return searchable.includes(normalizedQuery);
  });
}

function hasUnicodeCharacters(text: string): boolean {
  for (const character of text) {
    const codePoint = character.codePointAt(0);
    if (codePoint !== undefined && codePoint > 0x7f) {
      return true;
    }
  }

  return false;
}

export function countSmsSegments(text: string): number {
  const length = text.length;
  if (length === 0) {
    return 0;
  }

  // Standard SMS limits: UCS-2 (Georgian/Unicode) uses 70/67 chars; ASCII uses 160/153 chars.
  const isUnicode = hasUnicodeCharacters(text);
  const singleSegmentLimit = isUnicode ? 70 : 160;
  const multiSegmentLimit = isUnicode ? 67 : 153;

  if (length <= singleSegmentLimit) {
    return 1;
  }

  return Math.ceil(length / multiSegmentLimit);
}
