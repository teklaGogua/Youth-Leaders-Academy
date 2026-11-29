import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  GUARDIAN_POLL_INTERVAL_MS,
  GUARDIAN_POLL_LIMIT_MS,
  watchVerification,
} from './verification-refresh';

describe('guardian verification refresh', () => {
  let stop: (() => void) | undefined;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  });

  afterEach(() => {
    stop?.();
    stop = undefined;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it.each(['acceptance', 'rejection'])('stops periodic polling after %s', async () => {
    const refresh = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true);
    stop = watchVerification(refresh, true);
    await vi.advanceTimersByTimeAsync(GUARDIAN_POLL_INTERVAL_MS);
    expect(refresh).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(GUARDIAN_POLL_INTERVAL_MS * 3);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('recovers from network failure and refreshes immediately when returning', async () => {
    const refresh = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(true);
    stop = watchVerification(refresh, true);
    await vi.advanceTimersByTimeAsync(0);
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(0);
    expect(refresh).toHaveBeenCalledTimes(2);
    window.dispatchEvent(new Event('focus'));
    await vi.advanceTimersByTimeAsync(0);
    expect(refresh).toHaveBeenCalledTimes(3);
  });

  it('honors the original deadline but refreshes on focus after expiry', async () => {
    const refresh = vi.fn().mockResolvedValue(false);
    stop = watchVerification(refresh, true, Date.now() + GUARDIAN_POLL_LIMIT_MS);
    await vi.advanceTimersByTimeAsync(GUARDIAN_POLL_LIMIT_MS);
    const count = refresh.mock.calls.length;
    await vi.advanceTimersByTimeAsync(GUARDIAN_POLL_INTERVAL_MS * 2);
    expect(refresh).toHaveBeenCalledTimes(count);
    window.dispatchEvent(new Event('focus'));
    await vi.advanceTimersByTimeAsync(0);
    expect(refresh).toHaveBeenCalledTimes(count + 1);
  });

  it('aborts in-flight reads and removes listeners on cleanup', async () => {
    const refresh = vi.fn(async (signal: AbortSignal) => {
      expect(signal.aborted).toBe(false);
      return false;
    });
    stop = watchVerification(refresh, true);
    const signal = refresh.mock.calls[0][0];
    stop();
    expect(signal.aborted).toBe(true);
    window.dispatchEvent(new Event('focus'));
    await vi.advanceTimersByTimeAsync(GUARDIAN_POLL_INTERVAL_MS * 2);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('serializes focus and visibility events during an outstanding read', async () => {
    let finish: (value: boolean) => void = () => {};
    const refresh = vi.fn(() => new Promise<boolean>((resolve) => (finish = resolve)));
    stop = watchVerification(refresh, true);
    window.dispatchEvent(new Event('focus'));
    document.dispatchEvent(new Event('visibilitychange'));
    expect(refresh).toHaveBeenCalledTimes(1);
    finish(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
