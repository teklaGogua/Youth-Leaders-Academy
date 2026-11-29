import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { useAuth } from '../auth/AuthProvider';
import { supabase } from '../../lib/supabase';
import type { ParticipantRegistration } from '../../lib/database.types';
import { personalInformationSchema, educationSchema, guardianSchema } from './registration.schemas';
import LineIcon from '../../components/ui/LineIcon';
import styles from './ProfilePage.module.scss';
import ApplicationCancellationDialog from '../competition/ApplicationCancellationDialog';
import { useCompetitionRegistration } from '../competition/CompetitionRegistrationProvider';
import {
  getApplicationStatusLabel,
  getApplicationStatusTone,
  isCompetitionRegistrationOpen,
} from '../competition/competition.state';
import type { CompetitionApplication } from '../competition/competition.types';

import {
  guardianDecisionRecorded,
  isSameGuardianEmail,
  SAME_GUARDIAN_EMAIL_MESSAGE,
} from './guardian-verification';
import { useVerificationRefresh } from './verification-refresh';

type Section = 'personal' | 'education' | 'guardian';
type GuardianProgress = Pick<
  ParticipantRegistration,
  | 'completed_at'
  | 'guardian_verified_at'
  | 'guardian_verified_email'
  | 'guardian_email'
  | 'parental_consent_at'
  | 'guardian_full_name'
  | 'guardian_phone'
