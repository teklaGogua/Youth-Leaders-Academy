import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { z } from 'zod';
import { useAuth } from '../auth/AuthProvider';
import { supabase } from '../../lib/supabase';
import type { ParticipantRegistration } from '../../lib/database.types';
import type {
  CompetitionApplication,
  CompetitionRecord,
  LegalVersionMap,
} from './competition.types';

type CompetitionRegistrationContextValue = {
  competitions: CompetitionRecord[];
  applications: CompetitionApplication[];
  registration: ParticipantRegistration | null;
  legalVersions: LegalVersionMap;
  loading: boolean;
  loadError: string;
  refresh: () => Promise<void>;
  registerForCompetition: (competitionId: string) => Promise<CompetitionApplication>;
  cancelApplication: (applicationId: string) => Promise<CompetitionApplication>;
};

const applicationSchema = z.object({
  id: z.string(),
  participant_id: z.string(),
  competition_id: z.string(),
  status: z.enum(['registered', 'pending', 'approved', 'rejected', 'cancelled']),
  created_at: z.string(),
  updated_at: z.string(),
  cancelled_at: z.string().nullable(),
  last_registered_at: z.string().nullable(),
});

const CompetitionRegistrationContext = createContext<CompetitionRegistrationContextValue | null>(
  null,
);

export function getCompetitionErrorMessage(error: unknown): string {
  let message = '';
  if (error instanceof Error) {
    message = error.message;
  } else if (typeof error === 'object' && error !== null && 'message' in error) {
    message = String(error.message);
  }

  const normalized = message.toLowerCase();
  if (normalized.includes('incomplete')) {
    return 'კონკურსზე რეგისტრაციამდე დაასრულეთ მონაწილის რეგისტრაცია.';
  }
  if (normalized.includes('guardian consent')) {
    return 'მშობლის თანხმობა საჭიროებს განახლებას. გადადით პროფილში და ხელახლა დაადასტურეთ თანხმობა.';
  }
  if (normalized.includes('registration period') || normalized.includes('not published')) {
    return 'კონკურსზე რეგისტრაციის ვადა დასრულებულია ან რეგისტრაცია მიუწვდომელია.';
  }
  if (normalized.includes('free competitions')) {
    return 'ამ ეტაპზე რეგისტრაცია ხელმისაწვდომია მხოლოდ უფასო კონკურსებზე.';
  }
  if (normalized.includes('application not found')) {
    return 'განაცხადი ვერ მოიძებნა. განაახლეთ გვერდი და სცადეთ ხელახლა.';
  }
  return 'მოთხოვნის შესრულება ვერ მოხერხდა. შეამოწმეთ კავშირი და სცადეთ ხელახლა.';
}

