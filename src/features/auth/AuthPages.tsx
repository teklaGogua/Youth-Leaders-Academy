import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import LineIcon from '../../components/ui/LineIcon';
import Button from '../../components/ui/Button';
import { supabase } from '../../lib/supabase';
import { processAuthCallback } from './auth.callback';
import {
  getAuthenticatedHomeRoute,
  getPasswordResetDestination,
  loginSchema,
  passwordResetSchema,
  recoverySchema,
} from './auth.schemas';
import { useAuth } from './AuthProvider';
import styles from './AuthPages.module.scss';
import { getGeorgianAuthError, isEmailNotConfirmedError } from './auth.errors';
import { PasswordRequirements } from './PasswordRequirements';

function Field({
  id,
  label,
  type = 'text',
  value,
  onChange,
  placeholder,
  error,
  autoComplete,
}: {
  id: string;
  label: string;
  type?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  error?: string;
  autoComplete?: string;
}) {
  return (
    <div className={styles.field}>
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        autoComplete={autoComplete}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? id + '-error' : undefined}
        required
      />
      {error && (
        <span className={styles.fieldError} id={id + '-error'}>
          {error}
        </span>
      )}
    </div>
  );
}

function PasswordField({
  id,
  label,
  value,
  onChange,
  error,
  autoComplete,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  autoComplete: string;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <div className={styles.field}>
      <label htmlFor={id}>{label}</label>
      <div className={styles.passwordField}>
        <input
          id={id}
          type={visible ? 'text' : 'password'}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          autoComplete={autoComplete}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? id + '-error' : undefined}
          required
        />
        <button
          className={styles.visibilityButton}
          type="button"
          onClick={() => setVisible((current) => !current)}
          aria-label={visible ? 'პაროლის დამალვა' : 'პაროლის ჩვენება'}
          aria-pressed={visible}
        >
          <LineIcon name="eye" size={18} />
        </button>
      </div>
      {error && (
        <span className={styles.fieldError} id={id + '-error'}>
          {error}
        </span>
      )}
    </div>
  );
}

function FormCard({
  title,
  description,
  children,
  registration = false,
}: {
  title: string;
  description: string;
  children: ReactNode;
  registration?: boolean;
}) {
  return (
    <section className={registration ? styles.card + ' ' + styles.registerCard : styles.card}>
      <header className={styles.header}>
        {registration && <span className={styles.step}>ნაბიჯი 1 / 4</span>}
        <h2>{title}</h2>
        <p>{description}</p>
      </header>
      {children}
    </section>
  );
}

function getValidationErrors(error: { issues: { path: PropertyKey[]; message: string }[] }) {
  return Object.fromEntries(error.issues.map((issue) => [String(issue.path[0]), issue.message]));
}