>;
export function isGuardianReverificationPending(row: GuardianProgress | null) {
  if (!row) return false;
  if (
    !row.guardian_full_name?.trim() ||
    row.guardian_full_name.trim().length < 3 ||
    !row.guardian_phone?.trim() ||
    row.guardian_phone.trim().length < 6 ||
    !row.guardian_email?.trim()
  ) {
    return false;
  }
  return !(
    row.guardian_verified_at &&
    row.guardian_verified_email === row.guardian_email &&
    row.parental_consent_at
  );
}
type Values = {
  firstName: string;
  lastName: string;
  age: string;
  biography: string;
  school: string;
  grade: string;
  teacherName: string;
  guardianFullName: string;
  guardianPhone: string;
  guardianEmail: string;
};
type PersonalPayload = z.infer<typeof personalInformationSchema>;
type EducationPayload = z.infer<typeof educationSchema>;
type GuardianPayload = z.infer<typeof guardianSchema>;
type ProfilePayload = PersonalPayload | EducationPayload | GuardianPayload;
type Field = { key: keyof Values; label: string; type?: string; multiline?: boolean };
const empty: Values = {
  firstName: '',
  lastName: '',
  age: '',
  biography: '',
  school: '',
  grade: '',
  teacherName: '',
  guardianFullName: '',
  guardianPhone: '',
  guardianEmail: '',
};
const labels: Record<Section, string> = {
  personal: 'პირადი ინფორმაცია',
  education: 'განათლება',
  guardian: 'მშობელი / მეურვე',
};
const fields: Record<Section, Field[]> = {
  personal: [
    { key: 'firstName', label: 'სახელი' },
    { key: 'lastName', label: 'გვარი' },
    { key: 'age', label: 'ასაკი', type: 'number' },
    { key: 'biography', label: 'ბიოგრაფია', multiline: true },
  ],
  education: [
    { key: 'school', label: 'სკოლა' },
    { key: 'grade', label: 'კლასი' },
    { key: 'teacherName', label: 'მასწავლებელი' },
  ],
  guardian: [
    { key: 'guardianFullName', label: 'მეურვის სრული სახელი' },
    { key: 'guardianPhone', label: 'ტელეფონი', type: 'tel' },
    { key: 'guardianEmail', label: 'ელფოსტა', type: 'email' },
  ],
};
const responseSchema = z.object({
  registration: z.looseObject({
    user_id: z.string(),
    completed_at: z.string().nullable(),
    first_name: z.string().nullable(),
    last_name: z.string().nullable(),
    age: z.number().nullable(),
    biography: z.string().nullable(),
    school: z.string().nullable(),
    grade: z.string().nullable(),
    teacher_name: z.string().nullable(),
    guardian_full_name: z.string().nullable(),
    guardian_phone: z.string().nullable(),
    guardian_email: z.string().nullable(),
  }),
  guardianChanged: z.boolean(),
});
export function parseProfileRpcResponse(value: unknown) {
  return responseSchema.safeParse(value);
}
function fromRow(row: ParticipantRegistration): Values {
  return {
    firstName: row.first_name ?? '',
    lastName: row.last_name ?? '',
    age: String(row.age ?? ''),
    biography: row.biography ?? '',
    school: row.school ?? '',
    grade: row.grade ?? '',
    teacherName: row.teacher_name ?? '',
    guardianFullName: row.guardian_full_name ?? '',
    guardianPhone: row.guardian_phone ?? '',
    guardianEmail: row.guardian_email ?? '',
  };
}
function makePayload(section: Section, values: Values): ProfilePayload | null {
  if (section === 'personal') {
    const parsed = personalInformationSchema.safeParse({
      firstName: values.firstName,
      lastName: values.lastName,
      age: values.age,
      biography: values.biography,
    });
    return parsed.success ? parsed.data : null;
  }
  if (section === 'education') {
    const parsed = educationSchema.safeParse({
      school: values.school,
      grade: values.grade,
      teacherName: values.teacherName,
    });
    return parsed.success ? parsed.data : null;
  }
  const parsed = guardianSchema.safeParse({
    guardianFullName: values.guardianFullName,
    guardianPhone: values.guardianPhone,
    guardianEmail: values.guardianEmail,
  });
  return parsed.success ? parsed.data : null;
}
export default function ProfilePage() {
  const { user, signOut, updatePassword } = useAuth();
  const navigate = useNavigate();
  const {
    applications,
    competitions,
    loading: applicationsLoading,
    loadError: applicationsLoadError,
    cancelApplication,
  } = useCompetitionRegistration();
  const [selectedApplication, setSelectedApplication] = useState<CompetitionApplication | null>(
    null,
  );
  const [applicationSubmitting, setApplicationSubmitting] = useState(false);
  const [applicationError, setApplicationError] = useState('');
  const [applicationNotice, setApplicationNotice] = useState('');
  const [row, setRow] = useState<ParticipantRegistration | null>(null);
  const [values, setValues] = useState<Values>(empty);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [editing, setEditing] = useState<Section | null>(null);
  const [saving, setSaving] = useState(false);
  const [guardianSending, setGuardianSending] = useState(false);
  const [guardianRequest, setGuardianRequest] = useState<number | null>(null);
  const [guardianCooldownUntil, setGuardianCooldownUntil] = useState(0);
  const [guardianCooldownRemaining, setGuardianCooldownRemaining] = useState(0);
  const [passwordEditing, setPasswordEditing] = useState(false);
  const [password, setPassword] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');
  useEffect(() => {
    let active = true;
    async function load() {
      if (!supabase) {
        setError('სისტემა მიუწვდომელია');
        setLoading(false);
        return;
      }
      const { data, error: loadError } = await supabase
        .from('participant_registrations')
        .select('*')
        .maybeSingle();
      if (!active) return;
      if (loadError) {
        setError('პროფილის ჩატვირთვა ვერ მოხერხდა');
      } else if (data) {
        setRow(data);
        setValues(fromRow(data));
      }
      setLoading(false);
    }
    void load();
    return () => {
      active = false;
    };
  }, [user?.id]);

  useVerificationRefresh(
    Boolean(user && row && !loading && !saving && !guardianSending),
    guardianRequest !== null,
    guardianRequest,
    async (signal) => {
      if (!supabase || !user) return true;
      const { data, error: refreshError } = await supabase
        .from('participant_registrations')
        .select('*')
        .eq('user_id', user.id)
        .abortSignal(signal)
        .maybeSingle();
      if (signal.aborted || refreshError || !data) return false;
      setRow(data);
      const decided = guardianDecisionRecorded(data, guardianRequest ?? 0);
      if (decided && guardianRequest !== null) setGuardianRequest(null);
      return decided;
    },
  );
  function beginEdit(section: Section) {
    setEditing(section);
    setValues(row ? fromRow(row) : empty);
    setError('');
    setNotice('');
  }
  function updateField(key: keyof Values, value: string) {
    setValues((current) => ({ ...current, [key]: value }));
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !editing) return;
    setError('');
    setNotice('');
    const section = editing;
    if (section === 'guardian' && isSameGuardianEmail(values.guardianEmail, user?.email)) {
      setError(SAME_GUARDIAN_EMAIL_MESSAGE);
      return;
    }
    const payload = makePayload(section, values);
    if (!payload) {
      setError('შეამოწმეთ შეყვანილი ინფორმაცია და შეავსეთ სწორად.');
      return;
    }
    setSaving(true);
    try {
      const { data, error: rpcError } = await supabase.rpc('update_participant_profile', {
        p_section: section,
        p_payload: payload,
      });
      if (rpcError) throw rpcError;
      const parsed = parseProfileRpcResponse(data);
      if (!parsed.success) throw new Error('Unexpected profile response');
      const updated = parsed.data.registration as ParticipantRegistration;
      setRow(updated);
      setValues(fromRow(updated));
      setEditing(null);
      setNotice(
        section === 'guardian' && parsed.data.guardianChanged
          ? 'მეურვის მონაცემები შენახულია. გამოიყენეთ ხელახალი დადასტურების ღილაკი ამ ბარათში.'
          : 'ცვლილებები წარმატებით შენახულია.',
      );
    } catch {
      setError('შენახვა ვერ მოხერხდა. სცადეთ ხელახლა.');
    } finally {
      setSaving(false);
    }
  }
  async function sendGuardianVerification() {
    if (!supabase || !user || guardianSending || guardianCooldownRemaining > 0) return;
    setError('');
    setNotice('');
    if (isSameGuardianEmail(row?.guardian_email, user.email)) {
      setError(SAME_GUARDIAN_EMAIL_MESSAGE);
      return;
    }
    setGuardianSending(true);
    const requestedAt = Date.now();
    try {
      const { data, error: sendError } = await supabase.functions.invoke('guardian-verification', {
        body: { action: 'send', participantId: user.id, registrationId: user.id },
      });
      if (sendError) {
        const message = sendError.message ?? '';
        const context = (sendError as { context?: unknown }).context;
        const status = context instanceof Response ? context.status : undefined;
        if (
          status === 429 ||
          message.includes('429') ||
          message.toLowerCase().includes('too many')
        ) {
          setGuardianCooldownUntil(Date.now() + 15 * 60 * 1000);
          throw new Error(
            'შეტყობინებების ლიმიტი ამოიწურა. ხელახლა გაგზავნა 15 წუთში იქნება შესაძლებელი.',
          );
        }
        throw new Error(
          'მეურვის ელფოსტის გაგზავნა ვერ მოხერხდა. შეამოწმეთ მისამართი და სცადეთ მოგვიანებით.',
        );
      }
      if (!data || data.sent !== true) {
        if (data?.alreadyCompleted) {
          setNotice('მეურვის ელფოსტა და თანხმობა უკვე დადასტურებულია.');
          return;
        }
        throw new Error(data?.error ?? 'წერილის გაგზავნა ვერ დადასტურდა. სცადეთ მოგვიანებით.');
      }
      setGuardianRequest(requestedAt);
      setGuardianCooldownUntil(Date.now() + 60 * 1000);
      setNotice('მეურვის დადასტურებისა და თანხმობის წერილი წარმატებით გაიგზავნა.');
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : 'წერილის გაგზავნა ვერ მოხერხდა.');
    } finally {
      setGuardianSending(false);
    }
  }
  useEffect(() => {
    const updateCooldown = () => {
      setGuardianCooldownRemaining(
        Math.max(0, Math.ceil((guardianCooldownUntil - Date.now()) / 1000)),
      );
    };
    updateCooldown();
    const interval = window.setInterval(updateCooldown, 1000);
    return () => window.clearInterval(interval);
  }, [guardianCooldownUntil]);
  async function savePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice('');
    if (password.length < 8 || password !== passwordConfirm) {
      setNotice('პაროლი მინიმუმ 8 სიმბოლო უნდა იყოს და ერთმანეთს ემთხვეოდეს.');
      return;
    }
    try {
      await updatePassword(password);
      setPasswordEditing(false);
      setPassword('');
      setPasswordConfirm('');
      setNotice('პაროლი განახლდა.');
    } catch {
      setNotice('პაროლის განახლება ვერ მოხერხდა.');
    }
  }
  async function logout() {
    try {
      await signOut();
      navigate('/', { replace: true });
    } catch {
      setError('სისტემიდან გასვლა ვერ მოხერხდა.');
    }
  }
  async function confirmApplicationCancellation() {
    if (!selectedApplication) return;
    setApplicationSubmitting(true);
    setApplicationError('');
    try {
      await cancelApplication(selectedApplication.id);
      setSelectedApplication(null);
      setApplicationNotice('კონკურსზე რეგისტრაცია წარმატებით გაუქმდა.');
    } catch (cancelError) {
      setApplicationError(
        cancelError instanceof Error
          ? cancelError.message
          : 'განაცხადის გაუქმება ვერ მოხერხდა. სცადეთ ხელახლა.',
      );
    } finally {
      setApplicationSubmitting(false);
    }
  }
  if (loading)
    return (
      <main className={styles.page}>
        <p role="status">პროფილი იტვირთება…</p>
      </main>
    );
  const completed = Boolean(row?.completed_at);
  const guardianConfirmed = Boolean(
    row?.guardian_verified_at &&
      !row.guardian_consent_pending_at &&
      !row.parental_consent_rejected_at &&
      row.guardian_verified_email === row.guardian_email &&
      row.parental_consent_at,
  );
  const guardianReverificationPending = isGuardianReverificationPending(row);
  return (
    <main className={styles.page}>
      <div className={styles.wrap}>
        <Link to="/" className={styles.back}>
          ← მთავარ გვერდზე დაბრუნება
        </Link>
        <header className={styles.hero}>
          <span className={styles.avatar}>
            <LineIcon name="user" size={28} />
          </span>
          <div>
            <h1>ჩემი პროფილი</h1>
            <p>{user?.email}</p>
            <span className={completed ? styles.done : styles.pending}>
              {completed ? 'რეგისტრაცია დასრულებულია' : 'რეგისტრაცია დაუსრულებელია'}
            </span>
          </div>
        </header>
        {error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className={styles.notice}>
            {notice}
          </p>
        )}
        {!row && (
          <section className={styles.card}>
            <h2>პროფილის მონაცემები ჯერ არ არის</h2>
            <p>შეავსეთ რეგისტრაცია ინფორმაციის შესანახად.</p>
            <Link className={styles.primary} to="/registration">
              რეგისტრაციის გაგრძელება
            </Link>
          </section>
        )}
        {row &&
          (['personal', 'education', 'guardian'] as Section[]).map((section) => (
            <section className={styles.card} key={section}>
              <div className={styles.heading}>
                <h2>{labels[section]}</h2>
                {editing !== section && (
                  <button type="button" className={styles.edit} onClick={() => beginEdit(section)}>
                    ✎ რედაქტირება
                  </button>
                )}
              </div>
              {editing === section ? (
                <form className={styles.form} onSubmit={save}>
                  {fields[section].map((field) => (
                    <label className={styles.field} key={field.key}>
                      <span>{field.label}</span>
                      {field.multiline ? (
                        <textarea
                          value={values[field.key]}
                          onChange={(event) => updateField(field.key, event.target.value)}
                          required
                        />
                      ) : (
                        <input
                          type={field.type ?? 'text'}
                          value={values[field.key]}
                          onChange={(event) => updateField(field.key, event.target.value)}
                          required
                        />
                      )}
                    </label>
                  ))}
                  <div className={styles.actions}>
                    <button
                      type="button"
                      className={styles.secondary}
                      disabled={saving}
                      onClick={() => setEditing(null)}
                    >
                      გაუქმება
                    </button>
                    <button className={styles.primary} disabled={saving}>
                      {saving ? 'ინახება…' : 'შენახვა'}
                    </button>
                  </div>
                </form>
              ) : (
                <dl className={styles.details}>
                  {fields[section].map((field) => {
                    const key: keyof ParticipantRegistration =
                      field.key === 'firstName'
                        ? 'first_name'
                        : field.key === 'lastName'
                          ? 'last_name'
                          : field.key === 'age'
                            ? 'age'
                            : field.key === 'biography'
                              ? 'biography'
                              : field.key === 'school'
                                ? 'school'
                                : field.key === 'grade'
                                  ? 'grade'
                                  : field.key === 'teacherName'
                                    ? 'teacher_name'
                                    : field.key === 'guardianFullName'
                                      ? 'guardian_full_name'
                                      : field.key === 'guardianPhone'
                                        ? 'guardian_phone'
                                        : 'guardian_email';
                    return (
                      <div key={field.key}>
                        <dt>{field.label}</dt>
                        <dd>{row[key] ?? '—'}</dd>
                      </div>
                    );
                  })}
                  {section === 'guardian' && guardianReverificationPending && (
                    <div className={styles.guardianWarning} role="alert">
                      <p>მშობლის / მეურვის ელფოსტა ან თანხმობა საჭიროებს ხელახალ დადასტურებას.</p>
                      <button
                        type="button"
                        className={styles.primary}
                        onClick={() => void sendGuardianVerification()}
                        disabled={guardianSending || guardianCooldownRemaining > 0}
                      >
                        {guardianSending
                          ? 'იგზავნება…'
                          : guardianCooldownRemaining > 0
                            ? `ხელახლა გაგზავნა ${guardianCooldownRemaining} წმ-ში`
                            : 'ხელახალი დადასტურება'}
                      </button>
                    </div>
                  )}
                  {section === 'guardian' && (
                    <div>
                      <dt>დადასტურება</dt>
                      <dd className={guardianConfirmed ? styles.done : styles.pending}>
                        {guardianConfirmed
                          ? 'ელფოსტა და თანხმობა დადასტურებულია'
                          : row.parental_consent_rejected_at
                            ? 'მეურვემ უარი განაცხადა'
                            : 'ხელახალი დადასტურება საჭირო'}
                      </dd>
                    </div>
                  )}
                </dl>
              )}
            </section>
          ))}
        {row && (
          <section className={styles.card}>
            <h2>კონკურსის განაცხადები</h2>
            {applicationNotice && (
              <p className={styles.notice} role="status">
                {applicationNotice}
              </p>
            )}
            {applicationsLoadError && (
              <p className={styles.error} role="alert">
                {applicationsLoadError}
              </p>
            )}
            {applicationsLoadError ? null : applicationsLoading ? (
              <p role="status">განაცხადები იტვირთება…</p>
            ) : applications.filter((application) => application.status !== 'cancelled').length ? (
              <div className={styles.applicationList}>
                {applications
                  .filter((application) => application.status !== 'cancelled')
                  .map((application) => {
                    const competition = competitions.find(
                      (item) => item.id === application.competition_id,
                    );
                    const tone = getApplicationStatusTone(application.status);
                    const statusClasses: Record<typeof tone, string> = {
                      success: styles.applicationStatusSuccess,
                      info: styles.applicationStatusInfo,
                      danger: styles.applicationStatusDanger,
                      neutral: styles.applicationStatusNeutral,
                    };
                    const statusClass = statusClasses[tone];
                    const canCancel =
                      application.status === 'registered' &&
                      Boolean(competition && isCompetitionRegistrationOpen(competition));

                    return (
                      <article className={styles.applicationItem} key={application.id}>
                        <div className={styles.applicationHeading}>
                          <h3>{competition?.title ?? 'კონკურსის დასახელება მიუწვდომელია'}</h3>
                          <span className={statusClass}>
                            {getApplicationStatusLabel(application.status)}
                          </span>
                        </div>
                        <dl className={styles.applicationDetails}>
                          <div>
                            <dt>რეგისტრაციის თარიღი</dt>
                            <dd>
                              {new Date(
                                application.last_registered_at ?? application.created_at,
                              ).toLocaleDateString('ka-GE')}
                            </dd>
                          </div>
                          <div>
                            <dt>მონაწილეობა</dt>
                            <dd>{competition?.fee === 0 ? 'უფასო' : 'საფასური დასაზუსტებელია'}</dd>
                          </div>
                        </dl>
                        <button
                          type="button"
                          className={styles.applicationCancel}
                          disabled={!canCancel || applicationSubmitting}
                          onClick={() => {
                            setApplicationError('');
                            setSelectedApplication(application);
                          }}
                        >
                          გაუქმება
                        </button>
                      </article>
                    );
                  })}
              </div>
            ) : (
              <div className={styles.empty}>
                <LineIcon name="clipboard-list" size={28} />
                <strong>განაცხადები ჯერ არ არის.</strong>
              </div>
            )}
          </section>
        )}
        <section className={styles.card}>
          <h2>უსაფრთხოება</h2>
          {!passwordEditing ? (
            <button type="button" className={styles.edit} onClick={() => setPasswordEditing(true)}>
              პაროლის შეცვლა
            </button>
          ) : (
            <form className={styles.form} onSubmit={savePassword}>
              <label className={styles.field}>
                <span>ახალი პაროლი</span>
                <input
                  type="password"
                  minLength={8}
                  required
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
              </label>
              <label className={styles.field}>
                <span>პაროლის გამეორება</span>
                <input
                  type="password"
                  minLength={8}
                  required
                  value={passwordConfirm}
                  onChange={(event) => setPasswordConfirm(event.target.value)}
                />
              </label>
              <div className={styles.actions}>
                <button
                  type="button"
                  className={styles.secondary}
                  onClick={() => setPasswordEditing(false)}
                >
                  გაუქმება
                </button>
                <button className={styles.primary}>შეცვლა</button>
              </div>
            </form>
          )}
        </section>
        {row && !completed && !guardianReverificationPending && (
          <section className={styles.resume}>
            <p>რეგისტრაციის გაგრძელება შეგიძლიათ შენახული მონაცემებიდან.</p>
            <Link className={styles.primary} to="/registration">
              რეგისტრაციის გაგრძელება
            </Link>
          </section>
        )}
        <button type="button" className={styles.logout} onClick={() => void logout()}>
          გასვლა
        </button>
      </div>
      {selectedApplication && (
        <ApplicationCancellationDialog
          competitionName={
            competitions.find((item) => item.id === selectedApplication.competition_id)?.title ??
            'კონკურსი'
          }
          showReRegistrationNotice={Boolean(
            competitions.find((item) => item.id === selectedApplication.competition_id)
              ?.registration_end,
          )}
          isSubmitting={applicationSubmitting}
          error={applicationError}
          onClose={() => {
            if (!applicationSubmitting) setSelectedApplication(null);
          }}
          onConfirm={confirmApplicationCancellation}
        />
      )}
    </main>
  );
}
