import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import type { Json, LegalDocument, ParticipantRegistration } from '../../lib/database.types';
import { supabase } from '../../lib/supabase';
import {
  educationSchema,
  emptyRegistrationForm,
  guardianSchema,
  legalAgreementsSchema,
  personalInformationSchema,
  type RegistrationFormValues,
} from './registration.schemas';
import styles from './RegistrationPage.module.scss';
import { useAuth } from '../auth/AuthProvider';
import { registrationSchema } from '../auth/auth.schemas';
import { watchAccountConfirmation } from '../auth/account-confirmation';
import { getGeorgianAuthError } from '../auth/auth.errors';
import { getNextRegistrationStep } from './registration.progress';
import {
  guardianDecisionRecorded,
  SAME_GUARDIAN_EMAIL_MESSAGE,
  isSameGuardianEmail,
  getGuardianDocumentVersions,
  saveGuardianBeforeVerification,
} from './guardian-verification';

import { useVerificationRefresh } from './verification-refresh';

const steps = ['პირადი ინფორმაცია', 'განათლება', 'მშობელი / მეურვე', 'სამართლებრივი შეთანხმებები'];

function Field({
  name,
  label,
  value,
  onChange,
  type = 'text',
  multiline = false,
}: {
  name: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  multiline?: boolean;
}) {
  return (
    <label className={styles.field}>
      <span>{label}</span>
      {multiline ? (
        <textarea
          name={name}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          rows={4}
          required
        />
      ) : (
        <input
          name={name}
          type={type}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          required
        />
      )}
    </label>
  );
}

function Checkbox({
  checked,
  onChange,
  children,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  children: ReactNode;
}) {
  return (
    <label className={styles.checkbox}>
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>{children}</span>
    </label>
  );
}

function mapRegistration(row: ParticipantRegistration): RegistrationFormValues {
  return {
    firstName: row.first_name ?? '',
    lastName: row.last_name ?? '',
    age: row.age?.toString() ?? '',
    biography: row.biography ?? '',
    school: row.school ?? '',
    grade: row.grade ?? '',
    teacherName: row.teacher_name ?? '',
    guardianFullName: row.guardian_full_name ?? '',
    guardianPhone: row.guardian_phone ?? '',
    guardianEmail: row.guardian_email ?? '',
    termsAccepted: Boolean(row.terms_accepted_at),
    privacyAccepted: Boolean(row.privacy_accepted_at),
  };
}

