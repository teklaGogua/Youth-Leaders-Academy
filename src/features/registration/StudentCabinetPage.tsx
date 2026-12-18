import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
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
  avatarUrl: string;
  school: string;
  grade: string;
  parentFullName: string;
  parentPhone: string;
  parentEmail: string;
};

type FormErrors = Partial<Record<keyof CabinetProfile, string>>;

type StageVisualStatus = 'passed' | 'rejected' | 'pending';

type CompetitionStageItem = {
  stage: 1 | 2 | 3;
  title: string;
  description: string;
  status: StageVisualStatus;
  badgeText: string;
  resultLabel: string;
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
  avatarUrl: '',
  school: '',
  grade: '',
  parentFullName: '',
  parentPhone: '',
  parentEmail: '',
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
    errors.parentFullName = 'მიუთითეთ მშობლის/მეურვის სახელი და გვარი';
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
      ? 'მოხვდა'
      : stageOneStatus === 'rejected'
        ? 'ვერ მოხვდა'
        : hasRegistration
          ? 'მოლოდინში'
          : 'შესავსები';

  const stageOneResult =
    stageOneStatus === 'passed'
      ? '1-ლი ეტაპი: მოხვდა'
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
      ? 'მოხვდა'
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
      ? 'მოხვდა'
      : stageThreeStatus === 'rejected'
        ? 'ვერ მოხვდა'
        : 'მოლოდინში';

  return [
    {
      stage: 1,
      title: 'ეტაპი 1',
      description: 'მონაცემების რეგისტრაცია და საწყისი გადამოწმება',
      status: stageOneStatus,
      badgeText: stageOneBadge,
      resultLabel: stageOneResult,
    },
    {
      stage: 2,
      title: 'ეტაპი 2',
      description: 'კონკურსის განაცხადის განხილვა და შერჩევა',
      status: stageTwoStatus,
      badgeText: stageTwoBadge,
      resultLabel:
        stageTwoStatus === 'passed'
          ? 'მე-2 ეტაპი: მოხვდა'
          : stageTwoStatus === 'rejected'
            ? 'მე-2 ეტაპი: ვერ მოხვდა'
            : 'მე-2 ეტაპი: მოლოდინშია',
    },
    {
      stage: 3,
      title: 'ეტაპი 3',
      description: 'ფინალური ეტაპი და საბოლოო შედეგები',
      status: stageThreeStatus,
      badgeText: stageThreeBadge,
      resultLabel:
        stageThreeStatus === 'passed'
          ? 'მე-3 ეტაპი: მოხვდა'
          : stageThreeStatus === 'rejected'
            ? 'მე-3 ეტაპი: ვერ მოხვდა'
            : 'მე-3 ეტაპი: მოლოდინშია',
    },
  ];
}

