import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { supabase } from '../../lib/supabase';
import { isSameGuardianEmail, SAME_GUARDIAN_EMAIL_MESSAGE } from './guardian-verification';
import AcademyLogo from '../../components/branding/AcademyLogo';
import LineIcon from '../../components/ui/LineIcon';
import styles from './StudentCabinetPage.module.scss';

type CabinetProfile = {
  studentFirstName: string;
  studentLastName: string;
  studentEmail: string;
  studentPhone: string;
  avatarUrl: string;
  school: string;
  grade: string;
  registeredAt: string;
  parentFullName: string;
  parentPhone: string;
  parentEmail: string;
  parentRelation: string;
  guardianConsentConfirmed: boolean;
};

type FormErrors = Partial<Record<keyof CabinetProfile, string>>;

type StageVisualStatus = 'passed' | 'rejected' | 'pending';

type CompetitionStageItem = {
  stage: 1 | 2 | 3;
  title: string;
  subtitle: string;
  description: string;
  status: StageVisualStatus;
  badgeText: string;
  resultLabel: string;
  metaNote: string;
};

const navLinks = [
  { to: '/', label: 'მთავარი' },
  { to: '/competition', label: 'კონკურსი' },
  { to: '/about', label: 'შესახებ' },
  { to: '/faq', label: 'კითხვები' },
  { to: '/#contact', label: 'კონტაქტი' },
  { to: '/cabinet', label: 'კაბინეტი' },
];

const emptyProfile: CabinetProfile = {
  studentFirstName: '',
  studentLastName: '',
  studentEmail: '',
  studentPhone: '',
  avatarUrl: '',
  school: '',
  grade: '',
  registeredAt: '',
  parentFullName: '',
  parentPhone: '',
  parentEmail: '',
  parentRelation: 'მშობელი / მეურვე',
  guardianConsentConfirmed: false,
};

function readSafeText(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  return typeof value === 'string' ? value.trim() : '';
}

