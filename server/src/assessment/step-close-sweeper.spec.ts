// @akili-spec changes/round-one-shared-assessment
import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StepCloseSweeper } from './step-close-sweeper.js';
import type {
  StepCloseRunOptions,
  StepCloseService,
} from './step-close.service.js';

// The close's timer (T-5; design 7.3, DD-4) over a fake `StepCloseService` and
// fake timers: no store, no clock of the database. What a sweep closes is the
// service's own spec; here it is when and how often it runs, with which instant,
// and what a failure or a shutdown does to the timer.

const INTERVAL = 60_000;
const NOW = new Date('2026-03-31T22:00:00Z');

function setup(
  options: {
    run?: (now: Date, options: StepCloseRunOptions) => Promise<unknown>;
    remind?: (now: Date, options: StepCloseRunOptions) => Promise<unknown>;
    intervalMs?: number;
  } = {},
) {
  const run = vi.fn(
    options.run ?? (() => Promise.resolve({ timelines: [] as unknown[] })),
  );
  const remind = vi.fn(
    options.remind ?? (() => Promise.resolve({ timelines: [] as unknown[] })),
  );
  const clock = vi.fn(() => NOW);
  const sweeper = new StepCloseSweeper(
    { run, remind } as unknown as StepCloseService,
    clock,
    { sweepIntervalMs: options.intervalMs ?? INTERVAL },
  );
  return { sweeper, run, remind, clock };
}

