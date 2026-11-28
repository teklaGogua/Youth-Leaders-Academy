import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../features/auth/AuthProvider';
import ApplicationCancellationDialog from '../features/competition/ApplicationCancellationDialog';
import { getCompetitionErrorMessage, useCompetitionRegistration } from '../features/competition/CompetitionRegistrationProvider';
import { chooseFeaturedCompetition, findActiveApplication, formatCompetitionDate, getCompetitionActionLabel, getCompetitionActionState, getApplicationStatusLabel } from '../features/competition/competition.state';
import LineIcon, { type IconName } from '../components/ui/LineIcon';
import styles from './PublicPages.module.scss';

const competitionFacts = [
  { icon: 'calendar', label: 'რეგისტრაციის ბოლო ვადა', value: 'დასაზუსტებელია' },
  { icon: 'users', label: 'მონაწილეები', value: 'დასაზუსტებელია' },
  { icon: 'map-pin', label: 'ჩატარების ფორმატი', value: 'დასაზუსტებელია' },
  { icon: 'clock', label: 'ხანგრძლივობა', value: 'დასაზუსტებელია' },
] as const;

const participationRequirements = [
  'კლასისა და ასაკის მოთხოვნები — დასაზუსტებელია',
  'ასაკობრივი შეზღუდვა — დასაზუსტებელია',
  'მშობლის ან მეურვის თანხმობის წესი — დასაზუსტებელია',
  'ადგილზე მონაწილეობის პირობები — დასაზუსტებელია',
];

const competitionStages = [
  {
    icon: 'calendar',
    title: 'რეგისტრაცია',
    description: 'ონლაინ განაცხადის შევსება და გაგზავნა.',
  },
  {
    icon: 'eye',
    title: 'განაცხადების განხილვა',
    description: 'განაცხადების განხილვის პროცედურა დასაზუსტებელია.',
  },
  {
    icon: 'users',
    title: 'შერჩევის ეტაპი',
    description: 'შერჩევის კრიტერიუმები და ფორმატი დასაზუსტებელია.',
  },
  {
    icon: 'award',
    title: 'შედეგების გამოცხადება',
    description: 'შედეგების გამოქვეყნების თარიღი დასაზუსტებელია.',
  },
] as const;

const requiredInformation = [
  {
    icon: 'user',
    title: 'პირადი მონაცემები',
    description: 'სახელი, გვარი, ასაკი და მოკლე ბიოგრაფია.',
  },
  {
    icon: 'graduation-cap',
    title: 'სასწავლო ინფორმაცია',
    description: 'სკოლა, კლასი და მასწავლებლის სახელი.',
  },
  {
    icon: 'phone',
    title: 'მშობლის კონტაქტი',
    description: 'ტელეფონი, ელფოსტა და თანხმობა.',
  },
] as const;