function readSafeAvatarUrl(record: Record<string, unknown>): string {
  const raw = readSafeText(record, 'avatar_url') || readSafeText(record, 'picture');
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

function splitFullName(fullName: string): { firstName: string; lastName: string } {
  const clean = fullName.trim();
  if (!clean) return { firstName: '', lastName: '' };
  const parts = clean.split(/\s+/);
  return {
    firstName: parts[0] ?? '',
    lastName: parts.slice(1).join(' '),
  };
}

function formatDateLabel(rawDate: string): string {
  if (!rawDate) return '';
  const parsed = new Date(rawDate);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toLocaleDateString('ka-GE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

function validateProfile(values: CabinetProfile): FormErrors {
  const errors: FormErrors = {};
  if (!values.studentFirstName.trim()) {
    errors.studentFirstName = 'მიუთითეთ მოსწავლის სახელი';
  }
  if (!values.studentLastName.trim()) {
    errors.studentLastName = 'მიუთითეთ მოსწავლის გვარი';
  }
  if (
    !values.studentEmail.trim() ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.studentEmail.trim())
  ) {
    errors.studentEmail = 'მიუთითეთ სწორი ელფოსტა';
  }
  if (!values.parentFullName.trim()) {
    errors.parentFullName = 'მიუთითეთ მშობლის / მეურვის სახელი და გვარი';
  }
  if (!values.parentPhone.trim() || !/^[+\d\s()-]{6,25}$/.test(values.parentPhone.trim())) {
    errors.parentPhone = 'მიუთითეთ საკონტაქტო ტელეფონი';
  }
  if (
    values.parentEmail.trim() &&
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.parentEmail.trim())
  ) {
    errors.parentEmail = 'მიუთითეთ სწორი ელფოსტა';
  }
  return errors;
}

function buildStagesFromUserState(params: {
  hasRegistration: boolean;
  completedRegistration: boolean;
  appStatus: string | null;
}): CompetitionStageItem[] {
  const { hasRegistration, completedRegistration, appStatus } = params;

  const stageOnePassed =
    completedRegistration ||
    appStatus === 'registered' ||
    appStatus === 'approved' ||
    appStatus === 'pending';

  const stageOneStatus: StageVisualStatus =
    appStatus === 'rejected' ? 'rejected' : stageOnePassed ? 'passed' : 'pending';

  const stageOneBadge =
    stageOneStatus === 'passed'
      ? 'დადასტურებული'
      : stageOneStatus === 'rejected'
        ? 'ვერ მოხვდა'
        : hasRegistration
          ? 'მოლოდინში'
          : 'შესავსები';

  const stageOneResult =
    stageOneStatus === 'passed'
      ? '1-ლი ეტაპი: დადასტურებული'
      : stageOneStatus === 'rejected'
        ? '1-ლი ეტაპი: ვერ მოხვდა'
        : '1-ლი ეტაპი: მოლოდინშია';

  const stageTwoStatus: StageVisualStatus =
    appStatus === 'approved'
      ? 'passed'
      : appStatus === 'rejected' || stageOneStatus === 'rejected'
        ? 'rejected'
        : 'pending';

  const stageTwoBadge =
    stageTwoStatus === 'passed'
      ? 'შერჩეული'
      : stageTwoStatus === 'rejected'
        ? 'ვერ მოხვდა'
        : 'მოლოდინში';

  const stageThreeStatus: StageVisualStatus =
    appStatus === 'approved'
      ? 'passed'
      : appStatus === 'rejected' || stageTwoStatus === 'rejected'
        ? 'rejected'
        : 'pending';

  const stageThreeBadge =
    stageThreeStatus === 'passed'
      ? 'დასრულებული'
      : stageThreeStatus === 'rejected'
        ? 'ვერ მოხვდა'
        : 'მოლოდინში';

  return [
    {
      stage: 1,
      title: 'ეტაპი 1',
      subtitle: 'რეგისტრაცია და საწყისი გადამოწმება',
      description: 'მონაცემების რეგისტრაცია და სტატუსის გადამოწმება.',
      status: stageOneStatus,
      badgeText: stageOneBadge,
      resultLabel: stageOneResult,
      metaNote:
        stageOneStatus === 'passed'
          ? 'სარეგისტრაციო მონაცემები დადასტურებულია'
          : 'განაცხადის სტატუსი განახლდება ბაზიდან',
    },
    {
      stage: 2,
      title: 'ეტაპი 2',
      subtitle: 'განაცხადის განხილვა და შერჩევა',
      description: 'კონკურსის განაცხადის დეტალური განხილვა და შერჩევა.',
      status: stageTwoStatus,
      badgeText: stageTwoBadge,
      resultLabel:
        stageTwoStatus === 'passed'
          ? 'მე-2 ეტაპი: შერჩეული'
          : stageTwoStatus === 'rejected'
            ? 'მე-2 ეტაპი: ვერ მოხვდა'
            : 'მე-2 ეტაპი: მოლოდინშია',
      metaNote: 'შედეგები გამოჩნდება დადასტურების შემდეგ',
    },
    {
      stage: 3,
      title: 'ეტაპი 3',
      subtitle: 'ფინალური ეტაპი და საბოლოო შედეგები',
      description: 'ფინალური ეტაპი, დადასტურება და საბოლოო შედეგები.',
      status: stageThreeStatus,
      badgeText: stageThreeBadge,
      resultLabel:
        stageThreeStatus === 'passed'
          ? 'მე-3 ეტაპი: დასრულებული'
          : stageThreeStatus === 'rejected'
            ? 'მე-3 ეტაპი: ვერ მოხვდა'
            : 'მე-3 ეტაპი: მოლოდინშია',
      metaNote: 'დამოკიდებულია წინა ეტაპების შედეგზე',
    },
  ];
}

export default function StudentCabinetPage() {
  const { pathname } = useLocation();
  const { user } = useAuth();
  const [profile, setProfile] = useState<CabinetProfile>(emptyProfile);
  const [hasRegistration, setHasRegistration] = useState(false);
  const [completedRegistration, setCompletedRegistration] = useState(false);
  const [latestAppStatus, setLatestAppStatus] = useState<string | null>(null);
  const [latestAppUpdatedAt, setLatestAppUpdatedAt] = useState<string>('');
  const [loadingCabinet, setLoadingCabinet] = useState(false);
  const [errors, setErrors] = useState<FormErrors>({});
  const [editingSection, setEditingSection] = useState<'student' | 'guardian' | null>(null);
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    let active = true;

    async function loadCurrentUserCabinet() {
      if (!user?.id) {
        if (active) {
          setProfile(emptyProfile);
          setHasRegistration(false);
          setCompletedRegistration(false);
          setLatestAppStatus(null);
          setLatestAppUpdatedAt('');
          setLoadingCabinet(false);
        }
        return;
      }

      if (active) {
        setLoadingCabinet(true);
      }

      const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
      const metaFullName = readSafeText(meta, 'full_name') || readSafeText(meta, 'name');
      const fallbackName = splitFullName(metaFullName);

      const authBaseline: CabinetProfile = {
        studentFirstName: readSafeText(meta, 'first_name') || fallbackName.firstName,
        studentLastName: readSafeText(meta, 'last_name') || fallbackName.lastName,
        studentEmail: typeof user.email === 'string' ? user.email.trim() : '',
        studentPhone: readSafeText(meta, 'phone'),
        avatarUrl: readSafeAvatarUrl(meta),
        school: readSafeText(meta, 'school'),
        grade: readSafeText(meta, 'grade'),
        registeredAt: '',
        parentFullName: readSafeText(meta, 'guardian_full_name'),
        parentPhone: readSafeText(meta, 'guardian_phone'),
        parentEmail: readSafeText(meta, 'guardian_email'),
        parentRelation: 'მშობელი / მეურვე',
        guardianConsentConfirmed: false,
      };

      if (active) {
        setProfile(authBaseline);
      }

      if (!supabase) {
        if (active) {
          setLoadingCabinet(false);
        }
        return;
      }

      try {
        const { data: regRow, error: regError } = await supabase
          .from('participant_registrations')
          .select(
            'first_name, last_name, school, grade, guardian_full_name, guardian_phone, guardian_email, parental_consent_at, completed_at, created_at',
          )
          .eq('user_id', user.id)
          .maybeSingle();

        if (!active) return;

        let resolvedFirstName = authBaseline.studentFirstName;
        let resolvedLastName = authBaseline.studentLastName;
        let resolvedSchool = authBaseline.school;
        let resolvedGrade = authBaseline.grade;
        let resolvedParentName = authBaseline.parentFullName;
        let resolvedParentPhone = authBaseline.parentPhone;
        let resolvedParentEmail = authBaseline.parentEmail;
        let resolvedRegisteredAt = '';
        let resolvedConsent = false;

        if (!regError && regRow) {
          setHasRegistration(true);
          setCompletedRegistration(Boolean(regRow.completed_at));
          resolvedFirstName = regRow.first_name?.trim() || resolvedFirstName;
          resolvedLastName = regRow.last_name?.trim() || resolvedLastName;
          resolvedSchool = regRow.school?.trim() || resolvedSchool;
          resolvedGrade = regRow.grade?.trim() || resolvedGrade;
          resolvedParentName = regRow.guardian_full_name?.trim() || resolvedParentName;
          resolvedParentPhone = regRow.guardian_phone?.trim() || resolvedParentPhone;
          resolvedParentEmail = regRow.guardian_email?.trim() || resolvedParentEmail;
          resolvedRegisteredAt = regRow.created_at || '';
          resolvedConsent = Boolean(regRow.parental_consent_at);
        }

        const { data: participantRow } = await supabase
          .from('participants')
          .select(
            'id, first_name, last_name, school, grade, parent_contact_name, parent_contact_phone, parent_contact_email',
          )
          .eq('user_id', user.id)
          .maybeSingle();

        if (!active) return;

        if (participantRow) {
          resolvedFirstName = participantRow.first_name?.trim() || resolvedFirstName;
          resolvedLastName = participantRow.last_name?.trim() || resolvedLastName;
          resolvedSchool = participantRow.school?.trim() || resolvedSchool;
          resolvedGrade = participantRow.grade?.trim() || resolvedGrade;
          resolvedParentName = participantRow.parent_contact_name?.trim() || resolvedParentName;
          resolvedParentPhone = participantRow.parent_contact_phone?.trim() || resolvedParentPhone;
          resolvedParentEmail = participantRow.parent_contact_email?.trim() || resolvedParentEmail;

          const { data: apps } = await supabase
            .from('applications')
            .select('status, updated_at, created_at')
            .eq('participant_id', participantRow.id)
            .order('created_at', { ascending: false })
            .limit(1);

          if (active && apps && apps.length > 0) {
            setLatestAppStatus(apps[0].status);
            setLatestAppUpdatedAt(apps[0].updated_at || apps[0].created_at || '');
          }
        }

        if (active) {
          setProfile({
            studentFirstName: resolvedFirstName,
            studentLastName: resolvedLastName,
            studentEmail:
              typeof user.email === 'string' ? user.email.trim() : authBaseline.studentEmail,
            studentPhone: authBaseline.studentPhone,
            avatarUrl: authBaseline.avatarUrl,
            school: resolvedSchool,
            grade: resolvedGrade,
            registeredAt: resolvedRegisteredAt,
            parentFullName: resolvedParentName,
            parentPhone: resolvedParentPhone,
            parentEmail: resolvedParentEmail,
            parentRelation: 'მშობელი / მეურვე',
            guardianConsentConfirmed: resolvedConsent,
          });
        }
      } finally {
        if (active) {
          setLoadingCabinet(false);
        }
      }
    }

    void loadCurrentUserCabinet();
    return () => {
      active = false;
    };
  }, [user]);

  function handleChange(field: keyof CabinetProfile, value: string | boolean) {
    setProfile((prev) => ({ ...prev, [field]: value }));
    if (typeof value === 'string' && errors[field as keyof FormErrors]) {
      setErrors((prev) => ({ ...prev, [field]: undefined }));
    }
  }

  function startEditing(section: 'student' | 'guardian') {
    setStatusMessage('');
    setErrorMessage('');
    setEditingSection(section);
    const targetId =
      section === 'guardian' ? 'cabinet-guardian-section' : 'cabinet-profile-section';
    document.getElementById(targetId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setStatusMessage('');
    setErrorMessage('');

    const cleanGuardianEmail = profile.parentEmail.trim();
    const cleanStudentEmail = profile.studentEmail.trim();

    if (
      cleanGuardianEmail &&
      isSameGuardianEmail(cleanGuardianEmail, cleanStudentEmail || user?.email)
    ) {
      setErrorMessage(SAME_GUARDIAN_EMAIL_MESSAGE);
      return;
    }

    const validationErrors = validateProfile(profile);
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      setErrorMessage('გთხოვთ შეამოწმოთ სავალდებულო ველები.');
      return;
    }

    setSaving(true);
    try {
      if (supabase && user?.id) {
        const { error: guardianError } = await supabase.rpc('update_participant_profile', {
          p_section: 'guardian',
          p_payload: {
            guardianFullName: profile.parentFullName.trim(),
            guardianPhone: profile.parentPhone.trim(),
            guardianEmail: cleanGuardianEmail,
          },
        });
        if (guardianError) throw guardianError;
      }
      setEditingSection(null);
      setStatusMessage('პროფილის მონაცემები განახლდა.');
    } catch {
      setErrorMessage('მონაცემების შენახვისას დაფიქსირდა შეცდომა.');
    } finally {
      setSaving(false);
    }
  }

  const fullName = [profile.studentFirstName.trim(), profile.studentLastName.trim()]
    .filter(Boolean)
    .join(' ');
  const displayName = fullName || 'სტუდენტი';

  const hasAllRequiredProfileFields = Boolean(
    fullName &&
      profile.studentEmail.trim() &&
      profile.parentFullName.trim() &&
      profile.parentPhone.trim(),
  );

  const stages = buildStagesFromUserState({
    hasRegistration,
    completedRegistration,
    appStatus: latestAppStatus,
  });

  const passedCount = stages.filter((s) => s.status === 'passed').length;
  const stageOne = stages[0];
  const schoolAndGrade = [profile.school.trim(), profile.grade.trim()].filter(Boolean).join(', ');
  const formattedRegDate = formatDateLabel(profile.registeredAt);
  const formattedAppUpdate = formatDateLabel(latestAppUpdatedAt);

  const radius = 40;
  const circumference = 2 * Math.PI * radius;
  const progressRatio = passedCount / stages.length;
  const strokeDashoffset = circumference - progressRatio * circumference;

  return (
    <main className={styles.page}>
      <nav aria-label="ძირითადი ნავიგაცია" className={styles.topNav}>
        <div className={styles.topNavInner}>
          <Link to="/" className={styles.brandLink}>
            <AcademyLogo variant="compact" />
            <span>ახალგაზრდა ლიდერთა აკადემია</span>
          </Link>
          <ul className={styles.navList}>
            {navLinks.map((item) => {
              const targetPath = item.to.split('#')[0] || '/';
              const isHighlighted =
                targetPath === '/cabinet'
                  ? pathname.startsWith('/cabinet')
                  : pathname === targetPath;

              return (
                <li key={item.to}>
                  <Link
                    to={item.to}
                    className={
                      isHighlighted ? `${styles.navLink} ${styles.activeNavLink}` : styles.navLink
                    }
                    aria-current={isHighlighted ? 'page' : undefined}
                  >
                    {item.label}
                  </Link>
                </li>
              );
            })}
          </ul>
          <Link to="/cabinet" className={styles.navUserChip}>
            <LineIcon name="user" size={16} />
            <span>{displayName}</span>
          </Link>
        </div>
      </nav>

      <div className={styles.wrap}>
        <Link to="/" className={styles.back}>
          ‹ მთავარ გვერდზე დაბრუნება
        </Link>

        <header className={styles.hero}>
          <div className={styles.heroLeft}>
            <span className={styles.avatar}>
              {profile.avatarUrl ? (
                <img
                  src={profile.avatarUrl}
                  alt={displayName}
                  style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: '50%' }}
                />
              ) : (
                <LineIcon name="user" size={32} />
              )}
            </span>
            <div className={styles.heroContent}>
              <p className={styles.heroEyebrow}>სტუდენტის კაბინეტი</p>
              <h1>{displayName}</h1>
              <span className={styles.heroPill}>
                1-ლი ეტაპი: {stageOne.badgeText}
              </span>
            </div>
          </div>

          <div className={styles.heroRight}>
            <div className={styles.scoreRingWrap}>
              <svg className={styles.scoreRingSvg} viewBox="0 0 96 96" aria-hidden="true">
                <circle className={styles.scoreRingBg} cx="48" cy="48" r={radius} />
                <circle
                  className={styles.scoreRingProgress}
                  cx="48"
                  cy="48"
                  r={radius}
                  strokeDasharray={circumference}
                  strokeDashoffset={strokeDashoffset}
                />
              </svg>
              <div className={styles.scoreRingText}>
                <strong>
                  {passedCount}/{stages.length}
                </strong>
                <span>ეტაპი</span>
              </div>
            </div>
            <div className={styles.heroProgressText}>
              <strong>
                {passedCount} / {stages.length} ეტაპი
              </strong>
              <span>{stageOne.resultLabel}</span>
              {formattedAppUpdate && (
                <small className={styles.heroMetaDate}>განახლება: {formattedAppUpdate}</small>
              )}
            </div>
          </div>
        </header>

        {errorMessage && (
          <div role="alert" className={styles.errorBox}>
            {errorMessage}
          </div>
        )}

        {statusMessage && (
          <div role="status" className={styles.noticeBox}>
            {statusMessage}
          </div>
        )}

        <section
          id="cabinet-stages-section"
          className={styles.card}
          aria-labelledby="cabinet-stages-heading"
        >
          <div className={styles.cardHeader}>
            <div>
              <h2 id="cabinet-stages-heading">კონკურსის ეტაპები და სტატუსი</h2>
            </div>
          </div>

          <div className={styles.stageBars} aria-hidden="true">
            {stages.map((item) => {
              const barClass =
                item.status === 'passed'
                  ? `${styles.stageBar} ${styles.barPassed}`
                  : item.status === 'rejected'
                    ? `${styles.stageBar} ${styles.barDanger}`
                    : `${styles.stageBar} ${styles.barPending}`;
              return <span key={item.stage} className={barClass} />;
            })}
          </div>

          <div className={styles.stepper}>
            {stages.map((item) => {
              const cardClass =
                item.status === 'passed'
                  ? `${styles.stepItem} ${styles.stepPassed}`
                  : item.status === 'rejected'
                    ? `${styles.stepItem} ${styles.stepNotSelected}`
                    : `${styles.stepItem} ${styles.stepPending}`;

              const iconClass =
                item.status === 'passed'
                  ? `${styles.stepIcon} ${styles.iconPassed}`
                  : item.status === 'rejected'
                    ? `${styles.stepIcon} ${styles.iconDanger}`
                    : `${styles.stepIcon} ${styles.iconPending}`;

              const badgeClass =
                item.status === 'passed'
                  ? `${styles.badge} ${styles.success}`
                  : item.status === 'rejected'
                    ? `${styles.badge} ${styles.danger}`
                    : `${styles.badge} ${styles.info}`;

              const iconSymbol =
                item.status === 'passed' ? '✓' : item.status === 'rejected' ? '✕' : '◷';

              return (
                <article className={cardClass} key={item.stage}>
                  <div className={styles.stepHeader}>
                    <span className={iconClass} aria-hidden="true">
                      {iconSymbol}
                    </span>
                    <span className={badgeClass}>{item.badgeText}</span>
                  </div>

                  <div className={styles.stepMeta}>
                    <span>ეტაპი {item.stage}</span>
                    <h3>{item.subtitle}</h3>
                  </div>

                  <p className={styles.stepDescription}>{item.description}</p>

                  <div className={styles.stepFooter}>
                    <div>
                      სტატუსი: <strong>{item.resultLabel}</strong>
                    </div>
                    <small>{item.metaNote}</small>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        <div className={styles.profileCardsGrid}>
          <section
            id="cabinet-profile-section"
            className={styles.card}
            aria-labelledby="cabinet-student-heading"
          >
            <div className={styles.cardHeader}>
              <div className={styles.sectionTitleGroup}>
                <span className={styles.sectionIcon} aria-hidden="true">
                  <LineIcon name="user" size={18} />
                </span>
                <div>
                  <h2 id="cabinet-student-heading">სტუდენტის პირადი მონაცემები</h2>
                  <p className={styles.sectionSubtitle}>მოსწავლის სახელი, გვარი და საკონტაქტო</p>
                </div>
              </div>

              {editingSection !== 'student' && (
                <button
                  type="button"
                  className={styles.editButton}
                  onClick={() => startEditing('student')}
                >
                  ✎ რედაქტირება
                </button>
              )}
            </div>

            {editingSection === 'student' ? (
              <form className={styles.form} onSubmit={handleSave} noValidate>
                <label className={styles.field}>
                  <span>მოსწავლის სახელი *</span>
                  <input
                    type="text"
                    value={profile.studentFirstName}
                    onChange={(e) => handleChange('studentFirstName', e.target.value)}
                  />
                  {errors.studentFirstName && (
                    <span className={styles.fieldError}>{errors.studentFirstName}</span>
                  )}
                </label>

                <label className={styles.field}>
                  <span>მოსწავლის გვარი *</span>
                  <input
                    type="text"
                    value={profile.studentLastName}
                    onChange={(e) => handleChange('studentLastName', e.target.value)}
                  />
                  {errors.studentLastName && (
                    <span className={styles.fieldError}>{errors.studentLastName}</span>
                  )}
                </label>

                <label className={styles.field}>
                  <span>მოსწავლის ელფოსტა *</span>
                  <input
                    type="email"
                    value={profile.studentEmail}
                    onChange={(e) => handleChange('studentEmail', e.target.value)}
                  />
                  {errors.studentEmail && (
                    <span className={styles.fieldError}>{errors.studentEmail}</span>
                  )}
                </label>

                <label className={styles.field}>
                  <span>სკოლა</span>
                  <input
                    type="text"
                    value={profile.school}
                    onChange={(e) => handleChange('school', e.target.value)}
                  />
                </label>

                <label className={styles.field}>
                  <span>კლასი</span>
                  <input
                    type="text"
                    value={profile.grade}
                    onChange={(e) => handleChange('grade', e.target.value)}
                  />
                </label>

                <label className={styles.field}>
                  <span>ტელეფონის ნომერი</span>
                  <input
                    type="tel"
                    value={profile.studentPhone}
                    onChange={(e) => handleChange('studentPhone', e.target.value)}
                  />
                </label>

                <div className={styles.actions}>
                  <button
                    type="button"
                    className={styles.secondaryButton}
                    disabled={saving}
                    onClick={() => {
                      setErrors({});
                      setErrorMessage('');
                      setEditingSection(null);
                    }}
                  >
                    გაუქმება
                  </button>
                  <button type="submit" className={styles.primaryButton} disabled={saving}>
                    {saving ? 'ინახება…' : 'შენახვა'}
                  </button>
                </div>
              </form>
            ) : (
              <dl className={styles.detailsGrid}>
                <div className={styles.detailTile}>
                  <dt>სახელი და გვარი</dt>
                  <dd>
                    {fullName ? (
                      fullName
                    ) : loadingCabinet ? (
                      '…'
                    ) : (
                      <button
                        type="button"
                        className={styles.addInlineBtn}
                        onClick={() => startEditing('student')}
                      >
                        + დაამატეთ
                      </button>
                    )}
                  </dd>
                </div>

                <div className={styles.detailTile}>
                  <dt>ელფოსტა</dt>
                  <dd>
                    {profile.studentEmail ? (
                      profile.studentEmail
                    ) : loadingCabinet ? (
                      '…'
                    ) : (
                      <button
                        type="button"
                        className={styles.addInlineBtn}
                        onClick={() => startEditing('student')}
                      >
                        + დაამატეთ
                      </button>
                    )}
                  </dd>
                </div>

                <div className={styles.detailTile}>
                  <dt>სკოლა და კლასი</dt>
                  <dd>{schoolAndGrade || (loadingCabinet ? '…' : '—')}</dd>
                </div>

                <div className={styles.detailTile}>
                  <dt>რეგისტრაციის თარიღი</dt>
                  <dd>{formattedRegDate || (loadingCabinet ? '…' : '—')}</dd>
                </div>
              </dl>
            )}
          </section>

          <section
            id="cabinet-guardian-section"
            className={styles.card}
            aria-labelledby="cabinet-guardian-heading"
          >
            <div className={styles.cardHeader}>
              <div className={styles.sectionTitleGroup}>
                <span className={styles.sectionIcon} aria-hidden="true">
                  <LineIcon name="user" size={18} />
                </span>
                <div>
                  <h2 id="cabinet-guardian-heading">მშობლის / მეურვის ინფორმაცია</h2>
                  <p className={styles.sectionSubtitle}>საკონტაქტო მონაცემები და თანხმობა</p>
                </div>
              </div>

              {editingSection !== 'guardian' && (
                <button
                  type="button"
                  className={styles.editButton}
                  onClick={() => startEditing('guardian')}
                >
                  ✎ რედაქტირება
                </button>
              )}
            </div>

            {editingSection === 'guardian' ? (
              <form className={styles.form} onSubmit={handleSave} noValidate>
                <label className={styles.field}>
                  <span>მშობლის / მეურვის სახელი და გვარი *</span>
                  <input
                    type="text"
                    value={profile.parentFullName}
                    onChange={(e) => handleChange('parentFullName', e.target.value)}
                  />
                  {errors.parentFullName && (
                    <span className={styles.fieldError}>{errors.parentFullName}</span>
                  )}
                </label>

                <label className={styles.field}>
                  <span>საკონტაქტო ტელეფონი *</span>
                  <input
                    type="tel"
                    value={profile.parentPhone}
                    onChange={(e) => handleChange('parentPhone', e.target.value)}
                  />
                  {errors.parentPhone && (
                    <span className={styles.fieldError}>{errors.parentPhone}</span>
                  )}
                </label>

                <label className={styles.field}>
                  <span>ელფოსტა</span>
                  <input
                    type="email"
                    value={profile.parentEmail}
                    onChange={(e) => handleChange('parentEmail', e.target.value)}
                  />
                  {errors.parentEmail && (
                    <span className={styles.fieldError}>{errors.parentEmail}</span>
                  )}
                </label>

                <label className={styles.field}>
                  <span>კავშირი</span>
                  <input
                    type="text"
                    value={profile.parentRelation}
                    onChange={(e) => handleChange('parentRelation', e.target.value)}
                  />
                </label>

                <div className={styles.actions}>
                  <button
                    type="button"
                    className={styles.secondaryButton}
                    disabled={saving}
                    onClick={() => {
                      setErrors({});
                      setErrorMessage('');
                      setEditingSection(null);
                    }}
                  >
                    გაუქმება
                  </button>
                  <button type="submit" className={styles.primaryButton} disabled={saving}>
                    {saving ? 'ინახება…' : 'შენახვა'}
                  </button>
                </div>
              </form>
            ) : (
              <dl className={styles.detailsGrid}>
                <div className={styles.detailTile}>
                  <dt>მშობლის სახელი და გვარი</dt>
                  <dd>
                    {profile.parentFullName ? (
                      profile.parentFullName
                    ) : loadingCabinet ? (
                      '…'
                    ) : (
                      <button
                        type="button"
                        className={styles.addInlineBtn}
                        onClick={() => startEditing('guardian')}
                      >
                        + დაამატეთ
                      </button>
                    )}
                  </dd>
                </div>

                <div className={styles.detailTile}>
                  <dt>საკონტაქტო ტელეფონი</dt>
                  <dd>
                    {profile.parentPhone ? (
                      profile.parentPhone
                    ) : loadingCabinet ? (
                      '…'
                    ) : (
                      <button
                        type="button"
                        className={styles.addInlineBtn}
                        onClick={() => startEditing('guardian')}
                      >
                        + დაამატეთ
                      </button>
                    )}
                  </dd>
                </div>

                <div className={styles.detailTile}>
                  <dt>ელფოსტა</dt>
                  <dd>{profile.parentEmail || (loadingCabinet ? '…' : '—')}</dd>
                </div>

                <div className={styles.detailTile}>
                  <dt>მშობლის თანხმობა</dt>
                  <dd>
                    {profile.guardianConsentConfirmed
                      ? '✓ თანხმობა დადასტურებულია'
                      : 'მოლოდინშია'}
                  </dd>
                </div>
              </dl>
            )}
          </section>
        </div>

        <div className={styles.bottomActionsRow}>
          {!loadingCabinet && !hasAllRequiredProfileFields && (
            <div className={styles.sideCard}>
              <div className={styles.sideCardHeader}>
                <span className={styles.sideIconBox} aria-hidden="true">
                  ◷
                </span>
                <h3>შემდეგი ნაბიჯი</h3>
              </div>
              <p className={styles.sideCardText}>
                შეავსეთ სავალდებულო პირადი და მშობლის მონაცემები.
              </p>
              <button
                type="button"
                className={styles.sidePrimaryBtn}
                onClick={() => startEditing('student')}
              >
                პროფილის შევსება
              </button>
            </div>
          )}

          <div className={`${styles.sideCard} ${styles.supportCard}`}>
            <div className={styles.sideCardHeader}>
              <span className={styles.sideIconBox} aria-hidden="true">
                ?
              </span>
              <h3>გჭირდებათ დახმარება?</h3>
            </div>
            <p className={styles.sideCardText}>
              დაგვიკავშირდით და უმოკლეს დროში გიპასუხებთ.
            </p>
            <Link to="/#contact" className={styles.supportBtn}>
              დახმარება
            </Link>
          </div>
        </div>
      </div>

      <footer className={styles.footer}>
        <div className={styles.footerInner}>
          <strong>ახალგაზრდა ლიდერთა აკადემია</strong>
          <nav aria-label="დამატებითი ნავიგაცია" className={styles.footerNav}>
            <Link to="/competition">კონკურსი</Link>
            <Link to="/about">აკადემიის შესახებ</Link>
            <Link to="/#contact">კონტაქტი</Link>
          </nav>
          <span className={styles.footerCopy}>© დროებითი ტექსტი</span>
        </div>
      </footer>

      <button
        className={styles.chatLauncher}
        type="button"
        aria-label="დახმარება — ჩატბოტი მოგვიანებით დაემატება"
        title="ჩატბოტის ფუნქცია მოგვიანებით დაემატება"
        disabled
      >
        <span aria-hidden="true" />
        დახმარება
      </button>
    </main>
  );
}