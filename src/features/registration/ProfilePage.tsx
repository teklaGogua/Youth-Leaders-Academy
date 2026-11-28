import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { useAuth } from '../auth/AuthProvider';
import { supabase } from '../../lib/supabase';
import type { ParticipantRegistration } from '../../lib/database.types';
import {
  personalInformationSchema,
  educationSchema,
  guardianSchema,
} from './registration.schemas';
import LineIcon from '../../components/ui/LineIcon';
import styles from './ProfilePage.module.scss';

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
  if (!row || row.completed_at) return false;
  const guardianDetailsSaved = Boolean(
    row.guardian_full_name?.trim() &&
      row.guardian_full_name.trim().length >= 3 &&
      row.guardian_phone?.trim() &&
      row.guardian_phone.trim().length >= 6 &&
      row.guardian_email?.trim(),
  );
  if (!guardianDetailsSaved) return false;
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
  registration: z
    .object({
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
    })
    .passthrough(),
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
  const [row, setRow] = useState<ParticipantRegistration | null>(null);
  const [values, setValues] = useState<Values>(empty);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [editing, setEditing] = useState<Section | null>(null);
  const [saving, setSaving] = useState(false);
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
        let current = data;
        if (!current.completed_at && current.step_4_completed_at) {
          const { error: completionError } = await supabase.rpc(
            'complete_participant_registration',
          );
          if (!completionError) {
            const { data: refreshed, error: refreshError } = await supabase
              .from('participant_registrations')
              .select('*')
              .maybeSingle();
            if (!refreshError && refreshed) current = refreshed;
          }
        }
        if (!active) return;
        setRow(current);
        setValues(fromRow(current));
      }
      setLoading(false);
    }
    void load();
    return () => {
      active = false;
    };
  }, [user?.id]);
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
      if (section === 'guardian' && parsed.data.guardianChanged) {
        const { data: sendResult, error: sendError } = await supabase.functions.invoke(
          'guardian-verification',
          { body: { action: 'send', participantId: user?.id, registrationId: user?.id } },
        );
        const emailSent =
          !sendError &&
          typeof sendResult === 'object' &&
          sendResult !== null &&
          'sent' in sendResult &&
          sendResult.sent === true;
        setNotice(
          emailSent
            ? 'მეურვის ხელახალი დადასტურების ბმული გაიგზავნა.'
            : 'მონაცემები შენახულია; მეურვის ბმულის გაგზავნა ვერ მოხერხდა. სცადეთ ხელახლა.',
        );
      } else setNotice('ცვლილებები წარმატებით შენახულია.');
    } catch {
      setError('შენახვა ვერ მოხერხდა. სცადეთ ხელახლა.');
    } finally {
      setSaving(false);
    }
  }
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
  if (loading)
    return (
      <main className={styles.page}>
        <p role="status">პროფილი იტვირთება…</p>
      </main>
    );
  const completed = Boolean(row?.completed_at);
  const guardianConfirmed = Boolean(
    row?.guardian_verified_at &&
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
                      <p>
                        მშობლის / მეურვის მონაცემების ცვლილების გამო საჭიროა ხელახალი დადასტურება და
                        თანხმობა.
                      </p>
                      <Link
                        className={styles.primary}
                        to="/registration"
                        state={{ resumeGuardianVerification: true }}
                      >
                        ხელახალი დადასტურება
                      </Link>
                    </div>
                  )}
                  {section === 'guardian' && (
                    <div>
                      <dt>დადასტურება</dt>
                      <dd className={guardianConfirmed ? styles.done : styles.pending}>
                        {guardianConfirmed
                          ? 'ელფოსტა და თანხმობა დადასტურებულია'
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
            <div className={styles.empty}>
              <LineIcon name="clipboard-list" size={28} />
              <strong>განაცხადები ჯერ არ არის.</strong>
            </div>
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
    </main>
  );
}
