import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, NavLink, Route, Routes, useNavigate } from 'react-router-dom';
import type { z } from 'zod';
import AcademyLogo from '../../components/branding/AcademyLogo';
import LineIcon, { type IconName } from '../../components/ui/LineIcon';
import type { ApplicationStatus, Database } from '../../lib/database.types';
import { useAuth } from '../auth/AuthProvider';
import {
  adminClient,
  applicationSchema,
  checked,
  detailsSchema,
  fetchAllParticipantsForExport,
  formatDate,
  participantSchema,
  summarySchema,
  toTbilisiInput,
  toTbilisiTimestamp,
  type Participant,
} from './adminApi';
import BulkSmsPanel from './BulkSmsPanel';
import { downloadParticipantsXlsx } from './exportParticipantsXlsx';
import styles from './AdminPage.module.scss';

const pageSize = 25;
const navigation: { path: string; label: string; icon: IconName }[] = [
  { path: '/admin', label: 'მიმოხილვა', icon: 'award' },
  { path: '/admin/participants', label: 'მონაწილეები', icon: 'users' },
  { path: '/admin/competitions', label: 'კონკურსები', icon: 'trophy' },
  { path: '/admin/applications', label: 'განაცხადები', icon: 'clipboard-list' },
  { path: '/admin/messages', label: 'შეტყობინებები', icon: 'message-circle' },
  { path: '/admin/activity', label: 'აქტივობის ისტორია', icon: 'clock' },
];

const statusLabels: Record<string, string> = {
  active: 'აქტიური',
  deactivated: 'დეაქტივირებული',
  draft: 'მონახაზი',
  published: 'გამოქვეყნებული',
  archived: 'დაარქივებული',
  registered: 'რეგისტრირებული',
  cancelled: 'გაუქმებული',
  pending: 'მოლოდინში',
  approved: 'დამტკიცებული',
  rejected: 'უარყოფილი',
};

type Competition = Database['public']['Tables']['competitions']['Row'];
type Application = z.infer<typeof applicationSchema>;