export function LoginPage() {
  const { user, role, loading, profileError, configured, signIn, signOut } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const resumeRegistration = searchParams.get('resume') === 'registration';
  const destination = resumeRegistration ? '/registration' : getAuthenticatedHomeRoute();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState('');
  const [notice, setNotice] = useState('');
  const [needsConfirmation, setNeedsConfirmation] = useState(false);
  const [resending, setResending] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!loading && user && role) navigate(destination, { replace: true });
  }, [loading, user, role, navigate, destination]);

  if (user && role) return <Navigate to={destination} replace />;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage('');
    setNotice('');
    setNeedsConfirmation(false);
    const result = loginSchema.safeParse({ email, password });
    if (!result.success) {
      setErrors(getValidationErrors(result.error));
      return;
    }
    setErrors({});
    setSubmitting(true);
    try {
      await signIn(result.data.email, result.data.password);
      navigate(destination, { replace: true });
    } catch (error) {
      setMessage(getGeorgianAuthError(error, 'login'));
      setNeedsConfirmation(isEmailNotConfirmedError(error));
    } finally {
      setSubmitting(false);
    }
  }

  async function resendConfirmation() {
    const trimmedEmail = email.trim();
    if (!supabase || !trimmedEmail || resending) return;
    setResending(true);
    setMessage('');
    setNotice('');
    try {
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email: trimmedEmail,
        options: { emailRedirectTo: window.location.origin + '/auth/callback' },
      });
      if (error) throw error;
      setNotice('თუ დადასტურება საჭიროა, ახალი ბმული გამოიგზავნება ელფოსტაზე.');
      setNeedsConfirmation(false);
    } catch (error) {
      setMessage(getGeorgianAuthError(error, 'register'));
    } finally {
      setResending(false);
    }
  }

  return (
    <FormCard
      title="შესვლა"
      description={
        resumeRegistration
          ? 'ელფოსტის დადასტურების შემდეგ შედით ანგარიშში რეგისტრაციის გასაგრძელებლად.'
          : 'შედით პირად კაბინეტში განაცხადის სტატუსის სანახავად.'
      }
    >
      <form className={styles.form} onSubmit={handleSubmit} noValidate>
        {!configured && (
          <p className={styles.error}>სისტემა ჯერ არ არის დაკავშირებული Supabase პროექტთან.</p>
        )}
        {profileError && (
          <div className={styles.error} role="alert">
            <p>
              სესიის ან მომხმარებლის პროფილის შემოწმება ვერ მოხერხდა. დაცული გვერდები დროებით
              მიუწვდომელია; შეგიძლიათ გამოხვიდეთ და სხვა ანგარიშით შეხვიდეთ.
            </p>
            {user && (
              <button
                className={styles.backLink}
                type="button"
                onClick={async () => {
                  try {
                    await signOut();
                  } catch {
                    setMessage('სესიიდან გამოსვლა ვერ მოხერხდა. სცადეთ ხელახლა.');
                  }
                }}
              >
                სესიიდან გამოსვლა
              </button>
            )}
          </div>
        )}
        {message && (
          <p className={styles.error} role="alert">
            {message}
          </p>
        )}
        {notice && (
          <p className={styles.notice} role="status">
            {notice}
          </p>
        )}
        {needsConfirmation && email.trim() && (
          <button
            className={styles.secondaryButton}
            type="button"
            disabled={!configured || resending}
            onClick={() => void resendConfirmation()}
          >
            {resending ? 'იგზავნება…' : 'დადასტურების წერილის ხელახლა გაგზავნა'}
          </button>
        )}
        <Field
          id="login-email"
          label="ელფოსტა"
          type="email"
          value={email}
          onChange={setEmail}
          placeholder="name@example.com"
          error={errors.email}
          autoComplete="email"
        />
        <PasswordField
          id="login-password"
          label="პაროლი"
          value={password}
          onChange={setPassword}
          error={errors.password}
          autoComplete="current-password"
        />
        <div className={styles.options}>
          <Link to="/forgot-password">დაგავიწყდათ პაროლი?</Link>
        </div>
        <button className={styles.submit} type="submit" disabled={!configured || submitting}>
          {submitting ? 'მიმდინარეობს შესვლა…' : 'შესვლა'}
        </button>
      </form>
      <div className={styles.footer}>
        <span>არ გაქვთ ანგარიში?</span>
        <Link to="/register">რეგისტრაცია</Link>
      </div>
    </FormCard>
  );
}

export function RegisterPage() {
  return <Navigate to="/registration" replace />;
}