export function CompetitionRegistrationProvider({ children }: { children: ReactNode }) {
  const { user, role, loading: authLoading } = useAuth();
  const [competitions, setCompetitions] = useState<CompetitionRecord[]>([]);
  const [applications, setApplications] = useState<CompetitionApplication[]>([]);
  const [registration, setRegistration] = useState<ParticipantRegistration | null>(null);
  const [legalVersions, setLegalVersions] = useState<LegalVersionMap>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const revision = useRef(0);
  const userId = user?.id;

  const refresh = useCallback(async () => {
    if (authLoading) return;
    const currentRevision = ++revision.current;
    if (!supabase) {
      setCompetitions([]);
      setApplications([]);
      setRegistration(null);
      setLegalVersions({});
      setLoadError('');
      setLoading(false);
      return;
    }

    setLoading(true);
    setLoadError('');
    try {
      const { data: competitionRows, error: competitionsError } = await supabase
        .from('competitions')
        .select('*')
        .order('created_at', { ascending: false });
      if (competitionsError) throw competitionsError;
      if (currentRevision !== revision.current) return;
      setCompetitions(competitionRows ?? []);

      if (!userId || role !== 'participant') {
        setApplications([]);
        setRegistration(null);
        setLegalVersions({});
        return;
      }

      const [registrationResult, participantResult, legalResult] = await Promise.all([
        supabase.from('participant_registrations').select('*').maybeSingle(),
        supabase.from('participants').select('id').eq('user_id', userId).maybeSingle(),
        supabase.from('legal_documents').select('document_type,version').eq('is_current', true),
      ]);
      if (registrationResult.error) throw registrationResult.error;
      if (participantResult.error) throw participantResult.error;
      if (legalResult.error) throw legalResult.error;
      if (currentRevision !== revision.current) return;

      setRegistration(registrationResult.data);
      setLegalVersions(
        Object.fromEntries(
          (legalResult.data ?? []).map((document) => [document.document_type, document.version]),
        ),
      );

      if (!participantResult.data) {
        setApplications([]);
        return;
      }

      const { data: applicationRows, error: applicationsError } = await supabase
        .from('applications')
        .select('*')
        .eq('participant_id', participantResult.data.id)
        .order('created_at', { ascending: false });
      if (applicationsError) throw applicationsError;
      if (currentRevision !== revision.current) return;
      setApplications(applicationRows ?? []);
    } catch (error) {
      if (currentRevision === revision.current) {
        setLoadError(getCompetitionErrorMessage(error));
      }
    } finally {
      if (currentRevision === revision.current) setLoading(false);
    }
  }, [authLoading, role, userId]);

  useEffect(() => {
    void refresh();
    const refreshOnFocus = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    window.addEventListener('focus', refreshOnFocus);
    document.addEventListener('visibilitychange', refreshOnFocus);
    return () => {
      revision.current += 1;
      window.removeEventListener('focus', refreshOnFocus);
      document.removeEventListener('visibilitychange', refreshOnFocus);
    };
  }, [refresh]);

  const registerForCompetition = useCallback(
    async (competitionId: string) => {
      if (!supabase) throw new Error('Supabase is not configured');
      const { data, error } = await supabase.rpc('register_for_competition', {
        p_competition_id: competitionId,
      });
      if (error) throw new Error(getCompetitionErrorMessage(error));
      const parsed = applicationSchema.safeParse(data);
      if (!parsed.success) throw new Error('განაცხადის პასუხის ფორმატი არასწორია.');
      setApplications((current) => [
        parsed.data,
        ...current.filter(
          (application) =>
            application.id !== parsed.data.id &&
            !(
              application.participant_id === parsed.data.participant_id &&
              application.competition_id === parsed.data.competition_id
            ),
        ),
      ]);
      await refresh();
      return parsed.data;
    },
    [refresh],
  );

  const cancelApplication = useCallback(
    async (applicationId: string) => {
      if (!supabase) throw new Error('Supabase is not configured');
      const { data, error } = await supabase.rpc('cancel_competition_registration', {
        p_application_id: applicationId,
      });
      if (error) throw new Error(getCompetitionErrorMessage(error));
      const parsed = applicationSchema.safeParse(data);
      if (!parsed.success) throw new Error('განაცხადის პასუხის ფორმატი არასწორია.');
      setApplications((current) =>
        current.map((application) =>
          application.id === parsed.data.id ? parsed.data : application,
        ),
      );
      await refresh();
      return parsed.data;
    },
    [refresh],
  );

  const value = useMemo(
    () => ({
      competitions,
      applications,
      registration,
      legalVersions,
      loading,
      loadError,
      refresh,
      registerForCompetition,
      cancelApplication,
    }),
    [
      competitions,
      applications,
      registration,
      legalVersions,
      loading,
      loadError,
      refresh,
      registerForCompetition,
      cancelApplication,
    ],
  );

  return (
    <CompetitionRegistrationContext.Provider value={value}>
      {children}
    </CompetitionRegistrationContext.Provider>
  );
}

export function useCompetitionRegistration(): CompetitionRegistrationContextValue {
  const context = useContext(CompetitionRegistrationContext);
  if (!context) {
    throw new Error(
      'useCompetitionRegistration must be used inside CompetitionRegistrationProvider',
    );
  }
  return context;
}