describe('StepCloseSweeper', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0.5); // no jitter
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('arms nothing when the interval is 0', () => {
    const { sweeper, run } = setup({ intervalMs: 0 });
    sweeper.onApplicationBootstrap();
    vi.advanceTimersByTime(10 * INTERVAL);
    expect(vi.getTimerCount()).toBe(0);
    expect(run).not.toHaveBeenCalled();
  });

  it('runs the close once per interval with the instant the clock gave at that sweep, and re-arms', async () => {
    const { sweeper, run, clock } = setup();
    sweeper.onApplicationBootstrap();
    expect(run).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(INTERVAL);
    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0]![0]).toBe(NOW);
    expect(clock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(INTERVAL);
    await vi.advanceTimersByTimeAsync(INTERVAL);
    expect(run).toHaveBeenCalledTimes(3);
    // The clock is read once per sweep, never inside one.
    expect(clock).toHaveBeenCalledTimes(3);
    await sweeper.beforeApplicationShutdown();
  });

  it('spreads each pause 20 % up or down', async () => {
    const delays: number[] = [];
    const real = globalThis.setTimeout;
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((
      fn: () => void,
      ms: number,
    ) => {
      delays.push(ms);
      return real(fn, ms);
    }) as never);
    const random = vi.spyOn(Math, 'random');
    const { sweeper } = setup({
      // The next pause is armed when this sweep ends.
      run: () => {
        random.mockReturnValue(1);
        return Promise.resolve({});
      },
    });

    random.mockReturnValue(0);
    sweeper.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(INTERVAL);

    // The first pause is armed at 0 (-20 %), the second, after the first sweep, at 1 (+20 %).
    expect(delays).toEqual([INTERVAL * 0.8, INTERVAL * 1.2]);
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

  it('logs a failure with a fixed word, never its message, and keeps sweeping', async () => {
    const lines: string[] = [];
    vi.spyOn(Logger.prototype, 'warn').mockImplementation((line: unknown) => {
      lines.push(String(line));
    });
    let calls = 0;
    const { sweeper, run } = setup({
      run: () => {
        calls += 1;
        return calls === 1
          ? Promise.reject(new Error('secret detail'))
          : Promise.resolve({});
      },
    });
    sweeper.onApplicationBootstrap();

    await vi.advanceTimersByTimeAsync(INTERVAL);
    await vi.advanceTimersByTimeAsync(INTERVAL);

    expect(run).toHaveBeenCalledTimes(2);
    expect(lines.map((l) => JSON.parse(l))).toEqual([
      { event: 'step_close', outcome: 'sweep_failed', kind: 'Error' },
    ]);
    expect(lines.join('')).not.toContain('secret detail');
    await sweeper.beforeApplicationShutdown();
  });

  it('runs the reminder in the same sweep, with the same instant as the close (T-10, design 7.4)', async () => {
    const order: string[] = [];
    const { sweeper, run, remind, clock } = setup({
      run: () => {
        order.push('run');
        return Promise.resolve({ timelines: [] });
      },
      remind: () => {
        order.push('remind');
        return Promise.resolve({ timelines: [] });
      },
    });

    await sweeper.sweepOnce();

    expect(order).toEqual(['run', 'remind']);
    expect(remind.mock.calls[0]![0]).toBe(run.mock.calls[0]![0]);
    expect(clock).toHaveBeenCalledTimes(1);
  });

  it('a failing close does not skip the reminder, and a failing reminder is logged with a fixed word', async () => {
    const lines: string[] = [];
    vi.spyOn(Logger.prototype, 'warn').mockImplementation((line: unknown) => {
      lines.push(String(line));
    });
    const closeFails = setup({
      run: () => Promise.reject(new Error('secret detail')),
    });
    await closeFails.sweeper.sweepOnce();
    expect(closeFails.remind).toHaveBeenCalledTimes(1);

    const remindFails = setup({
      remind: () => Promise.reject(new Error('secret detail')),
    });
    await remindFails.sweeper.sweepOnce();

    expect(lines.map((l) => JSON.parse(l))).toEqual([
      { event: 'step_close', outcome: 'sweep_failed', kind: 'Error' },
      { event: 'step_close_reminder', outcome: 'sweep_failed', kind: 'Error' },
    ]);
    expect(lines.join('')).not.toContain('secret detail');
  });

  it('never overlaps: the next pause starts after a slow sweep ends, and a manual sweep joins the one in flight', async () => {
    let release: () => void = () => undefined;
    const { sweeper, run } = setup({
      run: () =>
        new Promise((resolve) => {
          release = () => resolve({});
        }),
    });
    sweeper.onApplicationBootstrap();

    await vi.advanceTimersByTimeAsync(INTERVAL);
    expect(run).toHaveBeenCalledTimes(1);
    // A slow sweep spans three intervals: no second run, no new timer.
    await vi.advanceTimersByTimeAsync(3 * INTERVAL);
    void sweeper.sweepOnce();
    expect(run).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);

    release();
    await vi.advanceTimersByTimeAsync(0);
    // Armed again from the END of the sweep.
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(INTERVAL);
    expect(run).toHaveBeenCalledTimes(2);
    release();
    await sweeper.beforeApplicationShutdown();
  });

  it('shutdown clears the pending timer, so no sweep runs afterwards', async () => {
    const { sweeper, run } = setup();
    sweeper.onApplicationBootstrap();
    expect(vi.getTimerCount()).toBe(1);

    await sweeper.beforeApplicationShutdown();

    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(5 * INTERVAL);
    expect(run).not.toHaveBeenCalled();
  });

  it('shutdown tells a sweep in flight to stop, waits for it and does not re-arm after it', async () => {
    let release: () => void = () => undefined;
    const { sweeper, run } = setup({
      run: () =>
        new Promise((resolve) => {
          release = () => resolve({});
        }),
    });
    sweeper.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(INTERVAL);
    expect(run).toHaveBeenCalledTimes(1);
    const { stop } = run.mock.calls[0]![1];
    expect(stop!()).toBe(false);

    let closed = false;
    const shutdown = sweeper.beforeApplicationShutdown().then(() => {
      closed = true;
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(closed).toBe(false);
    // The walk polls this between memberships: it stops at the row in hand.
    expect(stop!()).toBe(true);

    release();
    await shutdown;
    expect(closed).toBe(true);
    await vi.advanceTimersByTimeAsync(5 * INTERVAL);
    expect(run).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
