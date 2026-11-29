import { useEffect, useRef } from 'react';

export const GUARDIAN_POLL_INTERVAL_MS = 5000;
export const GUARDIAN_POLL_LIMIT_MS = 30 * 60 * 1000;

export function watchVerification(
  refresh: (signal: AbortSignal) => Promise<boolean>,
  polling: boolean,
  deadline = Date.now() + GUARDIAN_POLL_LIMIT_MS,
) {
  const controller = new AbortController();
  let running = false;
  let finished = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  async function tick() {
    if (controller.signal.aborted || running || document.visibilityState === 'hidden') return;
    running = true;
    clearTimeout(timer);
    try {
      finished = await refresh(controller.signal);
    } catch {
      // A transient network error must not erase the last known registration state.
    } finally {
      running = false;
      if (polling && !finished && !controller.signal.aborted && Date.now() < deadline) {
        timer = setTimeout(() => {
          if (Date.now() < deadline) void tick();
        }, GUARDIAN_POLL_INTERVAL_MS);
      }
    }
  }

  const onVisible = () => {
    if (document.visibilityState !== 'hidden') void tick();
  };
  window.addEventListener('focus', onVisible);
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('online', onVisible);
  if (polling && Date.now() < deadline) void tick();

  return () => {
    controller.abort();
    clearTimeout(timer);
    window.removeEventListener('focus', onVisible);
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('online', onVisible);
  };
}

export function useVerificationRefresh(
  enabled: boolean,
  polling: boolean,
  requestedAt: number | null,
  refresh: (signal: AbortSignal) => Promise<boolean>,
) {
  const latest = useRef(refresh);
  useEffect(() => {
    latest.current = refresh;
  }, [refresh]);

  useEffect(() => {
    if (!enabled) return;
    return watchVerification(
      (signal) => latest.current(signal),
      polling,
      (requestedAt ?? Date.now()) + GUARDIAN_POLL_LIMIT_MS,
    );
  }, [enabled, polling, requestedAt]);
}
