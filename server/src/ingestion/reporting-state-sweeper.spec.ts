// @akili-spec escalation/round-2-live-result-list
import { Logger } from '@nestjs/common';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from 'vitest';
import { InMemoryLoadsDatabase } from '../../test/support/in-memory-loads.js';
import type { ReportingStateCheckPort } from './reporting-state.check.js';
import { ReportingStateSweeper } from './reporting-state-sweeper.js';
import type { SweepTimeline } from './loads.store.js';

// The sweeper's timer (LRL-R-5, design 7.6) over a fake store and a fake check,
// with fake timers only: no clock, no feed, no database. What it checks is the
// store's selection (pinned in loads.store.reporting-state.spec.ts and run on
// the in-memory fake below); here it is when, how often, and what a failure
// does to the timer.

const INTERVAL = 3_600_000;
const NOW = new Date('2026-11-30T10:00:00.000Z'); // 11:00 in Rome

function setup(
  options: {
    timelines?: () => Promise<SweepTimeline[]>;
    check?: (input: { timelineId: number }) => Promise<void>;
    intervalMs?: number;
  } = {},
) {
  const find = vi.fn(
    options.timelines ??
      (() => Promise.resolve([{ timelineId: 11, phaseYear: 2026 }])),
  );
  const check = vi.fn(options.check ?? (() => Promise.resolve()));
  const sweeper = new ReportingStateSweeper(
    { findReportingSweepTimelines: find },
    { check } as ReportingStateCheckPort,
    () => NOW,
    { sweepIntervalMs: options.intervalMs ?? INTERVAL },
  );
  return { sweeper, find, check };
}

describe('ReportingStateSweeper', () => {
  let warn: MockInstance<Logger['warn']>;
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0.5); // no jitter
    warn = vi
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('arms nothing when the interval is 0', () => {
    const { sweeper, find } = setup({ intervalMs: 0 });
    sweeper.onApplicationBootstrap();
    vi.advanceTimersByTime(10 * INTERVAL);
    expect(vi.getTimerCount()).toBe(0);
    expect(find).not.toHaveBeenCalled();
  });

  it('checks each selected timeline once per interval with the Rome time of now, and re-arms', async () => {
    const { sweeper, find, check } = setup({
      timelines: () =>
        Promise.resolve([
          { timelineId: 11, phaseYear: 2026 },
          { timelineId: 12, phaseYear: 2026 },
        ]),
    });
    sweeper.onApplicationBootstrap();
    expect(find).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(INTERVAL);
    expect(find).toHaveBeenCalledWith('2026-11-30T11:00');
    expect(check.mock.calls).toEqual([
      [{ timelineId: 11, phaseYear: 2026 }],
      [{ timelineId: 12, phaseYear: 2026 }],
    ]);

    await vi.advanceTimersByTimeAsync(INTERVAL);
    expect(find).toHaveBeenCalledTimes(2);
    await sweeper.beforeApplicationShutdown();
  });

  it('spreads each pause 20 % up or down', async () => {
    const random = vi.spyOn(Math, 'random');
    const delays: number[] = [];
    const real = globalThis.setTimeout;
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((
      fn: () => void,
      ms: number,
    ) => {
      delays.push(ms);
      return real(fn, ms);
    }) as never);
    random.mockReturnValue(0);
    const { sweeper } = setup({
      // The next pause is armed when this sweep ends.
      timelines: () => {
        random.mockReturnValue(1);
        return Promise.resolve([]);
      },
    });
    sweeper.onApplicationBootstrap();
    expect(delays).toEqual([INTERVAL * 0.8]);
    await vi.advanceTimersByTimeAsync(INTERVAL * 0.8);
    expect(delays[1]).toBe(INTERVAL * 1.2);
    await sweeper.beforeApplicationShutdown();
  });

  it('never overlaps: the next pause starts after a slow sweep ends (no setInterval)', async () => {
    let release!: () => void;
    const { sweeper, find } = setup({
      timelines: () =>
        new Promise<SweepTimeline[]>((resolve) => {
          release = () => resolve([]);
        }),
    });
    sweeper.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(INTERVAL); // sweep 1 starts and hangs
    await vi.advanceTimersByTimeAsync(5 * INTERVAL); // five more intervals pass
    expect(find).toHaveBeenCalledTimes(1);
    release();
    await vi.advanceTimersByTimeAsync(INTERVAL); // only now the next one
    expect(find).toHaveBeenCalledTimes(2);
    release();
    await sweeper.beforeApplicationShutdown();
  });

  it('re-arms after the selection throws, and keeps going after a failed timeline', async () => {
    let calls = 0;
    const { sweeper, find, check } = setup({
      timelines: () => {
        calls++;
        if (calls === 1) return Promise.reject(new Error('db down'));
        return Promise.resolve([
          { timelineId: 11, phaseYear: 2026 },
          { timelineId: 12, phaseYear: 2026 },
        ]);
      },
      check: ({ timelineId }) =>
        timelineId === 11
          ? Promise.reject(new Error('feed down'))
          : Promise.resolve(),
    });
    sweeper.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(INTERVAL);
    expect(check).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(INTERVAL);
    expect(find).toHaveBeenCalledTimes(2);
    expect(check).toHaveBeenCalledTimes(2); // 12 still ran after 11 failed
    const lines = warn.mock.calls.map((c) => String(c[0]));
    expect(lines.join('')).not.toContain('db down');
    expect(lines.join('')).not.toContain('feed down');
    expect(lines).toHaveLength(2);
    await sweeper.beforeApplicationShutdown();
  });

  it('shutdown clears the pending timer and waits for the sweep in flight', async () => {
    let release!: () => void;
    const { sweeper, find } = setup({
      timelines: () =>
        new Promise<SweepTimeline[]>((resolve) => {
          release = () => resolve([]);
        }),
    });
    sweeper.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(INTERVAL);
    let done = false;
    const stopping = sweeper.beforeApplicationShutdown().then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toBe(false); // still waiting for the sweep
    release();
    await stopping;
    expect(done).toBe(true);
    expect(vi.getTimerCount()).toBe(0); // not re-armed
    await vi.advanceTimersByTimeAsync(3 * INTERVAL);
    expect(find).toHaveBeenCalledTimes(1);
  });

  it('shutdown before the first pause leaves no timer', async () => {
    const { sweeper, find } = setup();
    sweeper.onApplicationBootstrap();
    await sweeper.beforeApplicationShutdown();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(2 * INTERVAL);
    expect(find).not.toHaveBeenCalled();
  });
});

