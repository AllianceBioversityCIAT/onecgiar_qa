// @akili-spec changes/review-live-presence H-2
import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PRESENCE_IDLE_MS, PresenceSweeper } from './presence-sweeper.js';
import type { PresenceStore } from './presence.store.js';

// The sweeper's timer over a fake store, a fixed clock and fake timers.

const NOW = new Date('2026-12-11T10:00:00Z');
const INTERVAL = 300_000;

function setup(deleteIdle?: () => Promise<number>, sweepIntervalMs = INTERVAL) {
  const fn = vi.fn(deleteIdle ?? (() => Promise.resolve(0)));
  const sweeper = new PresenceSweeper(
    { deleteIdle: fn } as unknown as PresenceStore,
    () => NOW,
    { sweepIntervalMs },
  );
  return { sweeper, deleteIdle: fn };
}

describe('PresenceSweeper', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // 0.5 gives a spread of exactly 1: the cases below run on the plain interval.
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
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

  it('interval 0 never arms a timer', async () => {
    const { sweeper, deleteIdle } = setup(undefined, 0);
    sweeper.onApplicationBootstrap();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(10 * INTERVAL);
    expect(deleteIdle).not.toHaveBeenCalled();
    await sweeper.beforeApplicationShutdown();
  });

  it.each([
    [0, 0.8 * INTERVAL],
    [0.5, INTERVAL],
    [0.999999, 1.2 * INTERVAL],
  ])(
    'spreads each arm by up to 20 %% (random %s)',
    async (random, expected) => {
      vi.spyOn(Math, 'random').mockReturnValue(random);
      const { sweeper, deleteIdle } = setup();
      sweeper.onApplicationBootstrap();
      const delay = Math.round(expected);
      await vi.advanceTimersByTimeAsync(delay - 2);
      expect(deleteIdle).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(2);
      expect(deleteIdle).toHaveBeenCalledTimes(1);
      // The re-arm after the sweep is spread the same way.
      await vi.advanceTimersByTimeAsync(delay);
      expect(deleteIdle).toHaveBeenCalledTimes(2);
      await sweeper.beforeApplicationShutdown();
    },
  );

  it('keeps every arm within +-20 % of the interval for random draws', async () => {
    const delays: number[] = [];
    const real = globalThis.setTimeout;
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((
      fn: () => void,
      ms: number,
    ) => {
      delays.push(ms);
      return Object.assign(real(fn, ms), { unref: () => undefined });
    }) as never);
    vi.spyOn(Math, 'random').mockRestore();
    const { sweeper } = setup();
    for (let i = 0; i < 20; i++) {
      sweeper.onApplicationBootstrap();
      await sweeper.beforeApplicationShutdown();
      (sweeper as unknown as { stopped: boolean }).stopped = false;
    }
    expect(delays).toHaveLength(20);
    for (const ms of delays) {
      expect(ms).toBeGreaterThanOrEqual(0.8 * INTERVAL);
      expect(ms).toBeLessThanOrEqual(1.2 * INTERVAL);
    }
    expect(new Set(delays).size).toBeGreaterThan(1);
  });
});
