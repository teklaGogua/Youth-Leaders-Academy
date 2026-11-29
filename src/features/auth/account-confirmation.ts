type ConfirmationAttempt = 'wait' | 'stop';

// Authenticate with the credentials just entered by the participant, never
// query public email status or transfer a session from the confirming browser.
export function watchAccountConfirmation(
  attempt: () => Promise<ConfirmationAttempt>,
  onStop: () => void,
  startedAt: number,
) {
  const deadline = startedAt + 10 * 60_000;
  const interval = 30_000;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let active = true;
  let running = false;
  let lastAttempt = startedAt;

  function stop() {
    if (!active) return;
    dispose();
    onStop();
  }

  function schedule() {
    clearTimeout(timer);
    if (!active) return;
    const delay = Math.max(0, Math.min(deadline, lastAttempt + interval) - Date.now());
    timer = setTimeout(() => void tick(), delay);
  }

  async function tick() {
    if (!active || running) return;
    if (Date.now() >= deadline) {
      stop();
      return;
    }
    if (Date.now() - lastAttempt < interval || document.visibilityState === 'hidden') {
      clearTimeout(timer);
      timer = setTimeout(() => void tick(), Math.min(interval, deadline - Date.now()));
      return;
    }
    running = true;
    lastAttempt = Date.now();
    try {
      if ((await attempt()) === 'stop') stop();
    } catch {
      // Retry temporary connection failures within the original deadline.
    } finally {
      running = false;
      schedule();
    }
  }

  function onReturn() {
    if (document.visibilityState !== 'hidden') void tick();
  }

  function dispose() {
    active = false;
    clearTimeout(timer);
    window.removeEventListener('focus', onReturn);
    window.removeEventListener('online', onReturn);
    document.removeEventListener('visibilitychange', onReturn);
  }

  window.addEventListener('focus', onReturn);
  window.addEventListener('online', onReturn);
  document.addEventListener('visibilitychange', onReturn);
  schedule();
  return dispose;
}