export default function StudentCabinetPage() {
  const { user } = useAuth();
  const [profile, setProfile] = useState<CabinetProfile>(emptyProfile);
  const [hasRegistration, setHasRegistration] = useState(false);
  const [completedRegistration, setCompletedRegistration] = useState(false);
  const [latestAppStatus, setLatestAppStatus] = useState<string | null>(null);
  const [loadingCabinet, setLoadingCabinet] = useState(false);
  const [errors, setErrors] = useState<FormErrors>({});
  const [isEditing, setIsEditing] = useState(false);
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
        avatarUrl: readSafeAvatarUrl(meta),
        school: readSafeText(meta, 'school'),
        grade: readSafeText(meta, 'grade'),
        parentFullName: readSafeText(meta, 'guardian_full_name'),
        parentPhone: readSafeText(meta, 'guardian_phone'),
        parentEmail: readSafeText(meta, 'guardian_email'),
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
            'first_name, last_name, school, grade, guardian_full_name, guardian_phone, guardian_email, completed_at',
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
            .select('status, created_at')
            .eq('participant_id', participantRow.id)
            .order('created_at', { ascending: false })
            .limit(1);

          if (active && apps && apps.length > 0) {
            setLatestAppStatus(apps[0].status);
          }
        }

        if (active) {
          setProfile({
            studentFirstName: resolvedFirstName,
            studentLastName: resolvedLastName,
            studentEmail:
              typeof user.email === 'string' ? user.email.trim() : authBaseline.studentEmail,
            avatarUrl: authBaseline.avatarUrl,
            school: resolvedSchool,
            grade: resolvedGrade,
            parentFullName: resolvedParentName,
            parentPhone: resolvedParentPhone,
            parentEmail: resolvedParentEmail,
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

  function handleChange(field: keyof CabinetProfile, value: string) {
    setProfile((prev) => ({ ...prev, [field]: value }));
    if (errors[field]) {
      setErrors((prev) => ({ ...prev, [field]: undefined }));
    }
  }

  function startEditing() {
    setStatusMessage('');
    setErrorMessage('');
    setIsEditing(true);
    const section = document.getElementById('cabinet-profile-section');
    section?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setStatusMessage('');
    setErrorMessage('');

    const cleanGuardianEmail = profile.parentEmail.trim();
    const cleanStudentEmail = profile.studentEmail.trim();

    if (cleanGuardianEmail && isSameGuardianEmail(cleanGuardianEmail, cleanStudentEmail || user?.email)) {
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
      setIsEditing(false);
      setStatusMessage('პროფილის მონაცემები შენახულია.');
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
            {navLinks.map((item) => (
              <li key={item.to}>
                <Link to={item.to} className={styles.navLink}>
                  {item.label}
                </Link>
              </li>
            ))}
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
                <strong>—</strong>
                <span>შედეგი</span>
              </div>
            </div>
            <div className={styles.heroProgressText}>
              <span>პროგრესი</span>
              <strong>
                {passedCount} / {stages.length} ეტაპი
              </strong>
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

        <div className={styles.mainGrid}>
          <div className={styles.leftColumn}>
            <section className={styles.card} aria-labelledby="cabinet-stages-heading">
              <div className={styles.cardHeader}>
                <h2 id="cabinet-stages-heading">კონკურსის ეტაპები</h2>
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
                        <h3>{item.title}</h3>
                      </div>

                      <p className={styles.stepDescription}>{item.description}</p>

                      <div className={styles.stepFooter}>
                        სტატუსი: <strong>{item.resultLabel}</strong>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>

            <section
              id="cabinet-profile-section"
              className={styles.card}
              aria-labelledby="cabinet-profile-heading"
            >
              <div className={styles.cardHeader}>
                <h2 id="cabinet-profile-heading">პროფილის მონაცემები</h2>

                {!isEditing && (
                  <button
                    type="button"
                    className={`${styles.editButton} ${styles.desktopEditBtn}`}
                    onClick={startEditing}
                  >
                    ✎ რედაქტირება
                  </button>
                )}
              </div>

              {isEditing ? (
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
                    <span>სკოლა / კლასი</span>
                    <input
                      type="text"
                      value={profile.school}
                      onChange={(e) => handleChange('school', e.target.value)}
                    />
                  </label>

                  <label className={styles.field}>
                    <span>მშობლის / მეურვის სახელი *</span>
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
                    <span>მშობლის საკონტაქტო ტელეფონი *</span>
                    <input
                      type="tel"
                      value={profile.parentPhone}
                      onChange={(e) => handleChange('parentPhone', e.target.value)}
                    />
                    {errors.parentPhone && (
                      <span className={styles.fieldError}>{errors.parentPhone}</span>
                    )}
                  </label>

                  <label className={`${styles.field} ${styles.fullWidth}`}>
                    <span>მშობლის ელფოსტა</span>
                    <input
                      type="email"
                      value={profile.parentEmail}
                      onChange={(e) => handleChange('parentEmail', e.target.value)}
                    />
                    {errors.parentEmail && (
                      <span className={styles.fieldError}>{errors.parentEmail}</span>
                    )}
                  </label>

                  <div className={styles.actions}>
                    <button
                      type="button"
                      className={styles.secondaryButton}
                      disabled={saving}
                      onClick={() => {
                        setErrors({});
                        setErrorMessage('');
                        setIsEditing(false);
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
                <>
                  <dl className={styles.detailsGrid}>
                    <div className={styles.detailTile}>
                      <dt>მოსწავლის სახელი და გვარი</dt>
                      <dd>
                        {fullName ? (
                          fullName
                        ) : loadingCabinet ? (
                          '…'
                        ) : (
                          <button type="button" className={styles.addInlineBtn} onClick={startEditing}>
                            + დაამატეთ
                          </button>
                        )}
                      </dd>
                    </div>

                    <div className={styles.detailTile}>
                      <dt>მოსწავლის ელფოსტა</dt>
                      <dd>
                        {profile.studentEmail ? (
                          profile.studentEmail
                        ) : loadingCabinet ? (
                          '…'
                        ) : (
                          <button type="button" className={styles.addInlineBtn} onClick={startEditing}>
                            + დაამატეთ
                          </button>
                        )}
                      </dd>
                    </div>

                    <div className={styles.detailTile}>
                      <dt>მშობლის / მეურვის სახელი</dt>
                      <dd>
                        {profile.parentFullName ? (
                          profile.parentFullName
                        ) : loadingCabinet ? (
                          '…'
                        ) : (
                          <button type="button" className={styles.addInlineBtn} onClick={startEditing}>
                            + დაამატეთ
                          </button>
                        )}
                      </dd>
                    </div>

                    <div className={styles.detailTile}>
                      <dt>მშობლის საკონტაქტო ტელეფონი</dt>
                      <dd>
                        {profile.parentPhone ? (
                          profile.parentPhone
                        ) : loadingCabinet ? (
                          '…'
                        ) : (
                          <button type="button" className={styles.addInlineBtn} onClick={startEditing}>
                            + დაამატეთ
                          </button>
                        )}
                      </dd>
                    </div>
                  </dl>

                  <div className={styles.mobileEditBtnWrap}>
                    <button type="button" className={styles.editButton} onClick={startEditing}>
                      ✎ რედაქტირება
                    </button>
                  </div>
                </>
              )}
            </section>
          </div>

          <aside className={styles.rightColumn}>
            {!loadingCabinet && !hasAllRequiredProfileFields && (
              <div className={styles.sideCard}>
                <div className={styles.sideCardHeader}>
                  <span className={styles.sideIconBox} aria-hidden="true">
                    ◷
                  </span>
                  <h3>შემდეგი ნაბიჯი</h3>
                </div>
                <p className={styles.sideCardText}>
                  გადაამოწმეთ პროფილის მონაცემები და დაელოდეთ კონკურსის ეტაპების განახლებას.
                </p>
                <button type="button" className={styles.sidePrimaryBtn} onClick={startEditing}>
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
          </aside>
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