describe('the sweep selection (LRL-R-5: closed scenario; an open timeline with no round-2 load is NOT checked)', () => {
  function world() {
    const db = new InMemoryLoadsDatabase();
    const { cycles, timelines, steps } = db.admin;
    const base = { createdBy: 1, createdAt: NOW } as const;
    cycles.push({
      ...base,
      id: 1,
      year: 2026,
      status: 'active',
    } as (typeof cycles)[number]);
    const timeline = (id: number) =>
      timelines.push({
        ...base,
        id,
        cycleId: 1,
        name: `T${id}`,
        kind: 'additional',
      } as (typeof timelines)[number]);
    const lastStep = (timelineId: number, closesAt: string) =>
      steps.push({
        id: timelineId,
        timelineId,
        position: 1,
        closesAt,
      } as unknown as (typeof steps)[number]);
    return { db, timeline, lastStep };
  }

  it('skips an open timeline with no round-2 load; takes a closed one and one with a completed round-2 load', async () => {
    const { db, timeline, lastStep } = world();
    timeline(11); // open, no round-2 load
    lastStep(11, '2026-12-31T23:59');
    timeline(12); // last step closed
    lastStep(12, '2026-11-30T10:59');
    timeline(13); // open, completed round-2 load
    lastStep(13, '2026-12-31T23:59');
    db.loads.push({
      id: 1,
      timelineId: 13,
      round: 2,
      status: 'completed',
    } as (typeof db.loads)[number]);
    timeline(14); // open, round-2 load that failed
    lastStep(14, '2026-12-31T23:59');
    db.loads.push({
      id: 2,
      timelineId: 14,
      round: 2,
      status: 'failed',
    } as (typeof db.loads)[number]);

    expect(
      await db.store.findReportingSweepTimelines('2026-11-30T11:00' as never),
    ).toEqual([
      { timelineId: 12, phaseYear: 2026 },
      { timelineId: 13, phaseYear: 2026 },
    ]);
  });
});
