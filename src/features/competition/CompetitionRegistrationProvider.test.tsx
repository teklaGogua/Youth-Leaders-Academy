import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CompetitionApplication } from './competition.types';
import {
  CompetitionRegistrationProvider,
  useCompetitionRegistration,
} from './CompetitionRegistrationProvider';

const mocks = vi.hoisted(() => ({
  applications: [] as Record<string, unknown>[],
  rpc: vi.fn(),
}));

vi.mock('../auth/AuthProvider', () => ({
  useAuth: () => ({
    user: { id: 'user-phase7' },
    role: 'participant',
    loading: false,
  }),
}));

vi.mock('../../lib/supabase', () => {
  function makeQuery(table: string) {
    const dataByTable: Record<string, unknown> = {
      competitions: [
        {
          id: 'competition-phase7',
          slug: 'free',
          title: 'Free competition',
          description: null,
          registration_start: '2026-11-27T00:00:00Z',
          registration_end: '2026-12-01T00:00:00Z',
          event_date: null,
          fee: 0,
          status: 'published',
          created_at: '2026-11-26T00:00:00Z',
          updated_at: '2026-11-26T00:00:00Z',
        },
      ],
      participant_registrations: { completed_at: '2026-11-27T00:00:00Z' },
      participants: { id: 'participant-phase7' },
      legal_documents: [
        { document_type: 'terms', version: 'terms-v1' },
        { document_type: 'privacy', version: 'privacy-v1' },
        { document_type: 'guardian_consent', version: 'guardian-v1' },
      ],
      applications: mocks.applications,
    };
    const result = { data: dataByTable[table], error: null };
    const builder: Record<string, unknown> = {};
    builder.select = () => builder;
    builder.eq = () => builder;
    builder.order = () => builder;
    builder.maybeSingle = async () => result;
    builder.then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
      Promise.resolve({
        ...result,
        data: table === 'applications' ? mocks.applications : result.data,
      }).then(resolve, reject);
    return builder;
  }

  return {
    supabase: {
      from: (table: string) => makeQuery(table),
      rpc: mocks.rpc,
    },
  };
});

function StateProbe({ label }: { label: string }) {
  const { applications, registerForCompetition, cancelApplication } = useCompetitionRegistration();
  const active = applications.find((application) => application.status !== 'cancelled');
  return (
    <section>
      <span data-testid={label}>{active?.status ?? 'none'}</span>
      <button type="button" onClick={() => void registerForCompetition('competition-phase7')}>
        register-{label}
      </button>
      <button type="button" onClick={() => active && void cancelApplication(active.id)}>
        cancel-{label}
      </button>
    </section>
  );
}

describe('shared competition application state', () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    mocks.applications = [];
    mocks.rpc.mockReset();
    mocks.rpc.mockImplementation(async (name: string) => {
      const timestamp = '2026-11-28T12:00:00Z';
      const existing = mocks.applications[0];
      const next: CompetitionApplication =
        name === 'register_for_competition'
          ? {
              id: 'application-phase7',
              participant_id: 'participant-phase7',
              competition_id: 'competition-phase7',
              status: 'registered',
              created_at: timestamp,
              updated_at: timestamp,
              cancelled_at: null,
              last_registered_at: timestamp,
            }
          : {
              ...(existing as CompetitionApplication),
              status: 'cancelled',
              updated_at: timestamp,
              cancelled_at: timestamp,
            };
      mocks.applications = [next as unknown as Record<string, unknown>];
      return { data: next, error: null };
    });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it('keeps homepage and profile consumers synchronized after registration and cancellation', async () => {
    await act(async () => {
      root.render(
        <CompetitionRegistrationProvider>
          <StateProbe label="homepage" />
          <StateProbe label="profile" />
        </CompetitionRegistrationProvider>,
      );
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(container.querySelector('[data-testid="homepage"]')?.textContent).toBe('none');
    expect(container.querySelector('[data-testid="profile"]')?.textContent).toBe('none');

    const registerButton = Array.from(container.querySelectorAll('button')).find(
      (button) => button.textContent === 'register-homepage',
    );
    await act(async () => {
      registerButton?.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(container.querySelector('[data-testid="homepage"]')?.textContent).toBe('registered');
    expect(container.querySelector('[data-testid="profile"]')?.textContent).toBe('registered');

    const cancelButton = Array.from(container.querySelectorAll('button')).find(
      (button) => button.textContent === 'cancel-profile',
    );
    await act(async () => {
      cancelButton?.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.querySelector('[data-testid="homepage"]')?.textContent).toBe('none');
    expect(container.querySelector('[data-testid="profile"]')?.textContent).toBe('none');
  });
});
