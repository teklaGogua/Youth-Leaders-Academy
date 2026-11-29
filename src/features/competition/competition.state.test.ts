import { describe, expect, it } from 'vitest';
import type { ParticipantRegistration } from '../../lib/database.types';
import type {
  CompetitionApplication,
  CompetitionRecord,
  LegalVersionMap,
} from './competition.types';
import {
  chooseFeaturedCompetition,
  findPublishedCompetition,
  findActiveApplication,
  publishedCompetitions,
  getCompetitionActionLabel,
  getCompetitionActionState,
  hasCurrentGuardianConsent,
  isCompetitionRegistrationOpen,
} from './competition.state';

const versions: LegalVersionMap = {
  terms: 'terms-v1',
  privacy: 'privacy-v1',
  guardian_consent: 'guardian-v1',
};

const registration = {
  completed_at: '2026-11-28T10:00:00Z',
  guardian_consent_pending_at: null,
  guardian_verified_at: '2026-11-28T09:00:00Z',
  guardian_verified_email: 'guardian@example.test',
  guardian_email: 'guardian@example.test',
  parental_consent_at: '2026-11-28T09:30:00Z',
  parental_consent_rejected_at: null,
  terms_accepted_at: '2026-11-28T08:00:00Z',
  privacy_accepted_at: '2026-11-28T08:05:00Z',
  terms_version: 'terms-v1',
  privacy_version: 'privacy-v1',
  parental_consent_terms_version: 'terms-v1',
  parental_consent_privacy_version: 'privacy-v1',
  parental_consent_version: 'guardian-v1',
} as ParticipantRegistration;

const competition = {
  id: 'competition-id',
  slug: 'free-open',
  title: 'Free competition',
  description: null,
  registration_start: '2026-11-27T00:00:00Z',
  registration_end: '2026-11-30T00:00:00Z',
  event_date: null,
  fee: 0,
  status: 'published',
  created_at: '2026-11-26T00:00:00Z',
  updated_at: '2026-11-26T00:00:00Z',
} as CompetitionRecord;

const application = {
  id: 'application-id',
  participant_id: 'participant-id',
  competition_id: 'competition-id',
  status: 'registered',
  created_at: '2026-11-28T10:00:00Z',
  updated_at: '2026-11-28T10:00:00Z',
  cancelled_at: null,
  last_registered_at: '2026-11-28T10:00:00Z',
} as CompetitionApplication;

const now = new Date('2026-11-28T12:00:00Z');

describe('competition eligibility state', () => {
  it('recognizes current guardian consent without an approved_at flag', () => {
    expect(hasCurrentGuardianConsent(registration, versions)).toBe(true);
  });

  it('requires guardian renewal when consent is pending or a document version is stale', () => {
    expect(
      hasCurrentGuardianConsent(
        { ...registration, guardian_consent_pending_at: '2026-11-28T11:00:00Z' },
        versions,
      ),
    ).toBe(false);
    expect(hasCurrentGuardianConsent(registration, { ...versions, terms: 'terms-v2' })).toBe(false);
  });

  it('resolves the homepage state for signed-out, incomplete and guardian-pending participants', () => {
    const base = {
      participant: true,
      registration,
      legalVersions: versions,
      competition,
      application: null,
      now,
    };
    expect(getCompetitionActionState({ ...base, authenticated: false })).toBe('signed_out');
    expect(
      getCompetitionActionState({
        ...base,
        authenticated: true,
        registration: null,
      }),
    ).toBe('incomplete');
    expect(
      getCompetitionActionState({
        ...base,
        authenticated: true,
        registration: { ...registration, guardian_consent_pending_at: now.toISOString() },
      }),
    ).toBe('guardian_renewal');
  });

  it('resolves eligible, registered and managed application states', () => {
    const base = {
      authenticated: true,
      participant: true,
      registration,
      legalVersions: versions,
      competition,
      now,
    };
    expect(getCompetitionActionState({ ...base, application: null })).toBe('eligible');
    expect(getCompetitionActionState({ ...base, application })).toBe('registered');
    expect(
      getCompetitionActionState({
        ...base,
        application: { ...application, status: 'approved' },
      }),
    ).toBe('managed_status');
  });

  it('closes registration for unpublished, paid or out-of-window competitions', () => {
    expect(isCompetitionRegistrationOpen(competition, now)).toBe(true);
    expect(
      getCompetitionActionState({
        authenticated: true,
        participant: true,
        registration,
        legalVersions: versions,
        competition: { ...competition, status: 'draft' },
        application: null,
        now,
      }),
    ).toBe('closed');
    expect(
      getCompetitionActionState({
        authenticated: true,
        participant: true,
        registration,
        legalVersions: versions,
        competition: { ...competition, fee: 25 },
        application: null,
        now,
      }),
    ).toBe('closed');
    expect(
      isCompetitionRegistrationOpen(
        { ...competition, registration_end: '2026-11-27T00:00:00Z' },
        now,
      ),
    ).toBe(false);
    expect(isCompetitionRegistrationOpen({ ...competition, registration_start: null }, now)).toBe(
      false,
    );
  });

  it('prefers an open free published competition for the homepage section', () => {
    const draft = { ...competition, id: 'draft', status: 'draft' } as CompetitionRecord;
    expect(chooseFeaturedCompetition([draft, competition], now)?.id).toBe('competition-id');
  });

  it('lists every published competition and resolves only the requested public record', () => {
    const second: CompetitionRecord = { ...competition, id: 'second', slug: 'second' };
    const draft: CompetitionRecord = { ...competition, id: 'draft', status: 'draft' };
    const archived: CompetitionRecord = { ...competition, id: 'archived', status: 'archived' };
    const rows = [competition, second, draft, archived];

    expect(publishedCompetitions(rows)).toEqual([competition, second]);
    expect(findPublishedCompetition(rows, 'second')).toEqual(second);
    expect(findPublishedCompetition(rows, 'draft')).toBeNull();
    expect(findPublishedCompetition(rows, 'archived')).toBeNull();
    expect(findPublishedCompetition(rows, 'missing')).toBeNull();
    expect(findActiveApplication([application], second.id)).toBeNull();
    expect(findActiveApplication([application], competition.id)).toEqual(application);
  });

  it('provides the requested Georgian action labels', () => {
    expect(getCompetitionActionLabel('signed_out')).toBe('რეგისტრაცია');
    expect(getCompetitionActionLabel('incomplete')).toBe('რეგისტრაციის დასრულება');
    expect(getCompetitionActionLabel('guardian_renewal')).toBe('მშობლის თანხმობის განახლება');
    expect(getCompetitionActionLabel('eligible')).toBe('კონკურსზე რეგისტრაცია');
    expect(getCompetitionActionLabel('registered')).toBe('რეგისტრაციის გაუქმება');
    expect(getCompetitionActionLabel('closed')).toBe('რეგისტრაცია დასრულებულია');
  });
});