export function ForgotPasswordPage() {
  const { configured, sendPasswordRecovery } = useAuth();
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setMessage('');
    const result = recoverySchema.safeParse({ email });
    if (!result.success) {
      setError(result.error.issues[0]?.message ?? 'შეამოწმეთ ელფოსტის მისამართი.');
      return;
    }
    setSubmitting(true);
    try {
      await sendPasswordRecovery(result.data.email);
      setMessage('თუ ამ ელფოსტაზე ანგარიში არსებობს, პაროლის აღდგენის ბმულს მიიღებთ.');
    } catch (error) {
      setError(getGeorgianAuthError(error, 'recovery'));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <FormCard
      title="პაროლის აღდგენა"
      description="მიუთითეთ ელფოსტა პაროლის აღდგენის ბმულის მისაღებად."
    >
      <form className={styles.form} onSubmit={handleSubmit} noValidate>
        {message && (
          <p className={styles.notice} role="status">
            {message}
          </p>
        )}
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
        <Field
          id="recovery-email"
          label="ელფოსტა"
          type="email"
          value={email}
          onChange={setEmail}
          autoComplete="email"
        />
        <button className={styles.submit} type="submit" disabled={!configured || submitting}>
          {submitting ? 'იგზავნება…' : 'ბმულის გაგზავნა'}
        </button>
      </form>
      <Link className={styles.backLink} to="/login">
        შესვლის გვერდზე დაბრუნება
      </Link>
    </FormCard>
  );
}

export function ResetPasswordPage() {
  const { updatePassword, user, role, loading } = useAuth();
  const navigate = useNavigate();
  const [recoveryVerified, setRecoveryVerified] = useState(false);
  const [ready, setReady] = useState(false);
  const [password, setPassword] = useState('');
  const [passwordConfirmation, setPasswordConfirmation] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;

    async function prepareSession() {
      if (!supabase) {
        setError('სისტემა ჯერ არ არის დაკავშირებული Supabase პროექტთან.');
        setReady(true);
        return;
      }

      const result = await processAuthCallback(supabase.auth, window.location.href, 'recovery');
      if (!active) return;
      if (result.status === 'success') {
        setRecoveryVerified(true);
        window.history.replaceState(null, '', window.location.pathname);
      } else if (result.status === 'invalid_link') {
        setError('პაროლის აღდგენის ბმული არასწორია ან ვადაგასულია. მოითხოვეთ ახალი ბმული.');
      } else {
        setError('აღდგენის ბმულის შემოწმება ვერ მოხერხდა. სცადეთ ხელახლა.');
      }
      setReady(true);
    }

    void prepareSession();
    return () => {
      active = false;
    };
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!recoveryVerified || !user || loading || submitting) return;
    setError('');
    const result = passwordResetSchema.safeParse({ password, passwordConfirmation });
    if (!result.success) {
      setError(result.error.issues[0]?.message ?? 'შეამოწმეთ პაროლი.');
      return;
    }
    setSubmitting(true);
    try {
      await updatePassword(result.data.password);
      setMessage('პაროლი წარმატებით შეიცვალა.');
      if (role === 'administrator') {
        navigate('/admin', { replace: true });
        return;
      }
      const { data, error: progressError } = supabase
        ? await supabase
            .from('participant_registrations')
            .select('completed_at')
            .eq('user_id', user.id)
            .maybeSingle()
        : { data: null, error: true };
      navigate(getPasswordResetDestination(role, !progressError && Boolean(data?.completed_at)), {
        replace: true,
      });
    } catch (error) {
      setError(getGeorgianAuthError(error, 'password'));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <FormCard title="ახალი პაროლი" description="შექმენით ახალი პაროლი თქვენი ანგარიშისთვის.">
      <form className={styles.form} onSubmit={handleSubmit} noValidate>
        {!ready && <p role="status">ბმული მოწმდება…</p>}
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
        {message && (
          <p className={styles.notice} role="status">
            {message}
          </p>
        )}
        <PasswordField
          id="new-password"
          label="ახალი პაროლი"
          value={password}
          onChange={setPassword}
          autoComplete="new-password"
        />
        <PasswordRequirements password={password} />
        <PasswordField
          id="new-password-confirmation"
          label="გაიმეორეთ ახალი პაროლი"
          value={passwordConfirmation}
          onChange={setPasswordConfirmation}
          autoComplete="new-password"
        />
        <button
          className={styles.submit}
          type="submit"
          disabled={!recoveryVerified || loading || !user || submitting}
        >
          {submitting ? 'მიმდინარეობს შენახვა…' : 'პაროლის შეცვლა'}
        </button>
      </form>
      <Link className={styles.backLink} to="/login">
        შესვლის გვერდზე დაბრუნება
      </Link>
    </FormCard>
  );
}