export function RegistrationPage() {
  const navigate = useNavigate();
  const { user, role, loading: authLoading, profileError, configured, signUp, signOut } = useAuth();
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [accountFirstName, setAccountFirstName] = useState('');
  const [accountLastName, setAccountLastName] = useState('');
  const [accountEmail, setAccountEmail] = useState('');
  const [accountPassword, setAccountPassword] = useState('');
  const [accountPasswordConfirmation, setAccountPasswordConfirmation] = useState('');
  const [accountMessage, setAccountMessage] = useState('');
  const [accountError, setAccountError] = useState('');
  const [accountSubmitting, setAccountSubmitting] = useState(false);
  const [form, setForm] = useState<RegistrationFormValues>(emptyRegistrationForm);
  const [registration, setRegistration] = useState<ParticipantRegistration | null>(null);
  const [documents, setDocuments] = useState<LegalDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [guardianRequest, setGuardianRequest] = useState<number | null>(null);
  const [awaitingAccount, setAwaitingAccount] = useState(() => {
    try {
      return sessionStorage.getItem('registration-awaiting-email') === '1';
    } catch {
      return false;
    }
  });
  const pendingCredentials = useRef<{ email: string; password: string } | null>(null);
  const [confirmationStarted, setConfirmationStarted] = useState<number | null>(null);
  const [resendUntil, setResendUntil] = useState(0);
  const [resendRemaining, setResendRemaining] = useState(0);
  const [resending, setResending] = useState(false);
  const resendInFlight = useRef(false);
  const userId = user?.id;
  const accountReady = Boolean(userId && role && !authLoading && !profileError);

  useEffect(() => {
    if (!accountReady) return;
    pendingCredentials.current = null;
    setConfirmationStarted(null);
    try {
      sessionStorage.removeItem('registration-awaiting-email');
    } catch {
      // Storage may be unavailable in private browsers.
    }
    setAwaitingAccount(false);
  }, [accountReady]);

  useEffect(() => {
    if (!awaitingAccount || userId || confirmationStarted === null || !supabase) return;
    const client = supabase;
    return watchAccountConfirmation(
      async () => {
        const credentials = pendingCredentials.current;
        if (!credentials) return 'stop';
        const { error } = await client.auth.signInWithPassword(credentials);
        if (!error) return 'stop';
        if (error.code === 'email_not_confirmed') return 'wait';
        if (error.status === 0 || (error.status ?? 0) >= 500) return 'wait';
        return 'stop';
      },
      () => {
        pendingCredentials.current = null;
        setConfirmationStarted(null);
      },
      confirmationStarted,
    );
  }, [awaitingAccount, userId, confirmationStarted]);

  useEffect(() => {
    return () => {
      pendingCredentials.current = null;
    };
  }, []);

  useEffect(() => {
    const update = () => {
      setResendRemaining(Math.max(0, Math.ceil((resendUntil - Date.now()) / 1000)));
    };
    update();
    if (!resendUntil) return;
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [resendUntil]);

  async function resendAccountConfirmation() {
    if (!supabase || resendInFlight.current || Date.now() < resendUntil) return;
    const email = accountEmail.trim();
    if (!email) return;
    resendInFlight.current = true;
    setResending(true);
    setAccountError('');
    try {
      const { error: resendError } = await supabase.auth.resend({
        type: 'signup',
        email,
        options: { emailRedirectTo: window.location.origin + '/auth/callback' },
      });
      if (resendError) throw resendError;
      setAccountMessage('თუ დადასტურება საჭიროა, ახალი ბმული გამოიგზავნება ელფოსტაზე.');
    } catch (resendError) {
      setAccountError(getGeorgianAuthError(resendError, 'register'));
    } finally {
      setResendUntil(Date.now() + 60_000);
      resendInFlight.current = false;
      setResending(false);
    }
  }

  async function refreshRegistration() {
    if (!supabase) return;
    const { data, error: loadError } = await supabase
      .from('participant_registrations')
      .select('*')
      .eq('user_id', userId ?? '')
      .maybeSingle();
    if (loadError) {
      setError('რეგისტრაციის მონაცემების განახლება ვერ მოხერხდა.');
      return;
    }
    if (data) {
      setRegistration(data);
      setStep(getNextRegistrationStep(data));
    }
  }

  useEffect(() => {
    let active = true;
    async function load() {
      setRegistration(null);
      setGuardianRequest(null);
      if (!userId || !supabase) {
        setForm(emptyRegistrationForm);
        setLoading(false);
        return;
      }
      setLoading(true);
      const [registrationResult, documentsResult] = await Promise.all([
        supabase.from('participant_registrations').select('*').eq('user_id', userId).maybeSingle(),
        supabase.from('legal_documents').select('*').eq('is_current', true).order('document_type'),
      ]);
      if (!active) return;
      if (registrationResult.error || documentsResult.error) {
        setError('რეგისტრაციის მონაცემების ჩატვირთვა ვერ მოხერხდა.');
      } else {
        if (registrationResult.data) {
          setRegistration(registrationResult.data);
          setForm(mapRegistration(registrationResult.data));
          setStep(getNextRegistrationStep(registrationResult.data));
        } else {
          const fullName = String(user?.user_metadata.full_name ?? '')
            .trim()
            .split(/\s+/);
          setForm({
            ...emptyRegistrationForm,
            firstName: fullName[0] ?? '',
            lastName: fullName.slice(1).join(' '),
          });
          setStep(1);
        }
        setDocuments(documentsResult.data ?? []);
      }
      setLoading(false);
    }
    void load();
    return () => {
      active = false;
    };
    // Reload form values only when the authenticated identity changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  const terms = useMemo(
    () => documents.find((document) => document.document_type === 'terms'),
    [documents],
  );
  const privacy = useMemo(
    () => documents.find((document) => document.document_type === 'privacy'),
    [documents],
  );
  const legalDocumentsAvailable = Boolean(terms && privacy);
  const guardianDetailsSaved = Boolean(
    registration?.step_3_completed_at &&
      registration.guardian_full_name === form.guardianFullName.trim() &&
      registration.guardian_phone === form.guardianPhone.trim() &&
      registration.guardian_email === form.guardianEmail.trim().toLowerCase(),
  );

  useVerificationRefresh(
    Boolean(userId && registration && !loading && !saving),
    guardianRequest !== null,
    guardianRequest,
    async (signal) => {
      if (!supabase || !userId) return true;
      const { data, error: refreshError } = await supabase
        .from('participant_registrations')
        .select('*')
        .eq('user_id', userId)
        .abortSignal(signal)
        .maybeSingle();
      if (signal.aborted || refreshError || !data) return false;
      setRegistration(data);
      const decided = guardianDecisionRecorded(data, guardianRequest ?? 0);
      if (decided && guardianRequest !== null) setGuardianRequest(null);
      if (
        step === 3 &&
        data.guardian_full_name === form.guardianFullName.trim() &&
        data.guardian_phone === form.guardianPhone.trim() &&
        data.guardian_email === form.guardianEmail.trim().toLowerCase() &&
        getNextRegistrationStep(data) === 4
      ) {
        setStep(4);
      }
      return decided;
    },
  );

  function update<K extends keyof RegistrationFormValues>(
    key: K,
    value: RegistrationFormValues[K],
  ) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function saveStep(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setMessage('');
    if (!supabase) {
      setError('სისტემასთან კავშირი ამჟამად მიუწვდომელია.');
      return;
    }

    const schema =
      step === 1
        ? personalInformationSchema
        : step === 2
          ? educationSchema
          : step === 3
            ? guardianSchema
            : legalAgreementsSchema;
    const result = schema.safeParse(form);
    if (!result.success) {
      setError(result.error.issues[0]?.message ?? 'შეამოწმეთ შეყვანილი ინფორმაცია.');
      return;
    }

    if (step === 3 && isSameGuardianEmail(form.guardianEmail, user?.email)) {
      setError(SAME_GUARDIAN_EMAIL_MESSAGE);
      return;
    }

    let payload: Json;
    if (step === 1) {
      payload = {
        firstName: form.firstName,
        lastName: form.lastName,
        age: Number(form.age),
        biography: form.biography,
      };
    } else if (step === 2) {
      payload = { school: form.school, grade: form.grade, teacherName: form.teacherName };
    } else if (step === 3) {
      payload = {
        guardianFullName: form.guardianFullName,
        guardianPhone: form.guardianPhone,
        guardianEmail: form.guardianEmail,
      };
    } else {
      if (!terms || !privacy) {
        setError('სამართლებრივი დოკუმენტები ამჟამად მიუწვდომელია.');
        return;
      }
      payload = {
        termsAccepted: form.termsAccepted,
        privacyAccepted: form.privacyAccepted,
        termsVersion: terms.version,
        privacyVersion: privacy.version,
      };
    }

    setSaving(true);
    try {
      const { error: saveError } = await supabase.rpc('save_participant_registration_step', {
        p_step: step,
        p_payload: payload,
      });
      if (saveError) throw saveError;

      if (step < 3) {
        setStep((step + 1) as 1 | 2 | 3 | 4);
        await refreshRegistration();
        return;
      }
      await refreshRegistration();
      if (step === 3) {
        setMessage(
          'მონაცემები შენახულია. მშობელს/მეურვეს გაეგზავნება ერთი ბმული, სადაც შეძლებს ელფოსტის დადასტურებას და თანხმობის ან უარის გამოხატვას.',
        );
        return;
      }

      const { data: saved } = await supabase
        .from('participant_registrations')
        .select('*')
        .maybeSingle();
      if (
        saved?.parental_consent_at &&
        terms &&
        privacy &&
        saved.parental_consent_terms_version === terms.version &&
        saved.parental_consent_privacy_version === privacy.version
      ) {
        const { error: completeError } = await supabase.rpc('complete_participant_registration');
        if (completeError) throw completeError;
        navigate('/', { replace: true });
      } else {
        setMessage(
          'თქვენი შეთანხმებები შენახულია. რეგისტრაციის დასასრულებლად საჭიროა მშობლის/მეურვის თანხმობა ერთი ელფოსტის ბმულიდან.',
        );
      }
    } catch (saveError) {
      setError(
        saveError instanceof Error ? saveError.message : 'მონაცემების შენახვა ვერ მოხერხდა.',
      );
    } finally {
      setSaving(false);
    }
  }

  async function sendGuardianEmail() {
    const client = supabase;
    if (!client || !user) return;
    setError('');
    setMessage('');
    setSaving(true);
    const requestedAt = Date.now();
    const result = await saveGuardianBeforeVerification(form, {
      participantId: user.id,
      participantEmail: user.email,
      saveGuardian: async (guardian) => {
        const { error: saveError } = await client.rpc('save_participant_registration_step', {
          p_step: 3,
          p_payload: guardian,
        });
        return { error: saveError?.message ?? null };
      },
      loadRegistration: async () => {
        const { data, error: loadError } = await client
          .from('participant_registrations')
          .select(
            'user_id, guardian_full_name, guardian_phone, guardian_email, step_3_completed_at',
          )
          .eq('user_id', user.id)
          .maybeSingle();
        return { data, error: loadError?.message ?? null };
      },
      requestVerification: async (identifiers) => {
        const { error: requestError } = await client.functions.invoke('guardian-verification', {
          body: { action: 'send', ...identifiers },
        });
        return { error: requestError?.message ?? null };
      },
    });
    if (result.status === 'sent' || result.status === 'request_failed') await refreshRegistration();
    if (result.status === 'sent') {
      setGuardianRequest(requestedAt);
      setMessage(
        'მშობლის/მეურვის ელფოსტაზე გაიგზავნა ერთი ბმული ელფოსტის დასადასტურებლად და თანხმობის ან უარის გამოსახატავად.',
      );
    } else if (result.status === 'invalid') {
      setError(result.message);
    } else if (result.status === 'save_failed') {
      setError(
        'მშობლის/მეურვის მონაცემების შენახვა ვერ მოხერხდა. გადაამოწმეთ ველები და სცადეთ ხელახლა.',
      );
    } else if (result.status === 'read_failed' || result.status === 'saved_record_mismatch') {
      setError(
        'შენახული მშობლის/მეურვის მონაცემების დადასტურება ვერ მოხერხდა. ხელახლა სცადეთ შენახვა.',
      );
    } else {
      setError('დადასტურების წერილის გაგზავნა ვერ მოხერხდა. სცადეთ მოგვიანებით.');
    }
    setSaving(false);
  }

  async function leaveUnavailableProfile() {
    try {
      await signOut();
      navigate('/registration', { replace: true });
    } catch {
      setAccountError('სესიიდან გამოსვლა ვერ მოხერხდა. სცადეთ ხელახლა.');
    }
  }

  async function createAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAccountError('');
    setAccountMessage('');
    const result = registrationSchema.safeParse({
      firstName: accountFirstName,
      lastName: accountLastName,
      email: accountEmail,
      password: accountPassword,
      passwordConfirmation: accountPasswordConfirmation,
    });
    if (!result.success) {
      setAccountError(result.error.issues[0]?.message ?? 'შეამოწმეთ შეყვანილი ინფორმაცია.');
      return;
    }
    setAccountSubmitting(true);
    try {
      const requiresConfirmation = await signUp(
        result.data.firstName + ' ' + result.data.lastName,
        result.data.email,
        result.data.password,
      );
      setAccountMessage(
        requiresConfirmation
          ? 'თუ ამ ელფოსტის დადასტურება საჭიროა, მიიღებთ დადასტურების წერილს. ' +
              'თუ ანგარიში უკვე გაქვთ, შედით ან აღადგინეთ პაროლი.'
          : 'ანგარიში შეიქმნა. რეგისტრაციის გვერდზე გადამისამართება…',
      );
      if (requiresConfirmation) {
        pendingCredentials.current = {
          email: result.data.email,
          password: result.data.password,
        };
        setConfirmationStarted(Date.now());
        setResendUntil(Date.now() + 60_000);
      }
      setAccountPassword('');
      setAccountPasswordConfirmation('');
      setAwaitingAccount(requiresConfirmation);
      if (requiresConfirmation) {
        try {
          sessionStorage.setItem('registration-awaiting-email', '1');
        } catch {
          // The in-memory continuation still works when storage is blocked.
        }
      }
      if (!requiresConfirmation) navigate('/registration', { replace: true });
    } catch (createError) {
      setAccountError(
        createError instanceof Error
          ? createError.message
          : 'ანგარიშის შექმნა ვერ მოხერხდა. სცადეთ ხელახლა.',
      );
    } finally {
      setAccountSubmitting(false);
    }
  }

  if (authLoading) return <p role="status">მონაცემები იტვირთება…</p>;
  if (!user && awaitingAccount) {
    return (
      <main className={styles.page}>
        <section className={styles.card}>
          <h1>დაადასტურეთ ელფოსტა</h1>
          {accountMessage && <p role="status">{accountMessage}</p>}
          <p className={styles.hint}>
            {confirmationStarted !== null
              ? 'დადასტურების შემდეგ რეგისტრაცია ავტომატურად გაგრძელდება. დატოვეთ გვერდი ღია.'
              : 'თუ ავტომატური გაგრძელება ვერ მოხერხდა, შედით თქვენს ანგარიშში.'}
          </p>
          {confirmationStarted === null && (
            <Field
              name="resendEmail"
              label="ელფოსტა"
              type="email"
              value={accountEmail}
              onChange={setAccountEmail}
            />
          )}
          {accountError && (
            <p className={styles.error} role="alert">
              {accountError}
            </p>
          )}
          <div className={styles.confirmationActions}>
            <button
              type="button"
              className={styles.secondary}
              disabled={!configured || !accountEmail.trim() || resending || resendRemaining > 0}
              onClick={() => void resendAccountConfirmation()}
            >
              {resending
                ? 'იგზავნება…'
                : resendRemaining > 0
                  ? `ხელახლა გაგზავნა ${resendRemaining} წმ-ში`
                  : 'დადასტურების წერილის ხელახლა გაგზავნა'}
            </button>
            <Link className={styles.primary} to="/login?resume=registration">
              შესვლა და რეგისტრაციის გაგრძელება
            </Link>
            <button
              type="button"
              className={styles.secondary}
              onClick={() => {
                try {
                  sessionStorage.removeItem('registration-awaiting-email');
                } catch {
                  // Storage is optional.
                }
                pendingCredentials.current = null;
                setConfirmationStarted(null);
                setAwaitingAccount(false);
              }}
            >
              სხვა ანგარიშის შექმნა
            </button>
            <Link className={styles.recoveryLink} to="/forgot-password">
              დაგავიწყდათ პაროლი?
            </Link>
          </div>
        </section>
      </main>
    );
  }
  if (!user) {
    return (
      <main className={styles.page}>
        <section className={styles.card}>
          <p className={styles.eyebrow}>Youth Leaders Academy · რეგისტრაცია</p>
          <h1>ანგარიშის შექმნა</h1>
          <p className={styles.hint}>
            შექმენით ანგარიში. ელფოსტის დადასტურების შემდეგ ამავე გვერდზე გააგრძელებთ მონაწილის
            რეგისტრაციას.
          </p>
          {!configured && (
            <p className={styles.error} role="alert">
              სისტემა ჯერ არ არის დაკავშირებული Supabase პროექტთან.
            </p>
          )}
          <form onSubmit={(event) => void createAccount(event)}>
            <Field
              name="firstName"
              label="სახელი"
              value={accountFirstName}
              onChange={setAccountFirstName}
            />
            <Field
              name="lastName"
              label="გვარი"
              value={accountLastName}
              onChange={setAccountLastName}
            />
            <Field
              name="email"
              label="ელფოსტა"
              type="email"
              value={accountEmail}
              onChange={setAccountEmail}
            />
            <Field
              name="password"
              label="პაროლი"
              type="password"
              value={accountPassword}
              onChange={setAccountPassword}
            />
            <Field
              name="passwordConfirmation"
              label="გაიმეორეთ პაროლი"
              type="password"
              value={accountPasswordConfirmation}
              onChange={setAccountPasswordConfirmation}
            />
            {accountError && (
              <p className={styles.error} role="alert">
                {accountError}
              </p>
            )}
            {accountMessage && (
              <p className={styles.success} role="status">
                {accountMessage}
              </p>
            )}
            <div className={styles.actions}>
              <button
                className={styles.primary}
                type="submit"
                disabled={!configured || accountSubmitting}
              >
                {accountSubmitting ? 'მიმდინარეობს რეგისტრაცია…' : 'ანგარიშის შექმნა'}
              </button>
              <Link className={styles.secondary} to="/login">
                უკვე გაქვთ ანგარიში? შესვლა
              </Link>
            </div>
          </form>
        </section>
      </main>
    );
  }
  if (!configured) return <p role="alert">სისტემა ჯერ არ არის დაკავშირებული Supabase პროექტთან.</p>;
  if (role === 'administrator') return <Navigate to="/admin" replace />;
  if (profileError || !role) {
    return (
      <main className={styles.page}>
        <section className={styles.card}>
          <p className={styles.eyebrow}>Youth Leaders Academy · ანგარიშის აღდგენა</p>
          <h1>პროფილის აღდგენა საჭიროა</h1>
          <p className={styles.hint} role="alert">
            ეს ანგარიში ავტორიზებულია, მაგრამ მისი მომხმარებლის პროფილი ვერ მოიძებნა ან დროებით
            მიუწვდომელია. უსაფრთხოების მიზნით სისტემას არ შეუძლია როლის გამოცნობა ან ახალი პროფილის
            ავტომატურად შექმნა. რეგისტრაციის გასაგრძელებლად გამოდით ამ სესიიდან და სცადეთ სხვა
            ანგარიში, ან დაუკავშირდით მხარდაჭერას არსებული ანგარიშის აღსადგენად.
          </p>
          {accountError && (
            <p className={styles.error} role="alert">
              {accountError}
            </p>
          )}
          <div className={styles.actions}>
            <button
              className={styles.primary}
              type="button"
              onClick={() => void leaveUnavailableProfile()}
            >
              სესიიდან გამოსვლა
            </button>
            <Link className={styles.secondary} to="/login">
              შესვლის გვერდი
            </Link>
          </div>
        </section>
      </main>
    );
  }
  if (!supabase) return <p role="alert">სისტემასთან კავშირი ამჟამად მიუწვდომელია.</p>;
  if (loading) return <p role="status">რეგისტრაციის მონაცემები იტვირთება…</p>;
  if (registration?.completed_at) return <Navigate to="/" replace />;

  return (
    <main className={styles.page}>
      <section className={styles.card}>
        <p className={styles.eyebrow}>რეგისტრაცია · ნაბიჯი {step} / 4</p>
        <h1>{steps[step - 1]}</h1>
        <div className={styles.progress} aria-label="რეგისტრაციის პროგრესი">
          {steps.map((label, index) => (
            <span key={label} className={index + 1 <= step ? styles.active : ''} />
          ))}
        </div>

        <form onSubmit={(event) => void saveStep(event)}>
          {step === 1 && (
            <>
              <Field
                name="firstName"
                label="სახელი"
                value={form.firstName}
                onChange={(value) => update('firstName', value)}
              />
              <Field
                name="lastName"
                label="გვარი"
                value={form.lastName}
                onChange={(value) => update('lastName', value)}
              />
              <Field
                name="age"
                label="ასაკი"
                type="number"
                value={form.age}
                onChange={(value) => update('age', value)}
              />
              <Field
                name="biography"
                label="მოკლე ბიოგრაფია"
                multiline
                value={form.biography}
                onChange={(value) => update('biography', value)}
              />
            </>
          )}
          {step === 2 && (
            <>
              <Field
                name="school"
                label="სკოლა"
                value={form.school}
                onChange={(value) => update('school', value)}
              />
              <Field
                name="grade"
                label="კლასი"
                value={form.grade}
                onChange={(value) => update('grade', value)}
              />
              <Field
                name="teacherName"
                label="მასწავლებლის სახელი და გვარი"
                value={form.teacherName}
                onChange={(value) => update('teacherName', value)}
              />
            </>
          )}
          {step === 3 && (
            <>
              <p className={styles.hint}>
                მშობლის ან მეურვის მითითება სავალდებულოა ყველა მონაწილისთვის, ასაკის მიუხედავად.
              </p>
              <Field
                name="guardianFullName"
                label="მშობლის / მეურვის სრული სახელი"
                value={form.guardianFullName}
                onChange={(value) => update('guardianFullName', value)}
              />
              <Field
                name="guardianPhone"
                label="ტელეფონის ნომერი"
                type="tel"
                value={form.guardianPhone}
                onChange={(value) => update('guardianPhone', value)}
              />
              <Field
                name="guardianEmail"
                label="ელფოსტა"
                type="email"
                value={form.guardianEmail}
                onChange={(value) => update('guardianEmail', value)}
              />
              {registration?.guardian_verified_at ? (
                <p className={styles.success}>
                  {registration.parental_consent_at
                    ? 'მშობლის/მეურვის თანხმობა მიღებულია.'
                    : registration.parental_consent_rejected_at
                      ? 'მშობელმა/მეურვემ უარი განაცხადა. საჭიროების შემთხვევაში შეგიძლიათ ხელახლა გაუგზავნოთ გადაწყვეტილების ბმული.'
                      : 'მშობლის ელფოსტა დადასტურებულია; საჭიროა მისი მკაფიო თანხმობა ან უარი ელფოსტაზე გაგზავნილი ბმულიდან.'}
                </p>
              ) : null}
            </>
          )}
          {step === 4 && (
            <>
              <p className={styles.hint}>
                მშობლის/მეურვის თანხმობა გაიცემა ერთი ბმულიდან, რომელიც ელფოსტაზე იგზავნება. ამ
                ნაბიჯზე თქვენ ეთანხმებით Terms and Conditions-სა და Privacy Policy-ს.
              </p>
              {[terms, privacy].map(
                (document) =>
                  document && (
                    <article className={styles.document} key={document.document_type}>
                      <h2>{document.title}</h2>
                      <p className={styles.version}>ვერსია: {document.version}</p>
                      {!document.approved_at && (
                        <p className={styles.warning}>
                          ორგანიზაციის მიერ ჯერ არ არის დამტკიცებული — დროებითი placeholder.
                        </p>
                      )}
                      <p>{document.content}</p>
                    </article>
                  ),
              )}
              <Checkbox
                checked={form.termsAccepted}
                onChange={(value) => update('termsAccepted', value)}
              >
                ვადასტურებ Terms and Conditions-ის გაცნობას და ვეთანხმები მითითებულ ვერსიას.
              </Checkbox>
              <Checkbox
                checked={form.privacyAccepted}
                onChange={(value) => update('privacyAccepted', value)}
              >
                ვადასტურებ Privacy Policy-ის გაცნობას და ვეთანხმები მითითებულ ვერსიას.
              </Checkbox>
              {registration?.parental_consent_at ? (
                <p className={styles.success}>მშობლის/მეურვის თანხმობა მიღებულია.</p>
              ) : (
                <p className={styles.warning}>
                  მშობლის/მეურვის პასუხი ჯერ არ მიუღია. რეგისტრაცია დასრულდება თანხმობის მიღების
                  შემდეგ.
                </p>
              )}
              {!terms?.approved_at || !privacy?.approved_at ? (
                <p className={styles.warning}>
                  სამართლებრივი დოკუმენტები დროებითი placeholder-ებია (ვერსია 0.1-placeholder) და
                  ორგანიზაციის მიერ ჯერ არ არის დამტკიცებული. დემო რეგისტრაცია ხელმისაწვდომია;
                  წარმოებაში გამოყენებამდე საჭიროა დამტკიცებული ტექსტები.
                </p>
              ) : null}
            </>
          )}
          {error && (
            <p className={styles.error} role="alert">
              {error}
            </p>
          )}
          {message && (
            <p className={styles.success} role="status">
              {message}
            </p>
          )}
          {step === 3 && (
            <button
              className={styles.secondary}
              type="button"
              onClick={() => void sendGuardianEmail()}
              disabled={
                saving ||
                (Boolean(registration?.guardian_verified_at && registration?.parental_consent_at) &&
                  guardianDetailsSaved)
              }
            >
              {saving
                ? 'იგზავნება…'
                : 'მშობლისთვის დადასტურებისა და თანხმობის ბმულის გაგზავნა / ხელახლა გაგზავნა'}
            </button>
          )}
          <div className={styles.actions}>
            {step > 1 && (
              <button
                className={styles.secondary}
                type="button"
                onClick={() => setStep((step - 1) as 1 | 2 | 3 | 4)}
              >
                უკან
              </button>
            )}
            <button
              className={styles.primary}
              type="submit"
              disabled={saving || (step === 4 && !legalDocumentsAvailable)}
            >
              {saving
                ? 'ინახება…'
                : step === 4
                  ? 'რეგისტრაციის დასრულება'
                  : 'შენახვა და გაგრძელება'}
            </button>
          </div>
        </form>
      </section>
    </main>
  );
}

export function GuardianVerificationPage() {
  const [documents, setDocuments] = useState<LegalDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [decision, setDecision] = useState<'agree' | 'reject' | null>(null);
  const [documentsNeedReview, setDocumentsNeedReview] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError('');
      const token = new URLSearchParams(window.location.hash.slice(1)).get('token');
      if (!token || token.length < 32 || !supabase) {
        setError('ბმული არასწორია ან ვადაგასულია.');
        setLoading(false);
        return;
      }
      const [{ data: validation, error: validationError }, docs] = await Promise.all([
        supabase.functions.invoke('guardian-verification', { body: { action: 'validate', token } }),
        supabase.from('legal_documents').select('*').eq('is_current', true).order('document_type'),
      ]);
      if (!active) return;
      if (validationError || !validation?.valid) {
        setError('ბმული არასწორია, ვადაგასულია ან უკვე გამოყენებულია.');
      } else if (docs.error) {
        setError('სამართლებრივი დოკუმენტების ჩატვირთვა ვერ მოხერხდა.');
      } else {
        setDocuments(docs.data ?? []);
      }
      setLoading(false);
    }
    void load().catch(() => {
      if (!active) return;
      setError('კავშირი ვერ დამყარდა. სცადეთ ხელახლა.');
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [retry]);

  async function submitDecision(value: 'agree' | 'reject') {
    const token = new URLSearchParams(window.location.hash.slice(1)).get('token');
    if (!token || !supabase) return;
    setSubmitting(true);
    setError('');
    setDocumentsNeedReview(false);
    try {
      const { data, error: decisionError } = await supabase.functions.invoke(
        'guardian-verification',
        {
          body: {
            action: 'decide',
            token,
            decision: value,
            ...getGuardianDocumentVersions(documents),
          },
        },
      );
      if (data?.stale) {
        const { data: refreshedDocuments, error: refreshError } = await supabase
          .from('legal_documents')
          .select('*')
          .eq('is_current', true)
          .order('document_type');
        if (refreshError) {
          setError('განახლებული სამართლებრივი დოკუმენტების ჩატვირთვა ვერ მოხერხდა.');
        } else {
          setDocuments(refreshedDocuments ?? []);
          setDocumentsNeedReview(true);
        }
      } else if (decisionError || !data?.success) {
        setError('ბმული არასწორია, ვადაგასულია ან უკვე გამოყენებულია.');
      } else {
        setDecision(value);
        window.history.replaceState(null, '', window.location.pathname);
      }
    } catch {
      setError('კავშირი ვერ დამყარდა. გადაამოწმეთ ბმული და სცადეთ ხელახლა.');
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) return <p role="status">ბმული მოწმდება…</p>;
  return (
    <main className={styles.page}>
      <section className={styles.card}>
        <p className={styles.eyebrow}>Youth Leaders Academy</p>
        <h1>მშობლის / მეურვის დადასტურება და თანხმობა</h1>
        {decision ? (
          <>
            <p className={decision === 'agree' ? styles.success : styles.warning} role="status">
              {decision === 'agree'
                ? 'ელფოსტა დადასტურდა და თქვენი თანხმობა დაფიქსირდა. მონაწილეს შეუძლია რეგისტრაციის გაგრძელება.'
                : 'თქვენი უარი დაფიქსირდა. მონაწილეს რეგისტრაციის დასრულება თანხმობის გარეშე არ შეუძლია.'}
            </p>
            <p>შეგიძლიათ დახუროთ ეს გვერდი.</p>
            <Link className={styles.secondary} to="/">
              მთავარ გვერდზე დაბრუნება
            </Link>
          </>
        ) : (
          <>
            <p>
              გთხოვთ, გაეცნოთ დოკუმენტებს. ამ ბმულით ერთდროულად დადასტურდება თქვენი ელფოსტა და
              დაფიქსირდება თქვენი მკაფიო გადაწყვეტილება.
            </p>
            {documents
              .filter(
                (document) =>
                  document.document_type === 'terms' ||
                  document.document_type === 'privacy' ||
                  document.document_type === 'guardian_consent',
              )
              .map((document) => (
                <article className={styles.document} key={document.document_type}>
                  <h2>{document.title}</h2>
                  <p className={styles.version}>ვერსია: {document.version}</p>
                  {!document.approved_at && (
                    <p className={styles.warning}>
                      დროებითი placeholder — ორგანიზაციის მიერ ჯერ არ არის დამტკიცებული.
                    </p>
                  )}
                  <p>{document.content}</p>
                </article>
              ))}
            {documentsNeedReview && (
              <p className={styles.warning} role="status">
                დოკუმენტების ვერსიები შეიცვალა. ბმული კვლავ მოქმედია. გთხოვთ, ხელახლა გაეცნოთ
                განახლებულ დოკუმენტებს და მხოლოდ ამის შემდეგ დაადასტუროთ გადაწყვეტილება.
              </p>
            )}
            {error && (
              <>
                <p className={styles.error} role="alert">
                  {error}
                </p>
                <button
                  type="button"
                  className={styles.secondary}
                  onClick={() => setRetry((value) => value + 1)}
                >
                  ბმულის ხელახლა შემოწმება
                </button>
              </>
            )}
            <div className={styles.actions}>
              <button
                className={styles.primary}
                onClick={() => void submitDecision('agree')}
                disabled={submitting || Boolean(error)}
              >
                {submitting
                  ? 'მუშავდება…'
                  : documentsNeedReview
                    ? 'განახლებული დოკუმენტების შემდეგ ვეთანხმები'
                    : 'ვეთანხმები'}
              </button>
              <button
                className={styles.secondary}
                onClick={() => void submitDecision('reject')}
                disabled={submitting || Boolean(error)}
              >
                უარს ვაცხადებ
              </button>
            </div>
          </>
        )}
      </section>
    </main>
  );
}
