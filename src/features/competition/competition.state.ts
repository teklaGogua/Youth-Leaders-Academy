import type {
  ApplicationStatus,
  CompetitionStatus,
  ParticipantRegistration,
} from '../../lib/database.types';
import type { CompetitionRecord, CompetitionApplication, LegalVersionMap } from './competition.types';

export type CompetitionActionState =
  | 'signed_out'
  | 'not_participant'
  | 'incomplete'
  | 'guardian_renewal'
  | 'eligible'
  | 'registered'
  | 'managed_status'
  | 'closed';

export function isCompetitionRegistrationOpen(
  competition: Pick<CompetitionRecord, 'status' | 'registration_start' | 'registration_end'>,
  now = new Date(),
): boolean {
  return (
    competition.status === 'published' &&
    (!competition.registration_start || new Date(competition.registration_start) <= now) &&
    (!competition.registration_end || new Date(competition.registration_end) >= now)
  );
}

export function hasCurrentGuardianConsent(
  registration: ParticipantRegistration | null,
  versions: LegalVersionMap,
): boolean {
  if (
    !registration?.completed_at ||
    registration.guardian_consent_pending_at ||
    !registration.guardian_verified_at ||
    registration.guardian_verified_email !== registration.guardian_email ||
    !registration.parental_consent_at ||
    registration.parental_consent_rejected_at ||
    !registration.terms_accepted_at ||
    !registration.privacy_accepted_at
  ) {
    return false;
  }

  return Boolean(
    versions.terms &&
      versions.privacy &&
      versions.guardian_consent &&
      registration.terms_version === versions.terms &&
      registration.privacy_version === versions.privacy &&
      registration.parental_consent_terms_version === versions.terms &&
      registration.parental_consent_privacy_version === versions.privacy &&
      registration.parental_consent_version === versions.guardian_consent,
  );
}

export function getCompetitionActionState(args: {
  authenticated: boolean;
  participant: boolean;
  registration: ParticipantRegistration | null;
  legalVersions: LegalVersionMap;
  competition: CompetitionRecord | null;
  application: CompetitionApplication | null;
  now?: Date;
}): CompetitionActionState {
  const {
    authenticated,
    participant,
    registration,
    legalVersions,
    competition,
    application,
    now = new Date(),
  } = args;

  if (!authenticated) return 'signed_out';
  if (!participant) return 'not_participant';
  if (!registration?.completed_at) return 'incomplete';
  if (!hasCurrentGuardianConsent(registration, legalVersions)) return 'guardian_renewal';

  if (
    !competition ||
    competition.fee !== 0 ||
    !isCompetitionRegistrationOpen(competition, now)
  ) {
    return 'closed';
  }

  if (application && application.status !== 'cancelled') {
    return application.status === 'registered' ? 'registered' : 'managed_status';
  }

  return 'eligible';
}

export function getCompetitionActionLabel(
  state: CompetitionActionState,
  applicationStatus?: ApplicationStatus,
): string {
  switch (state) {
    case 'signed_out':
    case 'not_participant':
      return 'რეგისტრაცია';
    case 'incomplete':
      return 'რეგისტრაციის დასრულება';
    case 'guardian_renewal':
      return 'მშობლის თანხმობის განახლება';
    case 'eligible':
      return 'კონკურსზე რეგისტრაცია';
    case 'registered':
      return 'რეგისტრაციის გაუქმება';
    case 'managed_status':
      return getApplicationStatusLabel(applicationStatus ?? 'pending');
    case 'closed':
      return 'რეგისტრაცია დასრულებულია';
  }
}

export function getApplicationStatusLabel(status: ApplicationStatus): string {
  const labels: Record<ApplicationStatus, string> = {
    registered: 'რეგისტრირებული',
    pending: 'განხილვის პროცესში',
    approved: 'დადასტურებული',
    rejected: 'უარყოფილი',
    cancelled: 'გაუქმებული',
  };
  return labels[status];
}

export function getApplicationStatusTone(
  status: ApplicationStatus,
): 'success' | 'info' | 'danger' | 'neutral' {
  const tones: Record<ApplicationStatus, 'success' | 'info' | 'danger' | 'neutral'> = {
    registered: 'success',
    pending: 'info',
    approved: 'success',
    rejected: 'danger',
    cancelled: 'neutral',
  };
  return tones[status];
}

export function chooseFeaturedCompetition(
  competitions: CompetitionRecord[],
  now = new Date(),
): CompetitionRecord | null {
  const published = competitions.filter(
    (competition) => competition.status === ('published' satisfies CompetitionStatus),
  );
  return (
    published.find(
      (competition) =>
        competition.fee === 0 && isCompetitionRegistrationOpen(competition, now),
    ) ??
    published[0] ??
    null
  );
}

export function formatCompetitionDate(value: string | null): string {
  if (!value) return 'დასაზუსტებელია';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'დასაზუსტებელია' : date.toLocaleDateString('ka-GE');
}

export function findActiveApplication(
  applications: CompetitionApplication[],
  competitionId: string | undefined,
): CompetitionApplication | null {
  if (!competitionId) return null;
  return (
    applications.find(
      (application) =>
        application.competition_id === competitionId && application.status !== 'cancelled',
    ) ?? null
  );
}