export function AuthCallbackPage() {
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    async function verifyEmail() {
      if (!supabase) {
        setError('სისტემა ჯერ არ არის დაკავშირებული Supabase პროექტთან.');
        return;
      }

      try {
        const result = await processAuthCallback(supabase.auth, window.location.href);
        if (!active) return;

        if (result.status === 'success') {
          // Remove one-time credentials from the address bar once verified.
          window.history.replaceState(null, '', window.location.pathname);
          try {
            sessionStorage.removeItem('registration-awaiting-email');
            sessionStorage.removeItem('registration-awaiting-email-address');
          } catch {
            // Storage may be unavailable in private browsers.
          }
          setConfirmed(true);
        } else if (result.status === 'invalid_link') {
          setError('დადასტურების ბმული არასწორია ან ვადაგასულია. მოითხოვეთ ახალი ბმული.');
        } else {
          setError('სესიის შექმნა ვერ მოხერხდა. სცადეთ ბმულის ხელახლა გახსნა.');
        }
      } catch {
        if (active) setError('ელფოსტის დადასტურება ვერ მოხერხდა. სცადეთ მოგვიანებით.');
      }
    }

    void verifyEmail();
    return () => {
      active = false;
    };
  }, []);

  return (
    <FormCard
      title={confirmed ? 'ელფოსტა დადასტურებულია' : 'ელფოსტის დადასტურება'}
      description={
        confirmed
          ? 'თქვენი ელფოსტა წარმატებით დადასტურდა.'
          : 'თქვენი ანგარიშის დადასტურების პროცესი მიმდინარეობს.'
      }
    >
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : confirmed ? (
        <>
          <p className={styles.notice} role="status">
            შეგიძლიათ დახუროთ ეს ფანჯარა და გააგრძელოთ წინა გვერდზე, ან გააგრძელოთ რეგისტრაცია
            აქედან.
          </p>
          <Link className={styles.submit} to="/registration">
            რეგისტრაციის გაგრძელება
          </Link>
        </>
      ) : (
        <p role="status">მიმდინარეობს დადასტურება…</p>
      )}
      <Link className={styles.backLink} to="/login">
        შესვლის გვერდზე დაბრუნება
      </Link>
    </FormCard>
  );
}

export function DashboardPage() {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState('');

  async function handleSignOut() {
    try {
      await signOut();
      navigate('/', { replace: true });
    } catch {
      setError('გასვლა ვერ მოხერხდა. სცადეთ ხელახლა.');
    }
  }

  return (
    <section className={styles.dashboard}>
      <h1>პირადი კაბინეტი</h1>
      <p>ანგარიში წარმატებით არის დაკავშირებული.</p>
      <p>{user?.email}</p>
      <p>პირადი კაბინეტისა და კონკურსზე განაცხადის ფუნქციები დაემატება შემდეგ ეტაპზე.</p>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      <Button onClick={() => void handleSignOut()}>გასვლა</Button>
    </section>
  );
}

export function AdminPage() {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState('');

  async function handleSignOut() {
    try {
      await signOut();
      navigate('/', { replace: true });
    } catch {
      setError('გასვლა ვერ მოხერხდა. სცადეთ ხელახლა.');
    }
  }

  return (
    <section className={styles.dashboard}>
      <h1>ადმინისტრირება</h1>
      <p>ადმინისტრატორის ანგარიში აქტიურია.</p>
      <p>{user?.email}</p>
      <p>ადმინისტრირების ფუნქციები დაემატება შემდეგ ეტაპზე.</p>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      <Button onClick={() => void handleSignOut()}>გასვლა</Button>
    </section>
  );
}