const competitionQuestions = [
  {
    question: 'ვის შეუძლია კონკურსში მონაწილეობა?',
    answer: 'მონაწილეობის ოფიციალური კრიტერიუმები ჯერ არ არის დადასტურებული.',
  },
  {
    question: 'როგორ გავიგო განაცხადის შედეგი?',
    answer: 'შედეგების მიღების არხი და თარიღი დაზუსტდება.',
  },
  {
    question: 'როდის გაიხსნება რეგისტრაცია?',
    answer: 'რეგისტრაციის დაწყების თარიღი დასაზუსტებელია.',
  },
];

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
  const { user, role } = useAuth();
  const { competitions, applications, registration, legalVersions, loading, loadError, registerForCompetition, cancelApplication } = useCompetitionRegistration();
  const competition = chooseFeaturedCompetition(competitions);
  const application = findActiveApplication(applications, competition?.id);
  const actionState = getCompetitionActionState({ authenticated: Boolean(user), participant: role === 'participant', registration, legalVersions, competition, application });
  const [submitting, setSubmitting] = useState(false);
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false);
  const [cancelError, setCancelError] = useState('');
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');

  function scrollToRegistration() {
    document.getElementById('registration')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  async function handleAction() {
    setActionError('');
    setNotice('');
    if (actionState === 'signed_out' || actionState === 'not_participant') { window.location.assign('/login'); return; }
    if (actionState === 'incomplete') { window.location.assign('/registration'); return; }
    if (actionState === 'guardian_renewal') { window.location.assign('/profile'); return; }
    if (actionState === 'registered') { setCancelError(''); setCancelDialogOpen(true); return; }
    if (actionState !== 'eligible' || !competition) return;
    setSubmitting(true);
    try { await registerForCompetition(competition.id); setNotice('კონკურსზე რეგისტრაცია წარმატებით დასრულდა.'); }
    catch (error) { setActionError(error instanceof Error ? error.message : getCompetitionErrorMessage(error)); }
    finally { setSubmitting(false); }
  }
  async function confirmCancellation() {
    if (!application) return;
    setSubmitting(true); setCancelError('');
    try { await cancelApplication(application.id); setCancelDialogOpen(false); setNotice('კონკურსზე რეგისტრაცია წარმატებით გაუქმდა.'); }
    catch (error) { setCancelError(error instanceof Error ? error.message : getCompetitionErrorMessage(error)); }
    finally { setSubmitting(false); }
  }
  return (
    <>
      <section className={styles.competitionHero}>
        <div className={styles.competitionHeroInner}>
          <nav className={styles.breadcrumbs} aria-label="ნავიგაცია"><Link to="/">მთავარი</Link><span aria-hidden="true">›</span><span>კონკურსი</span></nav>
          <div className={styles.competitionHeroGrid}>
            <div className={styles.competitionHeroCopy}>
              <span className={styles.statusChip}><LineIcon name="check-circle" size={14} />{competition?.status === 'published' ? 'გამოქვეყნებული კონკურსი' : 'კონკურსი'}</span>
              <h1>{competition?.title ?? 'კონკურსი მიუწვდომელია'}</h1>
              <p>{competition?.description ?? 'კონკურსის ინფორმაცია ამ ეტაპზე მიუწვდომელია.'}</p>
              <div className={styles.competitionActions}><button className={styles.accentButton} type="button" onClick={scrollToRegistration}>კონკურსზე რეგისტრაცია</button></div>
              <div className={styles.heroMeta}><span>ბოლო ვადა: {formatCompetitionDate(competition?.registration_end ?? null)}</span><span>საფასური: {competition?.fee === 0 ? 'უფასო' : 'დასაზუსტებელია'}</span></div>
            </div>
            <div className={styles.photoPlaceholder}><span><LineIcon name="camera" size={28} /></span><strong>ახალგაზრდა ლიდერთა აკადემია</strong></div>
          </div>
        </div>
      </section>
      <section className={styles.factsStrip} aria-label="კონკურსის ძირითადი ინფორმაცია">
        <div className={styles.factsGrid}>
          {[
            { icon: 'calendar', label: 'რეგისტრაციის ბოლო ვადა', value: formatCompetitionDate(competition?.registration_end ?? null) },
            { icon: 'users', label: 'მონაწილეები', value: 'დასაზუსტებელია' },
            { icon: 'map-pin', label: 'ჩატარების ფორმატი', value: 'დასაზუსტებელია' },
            { icon: 'clock', label: 'კონკურსის თარიღი', value: formatCompetitionDate(competition?.event_date ?? null) },
          ].map((fact) => <article className={styles.factCard} key={fact.label}><span className={styles.factIcon}><LineIcon name={fact.icon as IconName} size={20} /></span><div><h2>{fact.label}</h2><p>{fact.value}</p></div></article>)}
        </div>
      </section>
      <div className={styles.competitionContent}>
        <main className={styles.competitionMain}><section className={styles.detailSection}><SectionHeading icon="info">კონკურსის შესახებ</SectionHeading><p>{competition?.description ?? 'კონკურსის აღწერა ამ ეტაპზე ხელმისაწვდომი არ არის.'}</p></section></main>
        <aside className={styles.competitionSidebar}>
          <section className={styles.registrationCard} id="registration" aria-labelledby="registration-heading">
            <h2 id="registration-heading"><LineIcon name="trophy" size={20} /> რეგისტრაცია</h2>
            <p className={styles.deadlineLabel}>რეგისტრაციის ბოლო ვადა</p><strong>{formatCompetitionDate(competition?.registration_end ?? null)}</strong>
            {loading && <p role="status">იტვირთება…</p>}
            {loadError && <p role="alert">{loadError}</p>}
            {actionError && <p role="alert">{actionError}</p>}
            {notice && <p role="status">{notice}</p>}
            {application && actionState === 'managed_status' && <p>{getApplicationStatusLabel(application.status)}</p>}
            <button className={styles.sidebarButton} type="button" disabled={loading || submitting || actionState === 'closed' || actionState === 'managed_status'} onClick={() => void handleAction()}>{submitting ? 'მუშავდება…' : getCompetitionActionLabel(actionState, application?.status)}</button>
            {application?.status === 'cancelled' && actionState === 'eligible' && <p>გაუქმებული განაცხადის ხელახლა რეგისტრაცია შესაძლებელია რეგისტრაციის პერიოდში.</p>}
          </section>
        </aside>
      </div>
      {cancelDialogOpen && application && competition && <ApplicationCancellationDialog competitionName={competition.title} showReRegistrationNotice={Boolean(competition.registration_end)} isSubmitting={submitting} error={cancelError} onClose={() => { if (!submitting) setCancelDialogOpen(false); }} onConfirm={confirmCancellation} />}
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
