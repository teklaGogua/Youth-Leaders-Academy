import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { useAuth } from '../features/auth/AuthProvider';
import ApplicationCancellationDialog from '../features/competition/ApplicationCancellationDialog';
import {
  getCompetitionErrorMessage,
  useCompetitionRegistration,
} from '../features/competition/CompetitionRegistrationProvider';
import {
  findPublishedCompetition,
  isCompetitionRegistrationOpen,
  publishedCompetitions,
  findActiveApplication,
  formatCompetitionDate,
  getCompetitionActionLabel,
  getCompetitionActionState,
  getApplicationStatusLabel,
} from '../features/competition/competition.state';
import type { CompetitionRecord } from '../features/competition/competition.types';
import LineIcon, { type IconName } from '../components/ui/LineIcon';
import styles from './PublicPages.module.scss';

const academyQuestions = [
  {
    question: 'რა არის ახალგაზრდა ლიდერთა აკადემია?',
    answer:
      'აკადემიის ოფიციალური აღწერა, მისია და ღირებულებები დაემატება ორგანიზაციისგან ინფორმაციის მიღების შემდეგ.',
  },
  {
    question: 'როგორ დავუკავშირდე ორგანიზატორებს?',
    answer: 'საკონტაქტო არხები დაემატება მათი დადასტურების შემდეგ.',
  },
];

function SectionHeading({ children, icon = 'info' }: { children: string; icon?: IconName }) {
  return (
    <h2 className={styles.sectionHeading}>
      <LineIcon name={icon} size={18} />
      {children}
    </h2>
  );
}

function QuestionList({ items }: { items: { question: string; answer: string }[] }) {
  return (
    <div className={styles.questionList}>
      {items.map((item, index) => (
        <details className={styles.questionItem} key={item.question} open={index === 0}>
          <summary>{item.question}</summary>
          <p>{item.answer}</p>
        </details>
      ))}
    </div>
  );
}