function useData<T>(load: () => Promise<T>, key: string) {
  const [state, setState] = useState<{ data?: T; error?: boolean; key: string }>({ key: '' });
  const [revision, setRevision] = useState(0);
  const requestKey = key + ':' + revision;
  useEffect(() => {
    let active = true;
    void load()
      .then((data) => {
        if (active) setState({ data, key: requestKey });
      })
      .catch(() => {
        if (active) setState({ error: true, key: requestKey });
      });
    return () => {
      active = false;
    };
    // Each caller provides a key containing all request parameters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestKey]);
  return {
    data: state.key === requestKey ? state.data : undefined,
    error: state.key === requestKey && state.error,
    reload: () => setRevision((value) => value + 1),
  };
}

function Result({
  data,
  error,
  reload,
  children,
}: {
  data: unknown;
  error?: boolean;
  reload: () => void;
  children: ReactNode;
}) {
  if (error)
    return (
      <div className={styles.panel} role="alert">
        მონაცემების ჩატვირთვა ვერ მოხერხდა. <button onClick={reload}>ხელახლა ცდა</button>
      </div>
    );
  if (data === undefined) return <p role="status">მონაცემები იტვირთება…</p>;
  return <>{children}</>;
}

function Badge({ value }: { value: string }) {
  return (
    <span className={styles.badge} data-status={value}>
      {statusLabels[value] ?? value}
    </span>
  );
}

function Table({ headings, children }: { headings: string[]; children: ReactNode }) {
  return (
    <div className={styles.tableWrap} tabIndex={0} role="region" aria-label="მონაცემების ცხრილი">
      <table>
        <thead>
          <tr>
            {headings.map((heading) => (
              <th key={heading} scope="col">
                {heading}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

function Pager({
  page,
  count,
  setPage,
}: {
  page: number;
  count: number;
  setPage: (page: number) => void;
}) {
  return (
    <div className={styles.pager}>
      <span>გვერდი {page + 1}</span>
      <button disabled={page === 0} onClick={() => setPage(page - 1)}>
        წინა
      </button>
      <button disabled={count < pageSize} onClick={() => setPage(page + 1)}>
        შემდეგი
      </button>
    </div>
  );
}

function Search({ onSearch }: { onSearch: (query: string) => void }) {
  const [value, setValue] = useState('');
  return (
    <form
      className={styles.search}
      onSubmit={(event) => {
        event.preventDefault();
        onSearch(value.trim());
      }}
    >
      <input
        aria-label="ძიება"
        placeholder="ძიება…"
        value={value}
        maxLength={200}
        onChange={(event) => setValue(event.target.value)}
      />
      <button type="submit">ძიება</button>
    </form>
  );
}

function Overview() {
  const result = useData(
    async () => summarySchema.parse(checked(await adminClient().rpc('admin_dashboard_summary'))),
    'overview',
  );
  const stats = result.data;
  return (
    <>
      <h1>მიმოხილვა</h1>
      <p className={styles.subtitle}>ადმინისტრირების პანელი</p>
      <Result {...result}>
        {stats && (
          <div className={styles.metrics}>
            {(
              [
                ['მონაწილეები', stats.participants],
                ['აქტიური ანგარიშები', stats.active_participants],
                ['დეაქტივირებული ანგარიშები', stats.deactivated],
                ['განაცხადები', stats.applications],
                ['რეგისტრირებული განაცხადები', stats.registered],
                ['გამოქვეყნებული კონკურსები', stats.published],
              ] as const
            ).map(([label, value]) => (
              <article className={styles.panel} key={label}>
                <p>{label}</p>
                <strong>{value}</strong>
              </article>
            ))}
          </div>
        )}
      </Result>
    </>
  );
}

function ReasonForm({
  label,
  execute,
  onDone,
}: {
  label: string;
  execute: (reason: string) => Promise<unknown>;
  onDone: () => void;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !reason.trim()) return;
    setBusy(true);
    setError(false);
    try {
      await execute(reason.trim());
      onDone();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className={styles.form} onSubmit={submit}>
      <label>
        მიზეზი
        <textarea
          required
          maxLength={500}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
        />
      </label>
      {error && <p role="alert">ოპერაცია ვერ შესრულდა.</p>}
      <button className={styles.danger} disabled={busy || !reason.trim()}>
        {label}
      </button>
    </form>
  );
}

function Participants() {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const [exportNotice, setExportNotice] = useState('');
  const result = useData(
    async () =>
      participantSchema.array().parse(
        checked(
          await adminClient().rpc('admin_search_participants', {
            p_query: query,
            p_limit: pageSize,
            p_offset: page * pageSize,
          }),
        ),
      ),
    JSON.stringify([query, page]),
  );

  async function handleExportParticipants() {
    if (exporting) return;

    setExporting(true);
    setExportError('');
    setExportNotice('');

    try {
      const participants = await fetchAllParticipantsForExport(query);
      if (participants.length === 0) {
        setExportNotice('ჩამოსატვირთი მონაწილეები ვერ მოიძებნა.');
        return;
      }

      downloadParticipantsXlsx(participants);
    } catch {
      setExportError('მონაწილეების Excel ფაილის ჩამოტვირთვა ვერ მოხერხდა.');
    } finally {
      setExporting(false);
    }
  }

  return (
    <>
      <div className={styles.heading}>
        <h1>მონაწილეები</h1>
        <button
          type="button"
          className={`${styles.primary} ${styles.exportButton}`}
          disabled={exporting}
          onClick={() => {
            void handleExportParticipants();
          }}
        >
          <LineIcon name="download" size={16} />
          <span>{exporting ? 'ფაილი მზადდება…' : 'Excel ექსპორტი'}</span>
        </button>
      </div>
      {exportError && (
        <p className={styles.exportError} role="alert">
          {exportError}
        </p>
      )}
      {exportNotice && (
        <p className={styles.exportNotice} role="status">
          {exportNotice}
        </p>
      )}
      <section className={styles.panel}>
        <Search
          onSearch={(value) => {
            setQuery(value);
            setPage(0);
            setSelected(null);
            setExportError('');
            setExportNotice('');
          }}
        />
        <Result {...result}>
          {result.data && (
            <>
              <Table headings={['სახელი და გვარი', 'ელფოსტა', 'სკოლა', 'სტატუსი', 'მოქმედება']}>
                {result.data.map((row: Participant) => (
                  <tr key={row.user_id}>
                    <td>
                      {[row.first_name, row.last_name].filter(Boolean).join(' ') ||
                        row.full_name ||
                        '—'}
                    </td>
                    <td>{row.email ?? '—'}</td>
                    <td>{row.school ?? '—'}</td>
                    <td>
                      <Badge value={row.account_status} />
                    </td>
                    <td>
                      <button onClick={() => setSelected(row.user_id)}>დეტალები</button>
                    </td>
                  </tr>
                ))}
              </Table>
              {!result.data.length && <p>მონაწილეები ვერ მოიძებნა.</p>}
              <Pager page={page} count={result.data.length} setPage={setPage} />
            </>
          )}
        </Result>
      </section>
      {selected && (
        <ParticipantDetail
          key={selected}
          id={selected}
          onClose={() => setSelected(null)}
          onChange={result.reload}
        />
      )}
    </>
  );
}

function ParticipantDetail({
  id,
  onClose,
  onChange,
}: {
  id: string;
  onClose: () => void;
  onChange: () => void;
}) {
  const result = useData(
    async () =>
      detailsSchema.parse(
        checked(await adminClient().rpc('admin_get_participant_details', { p_user_id: id })),
      ),
    id,
  );
  const detail = result.data;
  return (
    <section className={styles.panel}>
      <div className={styles.heading}>
        <h2>მონაწილის დეტალები</h2>
        <button onClick={onClose}>დახურვა</button>
      </div>
      <Result {...result}>
        {detail && (
          <>
            <dl className={styles.details}>
              <dt>სახელი და გვარი</dt>
              <dd>{detail.profile.full_name ?? '—'}</dd>
              <dt>ელფოსტა</dt>
              <dd>{detail.profile.email ?? '—'}</dd>
              <dt>სტატუსი</dt>
              <dd>
                <Badge value={detail.profile.account_status} />
              </dd>
              <dt>ასაკი</dt>
              <dd>{detail.registration?.age ?? '—'}</dd>
              <dt>სკოლა</dt>
              <dd>{detail.registration?.school ?? '—'}</dd>
              <dt>კლასი</dt>
              <dd>{detail.registration?.grade ?? '—'}</dd>
              <dt>მასწავლებელი</dt>
              <dd>{detail.registration?.teacher_name ?? '—'}</dd>
              <dt>ბიოგრაფია</dt>
              <dd>{detail.registration?.biography ?? '—'}</dd>
              <dt>მეურვე</dt>
              <dd>{detail.registration?.guardian_full_name ?? '—'}</dd>
              <dt>მეურვის ელფოსტა</dt>
              <dd>{detail.registration?.guardian_email ?? '—'}</dd>
              <dt>მეურვის ტელეფონი</dt>
              <dd>{detail.registration?.guardian_phone ?? '—'}</dd>
              <dt>რეგისტრაცია</dt>
              <dd>{formatDate(detail.registration?.completed_at ?? null)}</dd>
              <dt>მეურვის თანხმობა</dt>
              <dd>
                {detail.registration?.guardian_consent_pending_at
                  ? 'განახლების მოლოდინში'
                  : detail.registration?.parental_consent_rejected_at
                    ? 'უარყოფილი'
                    : formatDate(detail.registration?.parental_consent_at ?? null)}
              </dd>
            </dl>
            <ReasonForm
              key={detail.profile.account_status}
              label={
                detail.profile.account_status === 'active'
                  ? 'ანგარიშის დეაქტივაცია'
                  : 'ანგარიშის გააქტიურება'
              }
              execute={async (reason) =>
                checked(
                  await adminClient().rpc('admin_set_account_status', {
                    p_id: id,
                    p_status: detail.profile.account_status === 'active' ? 'deactivated' : 'active',
                    p_reason: reason,
                  }),
                )
              }
              onDone={() => {
                result.reload();
                onChange();
              }}
            />
          </>
        )}
      </Result>
    </section>
  );
}

function Competitions() {
  const [page, setPage] = useState(0);
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<Competition | 'new' | null>(null);
  const result = useData(
    async () => {
      let request = adminClient()
        .from('competitions')
        .select('*')
        .order('created_at', { ascending: false })
        .order('id')
        .range(page * pageSize, (page + 1) * pageSize - 1);
      if (query) request = request.ilike('title', '%' + query + '%');
      return checked(await request) ?? [];
    },
    JSON.stringify([page, query]),
  );
  return (
    <>
      <div className={styles.heading}>
        <h1>კონკურსების მართვა</h1>
        <button className={styles.primary} onClick={() => setEditing('new')}>
          + ახალი კონკურსი
        </button>
      </div>
      <section className={styles.panel}>
        <Search
          onSearch={(value) => {
            setQuery(value);
            setPage(0);
          }}
        />
        <Result {...result}>
          {result.data && (
            <>
              <Table
                headings={['კონკურსი', 'რეგისტრაციის პერიოდი', 'საფასური', 'სტატუსი', 'მოქმედება']}
              >
                {result.data.map((row) => (
                  <tr key={row.id}>
                    <td>{row.title}</td>
                    <td>
                      {formatDate(row.registration_start)} – {formatDate(row.registration_end)}
                    </td>
                    <td>{row.fee === 0 ? 'უფასო' : row.fee === null ? '—' : row.fee + ' ₾'}</td>
                    <td>
                      <Badge value={row.status} />
                    </td>
                    <td>
                      <button onClick={() => setEditing(row)}>დეტალები</button>
                    </td>
                  </tr>
                ))}
              </Table>
              {!result.data.length && <p>კონკურსები ვერ მოიძებნა.</p>}
              <Pager page={page} count={result.data.length} setPage={setPage} />
            </>
          )}
        </Result>
      </section>
      {editing && (
        <CompetitionEditor
          key={editing === 'new' ? 'new' : editing.id}
          row={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onDone={() => {
            setEditing(null);
            result.reload();
          }}
        />
      )}
    </>
  );
}

function CompetitionEditor({
  row,
  onClose,
  onDone,
}: {
  row: Competition | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [title, setTitle] = useState(row?.title ?? '');
  const [slug, setSlug] = useState(row?.slug ?? '');
  const [description, setDescription] = useState(row?.description ?? '');
  const [start, setStart] = useState(toTbilisiInput(row?.registration_start ?? null));
  const [end, setEnd] = useState(toTbilisiInput(row?.registration_end ?? null));
  const [eventDate, setEventDate] = useState(row?.event_date ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [savedId, setSavedId] = useState(row?.id);
  const inFlight = useRef(false);

  async function run(action: 'save' | 'publish' | 'archive') {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    let id = savedId;
    try {
      if (action === 'publish' && (!start || !end || start > end)) {
        setError('გამოქვეყნებისთვის მიუთითეთ რეგისტრაციის სწორი პერიოდი.');
        return;
      }
      if (action !== 'archive') {
        const data = checked(
          await adminClient().rpc('admin_manage_competition', {
            p_action: id ? 'update' : 'create',
            p_id: id,
            p_title: title.trim(),
            p_slug: slug.trim(),
            p_description: description,
            p_start: toTbilisiTimestamp(start),
            p_end: toTbilisiTimestamp(end),
            p_event_date: eventDate || undefined,
            p_fee: id ? undefined : 0,
          }),
        );
        if (!id) {
          if (!data || typeof data !== 'object' || !('id' in data) || typeof data.id !== 'string') {
            throw new Error('Missing competition ID');
          }
          id = data.id;
          setSavedId(id);
        }
      }
      if (action !== 'save') {
        checked(
          await adminClient().rpc('admin_manage_competition', {
            p_action: action,
            p_id: id,
          }),
        );
      }
      onDone();
    } catch {
      setError(
        action === 'publish' && id
          ? 'გამოქვეყნება ვერ შესრულდა. მონახაზი შენახულია. გადაამოწმეთ მონაცემები და სცადეთ ხელახლა.'
          : 'ოპერაცია ვერ შესრულდა. გადაამოწმეთ მონაცემები.',
      );
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  return (
    <section className={styles.panel}>
      <div className={styles.heading}>
        <h2>{row ? 'კონკურსის დეტალები' : 'ახალი კონკურსი'}</h2>
        <button disabled={busy} onClick={onClose}>
          დახურვა
        </button>
      </div>
      <form
        className={styles.form}
        onSubmit={(event) => {
          event.preventDefault();
          const submitter = (event.nativeEvent as SubmitEvent).submitter;
          void run(submitter?.getAttribute('value') === 'publish' ? 'publish' : 'save');
        }}
      >
        <fieldset disabled={busy || row?.status === 'archived'}>
          <label>
            სათაური
            <input required value={title} onChange={(event) => setTitle(event.target.value)} />
          </label>
          <label>
            ბმულის სახელი (slug)
            <input required value={slug} onChange={(event) => setSlug(event.target.value)} />
          </label>
          <label>
            აღწერა
            <textarea
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </label>
          <label>
            რეგისტრაციის დასაწყისი (თბილისის დრო)
            <input
              type="datetime-local"
              required={Boolean(row?.registration_start)}
              value={start}
              onChange={(event) => setStart(event.target.value)}
            />
          </label>
          <label>
            რეგისტრაციის დასასრული (თბილისის დრო)
            <input
              type="datetime-local"
              required={Boolean(row?.registration_end)}
              value={end}
              onChange={(event) => setEnd(event.target.value)}
            />
          </label>
          <label>
            ღონისძიების თარიღი
            <input
              type="date"
              required={Boolean(row?.event_date)}
              value={eventDate}
              onChange={(event) => setEventDate(event.target.value)}
            />
          </label>
          <p>ამ ეტაპზე ხელმისაწვდომია მხოლოდ უფასო კონკურსები.</p>
          <div className={styles.editorActions}>
            <button type="submit" className={styles.primary}>
              {!row || row.status === 'draft' ? 'შეინახე როგორც მონახაზი' : 'შენახვა'}
            </button>
            {(!row || row.status === 'draft') && (
              <button type="submit" value="publish" className={styles.publish}>
                გამოქვეყნება
              </button>
            )}
          </div>
        </fieldset>
        {error && <p role="alert">{error}</p>}
        {(row || savedId) && row?.status !== 'archived' && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              if (window.confirm('გსურთ კონკურსის დაარქივება?')) void run('archive');
            }}
          >
            დაარქივება
          </button>
        )}
      </form>
    </section>
  );
}

function Applications() {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<ApplicationStatus | ''>('');
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<Application | null>(null);
  const result = useData(
    async () =>
      applicationSchema.array().parse(
        checked(
          await adminClient().rpc('admin_list_applications', {
            p_query: query,
            p_status: status || undefined,
            p_limit: pageSize,
            p_offset: page * pageSize,
          }),
        ),
      ),
    JSON.stringify([query, status, page]),
  );
  return (
    <>
      <h1>განაცხადების სია</h1>
      <section className={styles.panel}>
        <div className={styles.toolbar}>
          <Search
            onSearch={(value) => {
              setQuery(value);
              setPage(0);
            }}
          />
          <label>
            სტატუსი{' '}
            <select
              value={status}
              onChange={(event) => {
                setStatus(event.target.value as ApplicationStatus | '');
                setPage(0);
              }}
            >
              <option value="">ყველა</option>
              {(['registered', 'cancelled', 'pending', 'approved', 'rejected'] as const).map(
                (value) => (
                  <option key={value} value={value}>
                    {statusLabels[value]}
                  </option>
                ),
              )}
            </select>
          </label>
        </div>
        <Result {...result}>
          {result.data && (
            <>
              <Table headings={['მონაწილე', 'კონკურსი', 'თარიღი', 'სტატუსი', 'მოქმედება']}>
                {result.data.map((row) => (
                  <tr key={row.id}>
                    <td>{row.participant_name}</td>
                    <td>{row.competition_title}</td>
                    <td>{formatDate(row.created_at)}</td>
                    <td>
                      <Badge value={row.status} />
                    </td>
                    <td>
                      {row.status === 'registered' && (
                        <button onClick={() => setSelected(row)}>გაუქმება</button>
                      )}
                    </td>
                  </tr>
                ))}
              </Table>
              {!result.data.length && <p>განაცხადები ვერ მოიძებნა.</p>}
              <Pager page={page} count={result.data.length} setPage={setPage} />
            </>
          )}
        </Result>
      </section>
      {selected && (
        <section className={styles.panel}>
          <div className={styles.heading}>
            <h2>განაცხადის გაუქმება</h2>
            <button onClick={() => setSelected(null)}>დახურვა</button>
          </div>
          <p>
            {selected.participant_name} — {selected.competition_title}
          </p>
          <ReasonForm
            key={selected.id}
            label="გაუქმების დადასტურება"
            execute={async (reason) =>
              checked(
                await adminClient().rpc('admin_cancel_application', {
                  p_id: selected.id,
                  p_reason: reason,
                }),
              )
            }
            onDone={() => {
              setSelected(null);
              result.reload();
            }}
          />
        </section>
      )}
    </>
  );
}

function Activity() {
  const [page, setPage] = useState(0);
  const result = useData(
    async () =>
      checked(
        await adminClient()
          .from('audit_logs')
          .select('*')
          .order('created_at', { ascending: false })
          .order('id')
          .range(page * pageSize, (page + 1) * pageSize - 1),
      ) ?? [],
    String(page),
  );
  return (
    <>
      <h1>აქტივობის ისტორია</h1>
      <section className={styles.panel}>
        <Result {...result}>
          {result.data && (
            <>
              <Table headings={['თარიღი', 'მოქმედება', 'ობიექტი', 'მიზეზი']}>
                {result.data.map((row) => (
                  <tr key={row.id}>
                    <td>{formatDate(row.created_at)}</td>
                    <td>{row.action}</td>
                    <td>{row.entity_table}</td>
                    <td>{row.reason ?? '—'}</td>
                  </tr>
                ))}
              </Table>
              {!result.data.length && <p>აქტივობა არ მოიძებნა.</p>}
              <Pager page={page} count={result.data.length} setPage={setPage} />
            </>
          )}
        </Result>
      </section>
    </>
  );
}

export default function AdminPage() {
  const { signOut } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState(false);
  return (
    <div className={styles.layout}>
      <aside className={styles.sidebar}>
        <div className={styles.brand}>
          <AcademyLogo />
          <strong>ადმინისტრირება</strong>
        </div>
        <nav aria-label="ადმინისტრირების ნავიგაცია">
          {navigation.map((item) => (
            <NavLink key={item.path} to={item.path} end={item.path === '/admin'}>
              <LineIcon name={item.icon} />
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>
        <div className={styles.footer}>
          <Link to="/">ვებგვერდზე დაბრუნება</Link>
          <button
            onClick={() => {
              void signOut()
                .then(() => navigate('/login'))
                .catch(() => setError(true));
            }}
          >
            გასვლა
          </button>
          {error && <p role="alert">გასვლა ვერ მოხერხდა.</p>}
        </div>
      </aside>
      <main className={styles.main}>
        <Routes>
          <Route index element={<Overview />} />
          <Route path="participants" element={<Participants />} />
          <Route path="competitions" element={<Competitions />} />
          <Route path="applications" element={<Applications />} />
          <Route path="messages" element={<BulkSmsPanel />} />
          <Route path="activity" element={<Activity />} />
          <Route path="*" element={<p>გვერდი ვერ მოიძებნა.</p>} />
        </Routes>
      </main>
    </div>
  );
}
