import type { Database, LegalDocument, ParticipantRegistration } from '../../lib/database.types';

export type CompetitionRecord = Database['public']['Tables']['competitions']['Row'];
export type CompetitionApplication = Database['public']['Tables']['applications']['Row'];
export type LegalVersionMap = Partial<Record<LegalDocument['document_type'], string>>;
export type ParticipantRegistrationState = ParticipantRegistration;
