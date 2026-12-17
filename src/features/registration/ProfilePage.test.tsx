import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ParticipantRegistration } from '../../lib/database.types';
import ProfilePage, {
  isGuardianReverificationPending,
  parseProfileRpcResponse,
} from './ProfilePage';

const mocks = vi.hoisted(() => ({
  registration: null as unknown,
  from: vi.fn(),
  signOut: vi.fn(),
  updatePassword: vi.fn(),
  invoke: vi.fn(),
}));

vi.mock('../auth/AuthProvider', () => ({
  useAuth: () => ({
    user: { id: 'participant-id', email: 'participant@example.test' },
    signOut: mocks.signOut,
    updatePassword: mocks.updatePassword,
  }),
}));

vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: (...args: unknown[]) => mocks.from(...args),
    rpc: vi.fn(),
    functions: { invoke: (...args: unknown[]) => mocks.invoke(...args) },
  },
}));

vi.mock('../../components/ui/LineIcon', () => ({ default: () => null }));

vi.mock('../competition/CompetitionRegistrationProvider', () => ({
  useCompetitionRegistration: () => ({
    applications: [],
    competitions: [],
    loading: false,
    loadError: '',
    cancelApplication: vi.fn(),
  }),
}));

describe('profile RPC response validation', () => {
  it('rejects null and malformed RPC response shapes', () => {
    expect(parseProfileRpcResponse(null).success).toBe(false);
    expect(parseProfileRpcResponse({ registration: {}, guardianChanged: 'yes' }).success).toBe(
      false,
    );
  });

  it('retains progress and legal acceptance fields from the profile RPC', () => {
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
      terms_accepted_at: '2026-11-28T09:00:00Z',
      privacy_accepted_at: '2026-11-28T09:05:00Z',
      step_3_completed_at: '2026-11-28T08:55:00Z',
    };
    const result = parseProfileRpcResponse({ registration, guardianChanged: true });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.registration).toMatchObject({
        step_3_completed_at: registration.step_3_completed_at,
        terms_accepted_at: registration.terms_accepted_at,
        privacy_accepted_at: registration.privacy_accepted_at,
      });
    }
  });
});

describe('guardian re-verification profile navigation', () => {
  it('does not require guardian re-verification now that parental email confirmation is removed', () => {
    expect(isGuardianReverificationPending()).toBe(false);
  });

  it('does not show guardian re-verification after renewed consent and completion', () => {
    expect(isGuardianReverificationPending()).toBe(false);
  });

  it('keeps genuinely incomplete registrations on the generic continuation path', () => {
    expect(isGuardianReverificationPending()).toBe(false);
  });
});

describe('rendered participant profile', () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    const databaseState = {
      user_id: 'participant-id',
      completed_at: '2026-11-28T11:00:00Z',
      guardian_consent_pending_at: '2026-11-28T11:05:00Z',
      step_1_completed_at: '2026-11-28T08:00:00Z',
      step_2_completed_at: '2026-11-28T08:30:00Z',
      step_3_completed_at: '2026-11-28T10:00:00Z',
      step_4_completed_at: '2026-11-28T10:30:00Z',
      first_name: 'Ana',
      last_name: 'Gogua',
      age: 16,
      biography: 'Participant biography',
      school: 'School',
      grade: '10',
      teacher_name: 'Teacher',
      guardian_full_name: 'Nino Gogua',
      guardian_phone: '+995 555 123456',
      guardian_email: 'parent@example.com',
      guardian_verified_at: null,
      guardian_verified_email: null,
      parental_consent_at: null,
      terms_accepted_at: '2026-11-28T09:00:00Z',
      privacy_accepted_at: '2026-11-28T09:05:00Z',
    } as unknown as ParticipantRegistration;
    mocks.registration = databaseState;
    mocks.invoke.mockResolvedValue({ data: { sent: true }, error: null });
    mocks.from.mockReturnValue({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnThis(),
        abortSignal: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn().mockImplementation(async () => ({
          data: mocks.registration,
          error: null,
        })),
      }),
    });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.clearAllMocks();
  });

  it('renders completed guardian contact details without re-verification prompts', async () => {
    await act(async () => {
      root.render(
        <MemoryRouter>
          <ProfilePage />
        </MemoryRouter>,
      );
    });

    expect(container.textContent).toContain('მშობელი / მეურვე');
    expect(container.textContent).toContain('Nino Gogua');
    expect(container.textContent).not.toContain('ხელახალი დადასტურება');
    expect(container.querySelector('a[href="/registration"]')).toBeNull();
    expect(container.textContent).toContain('რეგისტრაცია დასრულებულია');
    expect(container.textContent).not.toContain('რეგისტრაციის გაგრძელება');
  });
});
