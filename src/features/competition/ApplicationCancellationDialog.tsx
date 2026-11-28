import { useEffect, useId, useRef } from 'react';
import styles from './ApplicationCancellationDialog.module.scss';

type ApplicationCancellationDialogProps = {
  competitionName: string;
  showReRegistrationNotice: boolean;
  isSubmitting: boolean;
  error: string;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
};

export default function ApplicationCancellationDialog({
  competitionName,
  showReRegistrationNotice,
  isSubmitting,
  error,
  onClose,
  onConfirm,
}: ApplicationCancellationDialogProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const submittingRef = useRef(isSubmitting);
  const closeRef = useRef(onClose);
  const titleId = useId();
  const messageId = useId();

  submittingRef.current = isSubmitting;
  closeRef.current = onClose;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const focusableSelector =
      'button:not(:disabled),a[href],input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex]:not([tabindex="-1"])';
    const getFocusable = () => Array.from(dialog.querySelectorAll<HTMLElement>(focusableSelector));

    getFocusable()[0]?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !submittingRef.current) {
        event.preventDefault();
        closeRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = getFocusable();
      if (!focusable.length) {
        event.preventDefault();
        dialog?.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    dialog.addEventListener('keydown', handleKeyDown);
    return () => {
      dialog.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousBodyOverflow;
      previousFocus?.focus();
    };
  }, []);

  return (
    <div
      className={styles.backdrop}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !isSubmitting) onClose();
      }}
    >
      <div
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-busy={isSubmitting}
        aria-labelledby={titleId}
        aria-describedby={messageId}
        tabIndex={-1}
        ref={dialogRef}
      >
        <h2 id={titleId}>რეგისტრაციის გაუქმება</h2>
        <p id={messageId}>ნამდვილად გსურთ კონკურსზე რეგისტრაციის გაუქმება?</p>
        <p className={styles.competitionName}>{competitionName}</p>
        {showReRegistrationNotice && (
          <p className={styles.notice}>
            ხელახლა რეგისტრაციას შეძლებთ რეგისტრაციის ვადის ამოწურვამდე.
          </p>
        )}
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.backButton}
            disabled={isSubmitting}
            onClick={onClose}
          >
            უკან დაბრუნება
          </button>
          <button
            type="button"
            className={styles.confirmButton}
            disabled={isSubmitting}
            onClick={() => void onConfirm()}
          >
            {isSubmitting ? 'უქმდება…' : 'გაუქმება'}
          </button>
        </div>
      </div>
    </div>
  );
}
