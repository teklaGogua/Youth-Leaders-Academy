import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import LineIcon from '../../components/ui/LineIcon';
import { fetchAllParticipantsForExport, type Participant } from './adminApi';
import {
  countSmsSegments,
  filterParticipantsForSms,
  formatParticipantLabel,
  maxSmsMessageLength,
  smsTemplates,
} from './bulkSms';
import styles from './BulkSmsPanel.module.scss';

type LoadState = {
  participants: Participant[];
  loading: boolean;
  error: boolean;
};

type DraftPreview = {
  recipientCount: number;
  message: string;
  segments: number;
};

const statusLabels: Record<Participant['account_status'], string> = {
  active: 'აქტიური',
  deactivated: 'დეაქტივირებული',
};

export default function BulkSmsPanel() {
  const [loadState, setLoadState] = useState<LoadState>({
    participants: [],
    loading: true,
    error: false,
  });
  const [revision, setRevision] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [message, setMessage] = useState('');
  const [preview, setPreview] = useState<DraftPreview | null>(null);
  const selectAllRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let active = true;
    setLoadState((previous) => ({ ...previous, loading: true, error: false }));

    void fetchAllParticipantsForExport('')
      .then((participants) => {
        if (active) {
          setLoadState({ participants, loading: false, error: false });
        }
      })
      .catch(() => {
        if (active) {
          setLoadState({ participants: [], loading: false, error: true });
        }
      });

    return () => {
      active = false;
    };
  }, [revision]);

  const filteredParticipants = useMemo(
    () => filterParticipantsForSms(loadState.participants, searchQuery),
    [loadState.participants, searchQuery],
  );

  const selectedVisibleCount = useMemo(
    () => filteredParticipants.filter((item) => selectedIds.has(item.user_id)).length,
    [filteredParticipants, selectedIds],
  );

  const allVisibleSelected =
    filteredParticipants.length > 0 && selectedVisibleCount === filteredParticipants.length;

  const someVisibleSelected =
    selectedVisibleCount > 0 && selectedVisibleCount < filteredParticipants.length;

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someVisibleSelected;
    }
  }, [someVisibleSelected]);

  const trimmedMessage = message.trim();
  const segmentCount = countSmsSegments(trimmedMessage);
  const canSubmit = selectedIds.size > 0 && trimmedMessage.length > 0;

  function handleToggleSelectAllVisible() {
    setPreview(null);
    setSelectedIds((previous) => {
      const next = new Set(previous);
      if (allVisibleSelected) {
        for (const participant of filteredParticipants) {
          next.delete(participant.user_id);
        }
      } else {
        for (const participant of filteredParticipants) {
          next.add(participant.user_id);
        }
      }
      return next;
    });
  }

  function handleToggleParticipant(userId: string) {
    setPreview(null);
    setSelectedIds((previous) => {
      const next = new Set(previous);
      if (next.has(userId)) {
        next.delete(userId);
      } else {
        next.add(userId);
      }
      return next;
    });
  }

  function handleSelectActiveOnly() {
    setPreview(null);
    const activeIds = loadState.participants
      .filter((participant) => participant.account_status === 'active')
      .map((participant) => participant.user_id);
    setSelectedIds(new Set(activeIds));
  }

  function handleClearSelection() {
    setPreview(null);
    setSelectedIds(new Set());
  }

  function handleApplyTemplate(templateText: string) {
    setPreview(null);
    setMessage(templateText);
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!canSubmit) {
      return;
    }

    setPreview({
      recipientCount: selectedIds.size,
      message: trimmedMessage,
      segments: segmentCount,
    });
  }

  return (
    <>
      <h1>მასობრივი SMS შეტყობინება</h1>
      <div className={styles.noticeBanner} role="note">
        <LineIcon name="info" size={18} />
        <div>
          <strong>შაბლონური ფორმა (სერვისი ჯერ არ არის მიერთებული):</strong>
          <p>
            SMS პროვაიდერი და გაგზავნის სერვერი ჯერ დაუკავშირებელია, ამიტომ ღილაკზე დაჭერა
            შეტყობინებას რეალურად არ აგზავნის. ასევე მონაწილეთა სიის მიმდინარე API არ აბრუნებს
            ტელეფონის ნომრებს (ბაზაში ინახება მხოლოდ მეურვის ნომერი).
          </p>
        </div>
      </div>

      <form className={styles.form} onSubmit={handleSubmit}>
        <section className={styles.panel} aria-labelledby="sms-recipients-title">
          <div className={styles.sectionHeader}>
            <div>
              <h2 id="sms-recipients-title">ადრესატები</h2>
              <p className={styles.counter}>
                მონიშნულია: <strong>{selectedIds.size}</strong> / {loadState.participants.length}
              </p>
            </div>
            <div className={styles.quickActions}>
              <button
                type="button"
                disabled={loadState.loading || loadState.participants.length === 0}
                onClick={handleSelectActiveOnly}
              >
                მხოლოდ აქტიურები
              </button>
              <button
                type="button"
                disabled={selectedIds.size === 0}
                onClick={handleClearSelection}
              >
                გასუფთავება
              </button>
            </div>
          </div>

          <div className={styles.controlsRow}>
            <label className={styles.selectAllControl}>
              <input
                ref={selectAllRef}
                type="checkbox"
                checked={allVisibleSelected}
                disabled={loadState.loading || filteredParticipants.length === 0}
                onChange={handleToggleSelectAllVisible}
              />
              <span>
                {searchQuery.trim()
                  ? 'გაფილტრული მონაწილეების მონიშვნა'
                  : 'ყველა მონაწილის მონიშვნა'}
              </span>
            </label>
            <input
              type="search"
              className={styles.filterInput}
              aria-label="ადრესატის ძიება"
              placeholder="ფილტრი სახელით, ელფოსტით ან სკოლით…"
              value={searchQuery}
              maxLength={200}
              onChange={(event) => setSearchQuery(event.target.value)}
            />
          </div>

          {loadState.error && (
            <div className={styles.errorBox} role="alert">
              <span>მონაწილეების სიის ჩატვირთვა ვერ მოხერხდა.</span>
              <button type="button" onClick={() => setRevision((value) => value + 1)}>
                ხელახლა ცდა
              </button>
            </div>
          )}

          {loadState.loading && !loadState.error && (
            <p className={styles.stateText} role="status">
              მონაწილეების სია იტვირთება…
            </p>
          )}

          {!loadState.loading && !loadState.error && filteredParticipants.length === 0 && (
            <p className={styles.stateText}>ადრესატები ვერ მოიძებნა.</p>
          )}

          {!loadState.loading && !loadState.error && filteredParticipants.length > 0 && (
            <div
              className={styles.recipientList}
              role="group"
              aria-label="მონაწილეების ჩამონათვალი"
            >
              {filteredParticipants.map((participant) => {
                const isSelected = selectedIds.has(participant.user_id);
                const label = formatParticipantLabel(participant);

                return (
                  <label key={participant.user_id} className={styles.recipientItem}>
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => handleToggleParticipant(participant.user_id)}
                    />
                    <span className={styles.recipientMain}>
                      <span className={styles.recipientName}>{label}</span>
                      <span className={styles.recipientMeta}>
                        {participant.school || participant.email || 'დამატებითი მონაცემი არ არის'}
                      </span>
                    </span>
                    <span className={styles.statusBadge} data-status={participant.account_status}>
                      {statusLabels[participant.account_status]}
                    </span>
                  </label>
                );
              })}
            </div>
          )}
        </section>

        <section className={styles.panel} aria-labelledby="sms-message-title">
          <div className={styles.sectionHeader}>
            <div>
              <h2 id="sms-message-title">შეტყობინების ტექსტი</h2>
              <p className={styles.helperText}>
                გამოიყენეთ სარედაქტირო შაბლონები და ჩაანაცვლეთ კვადრატული ფრჩხილების მნიშვნელობები.
              </p>
            </div>
          </div>

          <div className={styles.templateGroup}>
            {smsTemplates.map((template) => (
              <button
                key={template.id}
                type="button"
                className={styles.templateButton}
                onClick={() => handleApplyTemplate(template.text)}
              >
                {template.label}
              </button>
            ))}
          </div>

          <label className={styles.textareaLabel} htmlFor="bulk-sms-message">
            ტექსტი
          </label>
          <textarea
            id="bulk-sms-message"
            className={styles.messageTextarea}
            rows={5}
            maxLength={maxSmsMessageLength}
            placeholder="მაგალითად: გაცნობებთ, რომ [კონკურსის სახელი] გაიმართება [თარიღი], მისამართზე: [მისამართი]."
            value={message}
            onChange={(event) => {
              setPreview(null);
              setMessage(event.target.value);
            }}
          />

          <div className={styles.messageFooter}>
            <span className={styles.counter}>
              სიმბოლოები: {message.length} / {maxSmsMessageLength} · სავარაუდო SMS ნაწილი:{' '}
              {segmentCount}
            </span>
            <button type="submit" className={styles.sendButton} disabled={!canSubmit}>
              <LineIcon name="send" size={16} />
              <span>{selectedIds.size > 0 ? `გაგზავნა (${selectedIds.size})` : 'გაგზავნა'}</span>
            </button>
          </div>
        </section>
      </form>

      {preview && (
        <section className={styles.previewPanel} role="status" aria-live="polite">
          <h2>შეტყობინების წინასწარი ნახვა (არ გაგზავნილა)</h2>
          <p className={styles.previewMeta}>
            არჩეული ადრესატები: <strong>{preview.recipientCount}</strong> · სიგრძე:{' '}
            <strong>{preview.message.length}</strong> სიმბოლო (≈ {preview.segments} SMS)
          </p>
          <blockquote className={styles.previewText}>{preview.message}</blockquote>
          <p className={styles.helperText}>
            ეს არის მხოლოდ შაბლონური დემონსტრაცია. რეალური SMS გაგზავნისთვის საჭიროა SMS პროვაიდერის
            ინტეგრაცია, მონაწილეთა დადასტურებული ტელეფონის ნომრები და დაცული სერვერული ფუნქცია.
          </p>
        </section>
      )}
    </>
  );
}
