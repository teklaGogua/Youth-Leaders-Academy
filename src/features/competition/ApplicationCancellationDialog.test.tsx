import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ApplicationCancellationDialog from './ApplicationCancellationDialog';

describe('application cancellation dialog', () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;
  const onClose = vi.fn();
  const onConfirm = vi.fn();

  function renderDialog(props: { isSubmitting?: boolean; error?: string } = {}) {
    root.render(
      <ApplicationCancellationDialog
        competitionName="სატესტო კონკურსი"
        showReRegistrationNotice
        isSubmitting={props.isSubmitting ?? false}
        error={props.error ?? ''}
        onClose={onClose}
        onConfirm={onConfirm}
      />,
    );
  }

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    onClose.mockClear();
    onConfirm.mockClear();
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it('renders the required Georgian confirmation and competition name', async () => {
    await act(async () => renderDialog());
    expect(container.textContent).toContain('რეგისტრაციის გაუქმება');
    expect(container.textContent).toContain('ნამდვილად გსურთ კონკურსზე რეგისტრაციის გაუქმება?');
    expect(container.textContent).toContain('სატესტო კონკურსი');
    expect(container.textContent).toContain(
      'ხელახლა რეგისტრაციას შეძლებთ რეგისტრაციის ვადის ამოწურვამდე.',
    );
  });

  it('closes without confirming when the participant chooses back or presses Escape', async () => {
    await act(async () => renderDialog());
    const back = Array.from(container.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('უკან დაბრუნება'),
    );
    await act(async () => back?.click());
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();

    onClose.mockClear();
    await act(async () => renderDialog());
    const dialog = container.querySelector('[role="dialog"]');
    await act(async () => {
      dialog?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('disables duplicate confirmation while submitting and exposes failures accessibly', async () => {
    await act(async () => renderDialog({ isSubmitting: true, error: 'გაუქმება ვერ მოხერხდა.' }));
    const confirm = Array.from(container.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('უქმდება'),
    );
    expect(confirm?.disabled).toBe(true);
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      'გაუქმება ვერ მოხერხდა.',
    );
    await act(async () => confirm?.click());
    expect(onConfirm).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });
});
