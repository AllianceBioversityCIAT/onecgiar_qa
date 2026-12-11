// @akili-spec changes/review-live-presence
import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PRESENCE_IDLE_MS,
  PRESENCE_SWEEP_INTERVAL_MS as INTERVAL,
  PresenceSweeper,
} from './presence-sweeper.js';
import type { PresenceStore } from './presence.store.js';

// The sweeper's timer over a fake store, a fixed clock and fake timers.

const NOW = new Date('2026-12-11T10:00:00Z');

function setup(deleteIdle?: () => Promise<number>) {
  const fn = vi.fn(deleteIdle ?? (() => Promise.resolve(0)));
  const sweeper = new PresenceSweeper(
    { deleteIdle: fn } as unknown as PresenceStore,
    () => NOW,
  );
  return { sweeper, deleteIdle: fn };
}

describe('PresenceSweeper', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('sweeps every 5 minutes, deleting rows idle for more than 10 minutes by the module clock', async () => {
    const { sweeper, deleteIdle } = setup();
    sweeper.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(INTERVAL - 1);
    expect(deleteIdle).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(deleteIdle).toHaveBeenCalledTimes(1);
    expect(deleteIdle).toHaveBeenCalledWith(
      new Date(NOW.getTime() - PRESENCE_IDLE_MS),
    );
    await vi.advanceTimersByTimeAsync(2 * INTERVAL);
    expect(deleteIdle).toHaveBeenCalledTimes(3);
    await sweeper.beforeApplicationShutdown();
  });

  it('is re-armed after a sweep ends, not on a fixed interval', async () => {
    let release: () => void = () => undefined;
    const { sweeper, deleteIdle } = setup(
      () =>
        new Promise((resolve) => {
          release = () => resolve(0);
        }),
    );
    sweeper.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(INTERVAL);
    expect(deleteIdle).toHaveBeenCalledTimes(1);
    // A slow sweep spans three intervals: no second call, no pending timer.
    await vi.advanceTimersByTimeAsync(3 * INTERVAL);
    expect(deleteIdle).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);

    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(INTERVAL);
    expect(deleteIdle).toHaveBeenCalledTimes(2);
    release();
    await sweeper.beforeApplicationShutdown();
  });

  it('unrefs the timer so it never keeps the process alive', async () => {
    const { sweeper } = setup();
    const unref = vi.fn();
    const real = globalThis.setTimeout;
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((
      fn: () => void,
      ms: number,
    ) => Object.assign(real(fn, ms), { unref })) as never);
    sweeper.onApplicationBootstrap();
    expect(unref).toHaveBeenCalledTimes(1);
    await sweeper.beforeApplicationShutdown();
  });

  it('logs a failure with a fixed word, never its message, and is re-armed', async () => {
    const lines: string[] = [];
    vi.spyOn(Logger.prototype, 'warn').mockImplementation((line: unknown) => {
      lines.push(String(line));
    });
    let calls = 0;
    const { sweeper, deleteIdle } = setup(() => {
      calls += 1;
      return calls === 1
        ? Promise.reject(new Error('nick@example.org'))
        : Promise.resolve(0);
    });
    sweeper.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(INTERVAL);
    await vi.advanceTimersByTimeAsync(INTERVAL);

    expect(deleteIdle).toHaveBeenCalledTimes(2);
    expect(lines.map((l) => JSON.parse(l))).toEqual([
      { event: 'review_presence', outcome: 'sweep_failed', kind: 'Error' },
    ]);
    expect(lines.join('')).not.toContain('nick@example.org');
    await sweeper.beforeApplicationShutdown();
  });

  it('shutdown clears the pending timer, so no sweep runs afterwards', async () => {
    const { sweeper, deleteIdle } = setup();
    sweeper.onApplicationBootstrap();
    expect(vi.getTimerCount()).toBe(1);
    await sweeper.beforeApplicationShutdown();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(5 * INTERVAL);
    expect(deleteIdle).not.toHaveBeenCalled();
  });

  it('shutdown waits for a sweep in flight and does not re-arm after it', async () => {
    let release: () => void = () => undefined;
    const { sweeper, deleteIdle } = setup(
      () =>
        new Promise((resolve) => {
          release = () => resolve(0);
        }),
    );
    sweeper.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(INTERVAL);
    let closed = false;
    const shutdown = sweeper.beforeApplicationShutdown().then(() => {
      closed = true;
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(closed).toBe(false);
    release();
    await shutdown;
    await vi.advanceTimersByTimeAsync(5 * INTERVAL);
    expect(deleteIdle).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