export function CompetitionPage() {
  const { competitions, applications, loading, loadError, refresh } = useCompetitionRegistration();
  const published = publishedCompetitions(competitions);

  return (
    <section className={styles.simplePage}>
      <div className={styles.simpleContainer}>
        <h1>კონკურსები</h1>
        <p className={styles.simpleLead}>გაეცანით გამოქვეყნებულ კონკურსებს და აირჩიეთ სასურველი.</p>
        <div id="registration" className={styles.catalogGrid}>
          {loading && <p role="status">იტვირთება…</p>}
          {loadError && (
            <div role="alert">
              <p>{loadError}</p>
              <button type="button" onClick={() => void refresh()}>
                ხელახლა ცდა
              </button>
            </div>
          )}
          {!loading && !loadError && published.length === 0 && (
            <p>ამჟამად გამოქვეყნებული კონკურსი არ არის.</p>
          )}
          {published.map((competition) => {
            const application = findActiveApplication(applications, competition.id);
            return (
              <article className={styles.catalogCard} key={competition.id}>
                <span className={styles.statusChip}>
                  {isCompetitionRegistrationOpen(competition)
                    ? 'რეგისტრაცია მიმდინარეობს'
                    : 'გამოქვეყნებული კონკურსი'}
                </span>
                <h2>{competition.title}</h2>
                <p>{competition.description ?? 'კონკურსის აღწერა დასაზუსტებელია.'}</p>
                <dl>
                  <dt>რეგისტრაციის ბოლო ვადა</dt>
                  <dd>{formatCompetitionDate(competition.registration_end)}</dd>
                  <dt>საფასური</dt>
                  <dd>
                    {competition.fee === 0
                      ? 'უფასო'
                      : competition.fee === null
                        ? 'დასაზუსტებელია'
                        : competition.fee + ' ₾'}
                  </dd>
                </dl>
                {application && <p>{getApplicationStatusLabel(application.status)}</p>}
                <Link className={styles.sidebarButton} to={'/competition/' + competition.id}>
                  კონკურსის დეტალები
                </Link>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}

export function CompetitionDetailsPage() {
  const { competitionId } = useParams();
  const { competitions, loading, loadError, refresh } = useCompetitionRegistration();
  const competition = findPublishedCompetition(competitions, competitionId ?? '');

  if (competition) return <CompetitionDetails key={competition.id} competition={competition} />;

  return (
    <section className={styles.simplePage}>
      <div className={styles.simpleContainer}>
        {loading ? (
          <p role="status">იტვირთება…</p>
        ) : loadError ? (
          <div role="alert">
            <p>{loadError}</p>
            <button type="button" onClick={() => void refresh()}>
              ხელახლა ცდა
            </button>
          </div>
        ) : (
          <h1>კონკურსი მიუწვდომელია</h1>
        )}
        <Link to="/competition">ყველა კონკურსი</Link>
      </div>
    </section>
  );
}

function CompetitionDetails({ competition }: { competition: CompetitionRecord }) {
  const { user, role } = useAuth();
  const {
    applications,
    registration,
    legalVersions,
    loading,
    loadError,
    registerForCompetition,
    cancelApplication,
  } = useCompetitionRegistration();
  const application = findActiveApplication(applications, competition?.id);
  const actionState = getCompetitionActionState({
    authenticated: Boolean(user),
    participant: role === 'participant',
    registration,
    legalVersions,
    competition,
    application,
  });
  const [submitting, setSubmitting] = useState(false);
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false);
  const [cancelError, setCancelError] = useState('');
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');

  const { hash } = useLocation();
  useEffect(() => {
    if (hash === '#registration') document.getElementById('registration')?.scrollIntoView();
  }, [hash]);

  function scrollToRegistration() {
    document
      .getElementById('registration')
      ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  async function handleAction() {
    setActionError('');
    setNotice('');
    if (actionState === 'signed_out' || actionState === 'not_participant') {
      window.location.assign('/login');
      return;
    }
    if (actionState === 'incomplete') {
      window.location.assign('/registration');
      return;
    }
    if (actionState === 'guardian_renewal') {
      window.location.assign('/profile');
      return;
    }
    if (actionState === 'registered') {
      setCancelError('');
      setCancelDialogOpen(true);
      return;
    }
    if (actionState !== 'eligible' || !competition) return;
    setSubmitting(true);
    try {
      await registerForCompetition(competition.id);
      setNotice('კონკურსზე რეგისტრაცია წარმატებით დასრულდა.');
    } catch (error) {
      setActionError(error instanceof Error ? error.message : getCompetitionErrorMessage(error));
    } finally {
      setSubmitting(false);
    }
  }
  async function confirmCancellation() {
    if (!application) return;
    setSubmitting(true);
    setCancelError('');
    try {
      await cancelApplication(application.id);
      setCancelDialogOpen(false);
      setNotice('კონკურსზე რეგისტრაცია წარმატებით გაუქმდა.');
    } catch (error) {
      setCancelError(error instanceof Error ? error.message : getCompetitionErrorMessage(error));
    } finally {
      setSubmitting(false);
    }
  }
  return (
    <>
      <section className={styles.competitionHero}>
        <div className={styles.competitionHeroInner}>
          <nav className={styles.breadcrumbs} aria-label="ნავიგაცია">
            <Link to="/">მთავარი</Link>
            <span aria-hidden="true">›</span>
            <Link to="/competition">კონკურსები</Link>
            <span aria-hidden="true">›</span>
            <span>{competition.title}</span>
          </nav>
          <div className={styles.competitionHeroGrid}>
            <div className={styles.competitionHeroCopy}>
              <span className={styles.statusChip}>
                <LineIcon name="check-circle" size={14} />
                {competition?.status === 'published' ? 'გამოქვეყნებული კონკურსი' : 'კონკურსი'}
              </span>
              <h1>{competition?.title ?? 'კონკურსი მიუწვდომელია'}</h1>
              <p>{competition?.description ?? 'კონკურსის ინფორმაცია ამ ეტაპზე მიუწვდომელია.'}</p>
              <div className={styles.competitionActions}>
                <button
                  className={styles.accentButton}
                  type="button"
                  onClick={scrollToRegistration}
                >
                  კონკურსზე რეგისტრაცია
                </button>
              </div>
              <div className={styles.heroMeta}>
                <span>
                  ბოლო ვადა: {formatCompetitionDate(competition?.registration_end ?? null)}
                </span>
                <span>საფასური: {competition?.fee === 0 ? 'უფასო' : 'დასაზუსტებელია'}</span>
              </div>
            </div>
            <div className={styles.photoPlaceholder}>
              <span>
                <LineIcon name="camera" size={28} />
              </span>
              <strong>ახალგაზრდა ლიდერთა აკადემია</strong>
            </div>
          </div>
        </div>
      </section>
      <section className={styles.factsStrip} aria-label="კონკურსის ძირითადი ინფორმაცია">
        <div className={styles.factsGrid}>
          {[
            {
              icon: 'calendar',
              label: 'რეგისტრაციის ბოლო ვადა',
              value: formatCompetitionDate(competition?.registration_end ?? null),
            },
            { icon: 'users', label: 'მონაწილეები', value: 'დასაზუსტებელია' },
            { icon: 'map-pin', label: 'ჩატარების ფორმატი', value: 'დასაზუსტებელია' },
            {
              icon: 'clock',
              label: 'კონკურსის თარიღი',
              value: formatCompetitionDate(competition?.event_date ?? null),
            },
          ].map((fact) => (
            <article className={styles.factCard} key={fact.label}>
              <span className={styles.factIcon}>
                <LineIcon name={fact.icon as IconName} size={20} />
              </span>
              <div>
                <h2>{fact.label}</h2>
                <p>{fact.value}</p>
              </div>
            </article>
          ))}
        </div>
      </section>
      <div className={styles.competitionContent}>
        <main className={styles.competitionMain}>
          <section className={styles.detailSection}>
            <SectionHeading icon="info">კონკურსის შესახებ</SectionHeading>
            <p>{competition?.description ?? 'კონკურსის აღწერა ამ ეტაპზე ხელმისაწვდომი არ არის.'}</p>
          </section>
        </main>
        <aside className={styles.competitionSidebar}>
          <section
            className={styles.registrationCard}
            id="registration"
            aria-labelledby="registration-heading"
          >
            <h2 id="registration-heading">
              <LineIcon name="trophy" size={20} /> რეგისტრაცია
            </h2>
            <p className={styles.deadlineLabel}>რეგისტრაციის ბოლო ვადა</p>
            <strong>{formatCompetitionDate(competition?.registration_end ?? null)}</strong>
            {loading && <p role="status">იტვირთება…</p>}
            {loadError && <p role="alert">{loadError}</p>}
            {actionError && <p role="alert">{actionError}</p>}
            {notice && <p role="status">{notice}</p>}
            {application && actionState === 'managed_status' && (
              <p>{getApplicationStatusLabel(application.status)}</p>
            )}
            <button
              className={`${styles.sidebarButton} ${
                actionState === 'registered' ? styles.cancelButton : ''
              }`}
              type="button"
              disabled={
                loading ||
                submitting ||
                Boolean(loadError) ||
                actionState === 'closed' ||
                actionState === 'managed_status'
              }
              onClick={() => void handleAction()}
            >
              {submitting
                ? 'მუშავდება…'
                : getCompetitionActionLabel(actionState, application?.status)}
            </button>
            {application?.status === 'cancelled' && actionState === 'eligible' && (
              <p>გაუქმებული განაცხადის ხელახლა რეგისტრაცია შესაძლებელია რეგისტრაციის პერიოდში.</p>
            )}
          </section>
        </aside>
      </div>
      {cancelDialogOpen && application && competition && (
        <ApplicationCancellationDialog
          competitionName={competition.title}
          showReRegistrationNotice={Boolean(competition.registration_end)}
          isSubmitting={submitting}
          error={cancelError}
          onClose={() => {
            if (!submitting) setCancelDialogOpen(false);
          }}
          onConfirm={confirmCancellation}
        />
      )}
    </>
  );
}

export function AboutPage() {
  return (
    <section className={styles.simplePage}>
      <div className={styles.simpleContainer}>
        <p className={styles.eyebrow}>ჩვენ შესახებ</p>
        <h1>ახალგაზრდა ლიდერთა აკადემია</h1>
        <p className={styles.simpleLead}>
          აკადემიის ოფიციალური აღწერა, მისია და ღირებულებები დაემატება ორგანიზაციისგან ინფორმაციის
          მიღების შემდეგ.
        </p>
      </div>
    </section>
  );
}

export function FAQPage() {
  return (
    <section className={styles.simplePage} id="faq">
      <div className={styles.simpleContainer}>
        <p className={styles.eyebrow}>დახმარება</p>
        <h1>ხშირად დასმული კითხვები</h1>
        <QuestionList items={academyQuestions} />
      </div>
    </section>
  );
}

export function TemporaryPage({ title }: { title: string }) {
  return (
    <section className={styles.simplePage}>
      <div className={styles.simpleContainer}>
        <div className={styles.temporaryCard}>
          <p className={styles.eyebrow}>მალე</p>
          <h1>{title}</h1>
          <p className={styles.simpleLead}>
            ეს გვერდი ამ ეტაპზე მხოლოდ ვიზუალური მონახაზია. ფუნქციონალი დაემატება ცალკე დამტკიცებულ
            ეტაპზე.
          </p>
          <Link className={styles.sidebarButton} to="/">
            მთავარ გვერდზე დაბრუნება
          </Link>
        </div>
      </div>
    </section>
  );
}
