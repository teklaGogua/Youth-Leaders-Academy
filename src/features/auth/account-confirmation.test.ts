import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { watchAccountConfirmation } from './account-confirmation';

describe('automatic account confirmation continuation', () => {
  let dispose: (() => void) | undefined;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  });

  afterEach(() => {
    dispose?.();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('authenticates the original browser after confirmation elsewhere', async () => {
    const attempt = vi.fn<() => Promise<'wait' | 'stop'>>();
    attempt.mockResolvedValueOnce('wait').mockResolvedValue('stop');
    const stop = vi.fn();
    dispose = watchAccountConfirmation(attempt, stop, Date.now());
    await vi.advanceTimersByTimeAsync(10_000);
    expect(attempt).toHaveBeenCalledTimes(2);
    expect(stop).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(attempt).toHaveBeenCalledTimes(2);
  });

  it('checks immediately when returning to the tab without double-firing rapid events', async () => {
    const attempt = vi.fn(async () => 'wait' as const);
    dispose = watchAccountConfirmation(attempt, vi.fn(), Date.now());
    await vi.advanceTimersByTimeAsync(1_200);
    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new Event('online'));
    await Promise.resolve();
    expect(attempt).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(attempt).toHaveBeenCalledTimes(2);
  });

  it('stops after ten minutes and clears pending credentials through the callback', async () => {
    const attempt = vi.fn(async () => 'wait' as const);
    const stop = vi.fn();
    dispose = watchAccountConfirmation(attempt, stop, Date.now());
    await vi.advanceTimersByTimeAsync(600_000);
    expect(attempt).toHaveBeenCalledTimes(119);
    expect(stop).toHaveBeenCalledOnce();
  });

  it('recovers from transient network failure and stops on disposal', async () => {
    const attempt = vi.fn<() => Promise<'wait' | 'stop'>>();
    attempt.mockRejectedValueOnce(new Error('offline')).mockResolvedValue('wait');
    dispose = watchAccountConfirmation(attempt, vi.fn(), Date.now());
    await vi.advanceTimersByTimeAsync(10_000);
    expect(attempt).toHaveBeenCalledTimes(2);
    dispose();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(attempt).toHaveBeenCalledTimes(2);
  });
});
