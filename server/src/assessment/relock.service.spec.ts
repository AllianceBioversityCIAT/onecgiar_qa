// @akili-spec changes/reopen-step-one
import { Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  FeedError,
  type FeedDetails,
  type FeedDetailsQuery,
  type FeedIntake,
  type FeedIntakeQuery,
  type FeedRelease,
  type FeedReleaseQuery,
  type ResultsFeed,
} from '../ingestion/results-feed.port.js';
import type {
  ResultSnapshotRecord,
  SnapshotStore,
} from '../ingestion/snapshot-store.port.js';
import { FakeResultsFeed } from '../../test/support/fake-results-feed.js';
import {
  InMemoryAssessmentUnitOfWork,
  InMemoryAssessmentWorld,
  InMemoryReleaseStore,
  type FakeMembership,
  type FakeRelease,
  type FakeRelock,
} from '../../test/support/in-memory-assessment.js';
import { InMemoryRelockStore } from '../../test/support/in-memory-relock.js';
import { ReleaseService, type ReleasePause } from './release.service.js';
import { RelockService } from './relock.service.js';

// The re-lock outbox (reopen-step-one T-6; FR-5, FR-6, FR-8, NFR-2, NFR-3,
// NFR-5, DD-5, DD-14) over the in-memory world and a fake feed. Expected values
// come from the scenarios of requirements.md and are written out. The fake
// clock moves ONLY when a pause runs (as a real wait would), so a pacing test
// that skipped the pause would see every call at the same instant.

const START = new Date('2026-12-15T10:00:00Z');
const GAP = 3000;
const REOPEN = 7;
const BACKOFF_FIRST_MS = 60_000;

const unavailable = () => new FeedError('unavailable', 503);
const timeout = () => new FeedError('unavailable');

/** Reporting's intake answer (verified on Reporting TEST 2026-12-14, P-14a, P-22): every result `taken`. */
const takenAll =
  (changed = false) =>
  (q: FeedIntakeQuery): FeedIntake => ({
    phaseYear: q.phaseYear,
    taken: q.resultIds.map((resultId) => ({
      resultId,
      resultCode: resultId + 1000,
      changed,
    })),
    notTaken: [],
  });

/** Every result `not_taken` with `reason`. */
const notTakenAll =
  (reason: string) =>
  (q: FeedIntakeQuery): FeedIntake => ({
    phaseYear: q.phaseYear,
    taken: [],
    notTaken: q.resultIds.map((resultId) => ({
      resultId,
      resultCode: null,
      reason,
    })),
  });

/** What Reporting holds today for the result: `values` per key. */
const detailsOf =
  (values: Record<string, unknown>) =>
  (q: FeedDetailsQuery): FeedDetails => ({
    phase: q.phaseYear,
    catalogVersion: 'v1',
    results: q.resultIds.map((resultId) => ({
      resultId,
      resultCode: resultId + 1000,
      resultTypeKey: 'policy_change',
      values,
    })),
    notEligible: [],
  });

const SNAPSHOT_VALUES = { title: 'Old title', summary: 'Same summary' };

function setup(options: { batchPauseMs?: number } = {}) {
  const world = new InMemoryAssessmentWorld();
  world.timelines.push({ id: 1, name: 'T', kind: 'official', steps: [] });
  world.reopens.push({
    id: REOPEN,
    timelineId: 1,
    settledAt: null,
    settledCounts: null,
  });
  const clock = { now: START };
  const pauses: number[] = [];
  const pause: ReleasePause = (ms) => {
    pauses.push(ms);
    clock.now = new Date(clock.now.getTime() + ms);
    return Promise.resolve();
  };
  const fake = new FakeResultsFeed();
  // Every call with the instant it started and its size: the pacing is read from here.
  const calls: Array<{ op: string; at: number; size: number }> = [];
  const record =
    <Q extends { resultIds?: number[]; items?: unknown[] }, A>(
      op: string,
      call: (q: Q) => Promise<A>,
    ) =>
    (q: Q) => {
      calls.push({
        op,
        at: clock.now.getTime(),
        size: (q.resultIds ?? q.items ?? []).length,
      });
      return call(q);
    };
  const feed = {
    intake: record('intake', (q: FeedIntakeQuery) => fake.intake(q)),
    details: record('details', (q: FeedDetailsQuery) => fake.details(q)),
    release: record('release', (q: FeedReleaseQuery) => fake.release(q)),
  } as unknown as ResultsFeed;
  const stored = new Map<string, ResultSnapshotRecord>();
  const snapshots = {
    get: (code: number, sk: string) =>
      Promise.resolve(stored.get(`${code}|${sk}`) ?? null),
  } as unknown as SnapshotStore;
  const unitOfWork = new InMemoryAssessmentUnitOfWork(world);
  const releases = new ReleaseService(
    new InMemoryReleaseStore(world),
    feed,
    unitOfWork,
    () => clock.now,
    pause,
    { sweepIntervalMs: 0, batchPauseMs: options.batchPauseMs ?? GAP },
  );
  const service = new RelockService(
    new InMemoryRelockStore(world),
    feed,
    snapshots,
    unitOfWork,
    () => clock.now,
    releases,
    pause,
  );
  let next = 1;
  /** A re-locked membership: the `pending` re-lock a reopen queued, and the snapshot its check reads. */
  const queue = (extra: Partial<FakeMembership> = {}) => {
    const id = next++;
    const code = 5000 + id;
    const membership: FakeMembership = {
      id,
      timelineId: 1,
      resultCode: code,
      title: null,
      programId: 1,
      resultTypeKey: 'policy_change',
      resultId: 9000 + id,
      phaseYear: 2026,
      snapshotSk: `SNAP#s${code}`,
      ...extra,
    };
    world.memberships.push(membership);
    stored.set(`${code}|s${code}`, {
      values: SNAPSHOT_VALUES,
    } as unknown as ResultSnapshotRecord);
    const relock: FakeRelock = {
      reopenId: REOPEN,
      timelineResultId: id,
      resultId: membership.resultId!,
      phaseYear: 2026,
      status: 'pending',
      reason: null,
      createdAt: START,
      answeredAt: null,
    };
    world.relocks.push(relock);
    return { membership, relock, meta: world.relockMetaOf(relock) };
  };
  return { world, clock, fake, calls, pauses, service, releases, queue };
}

const sleepPast = (clock: { now: Date }, ms: number) => {
  clock.now = new Date(clock.now.getTime() + ms);
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('RelockService.dispatch (design 7 RelockService)', () => {
  describe('the answers (FR-5)', () => {
    it('taken: the re-lock is taken and answered; changed = false sets the check at once and asks for no details', async () => {
      const s = setup();
      const { relock, meta } = s.queue();
      s.fake.script('intake', takenAll(false));

      const result = await s.service.dispatch();

      expect(result).toMatchObject({ attempted: 1, taken: 1, notTaken: 0 });
      expect(relock).toMatchObject({ status: 'taken', answeredAt: START });
      expect(meta.changesCheckedAt).toEqual(START);
      expect(s.fake.callsOf('details')).toHaveLength(0);
      expect(s.fake.callsOf('intake')).toEqual([
        { phaseYear: 2026, resultIds: [relock.resultId] },
      ]);
    });

    it('not_taken is final: the reason is cut to 32 characters, and a later sweep sends no intake for it', async () => {
      const s = setup();
      const { relock } = s.queue();
      s.fake.script(
        'intake',
        notTakenAll(
          'result_was_unsubmitted_and_edited_by_the_program_after_release',
        ),
      );

      const first = await s.service.dispatch();
      sleepPast(s.clock, 2 * 60 * 60_000);
      const second = await s.service.dispatch();

      expect(first).toMatchObject({ attempted: 1, taken: 0, notTaken: 1 });
      expect(relock.status).toBe('not_taken');
      expect(relock.reason).toBe('result_was_unsubmitted_and_edite');
      expect(relock.reason).toHaveLength(32);
      expect(second.attempted).toBe(0);
      expect(s.fake.callsOf('intake')).toHaveLength(1);
    });

    it('Reporting down: 5xx and a timeout retry with 1 s then 4 s, keep the row pending, back off, and ask once Reporting answers', async () => {
      for (const fail of [unavailable, timeout]) {
        // No gap here: `pauses` holds the retry waits only.
        const s = setup({ batchPauseMs: 0 });
        const { relock, meta } = s.queue();
        s.fake.script('intake', fail(), fail(), fail(), takenAll(false));
        // The second claim of the row is also checked (its first answer might have been lost).
        s.fake.script('details', detailsOf(SNAPSHOT_VALUES));

        const first = await s.service.dispatch();

        expect(first).toMatchObject({
          attempted: 1,
          taken: 0,
          stillPending: 1,
        });
        expect(s.fake.callsOf('intake')).toHaveLength(3);
        expect(s.pauses).toEqual([1000, 4000]);
        expect(relock.status).toBe('pending');
        expect(meta.attempts).toBe(1);
        // Inside the back-off nothing is due.
        sleepPast(s.clock, 30_000);
        expect((await s.service.dispatch()).attempted).toBe(0);
        expect(s.fake.callsOf('intake')).toHaveLength(3);
        // Past it, one call, and Reporting answers.
        sleepPast(s.clock, BACKOFF_FIRST_MS);
        const second = await s.service.dispatch();

        expect(second).toMatchObject({ taken: 1, checked: 1 });
        expect(s.fake.callsOf('intake')).toHaveLength(4);
        expect(relock.status).toBe('taken');
      }
    });

    it('a 401 or a generic failure stays pending at once with no retry; a result Reporting does not mention is deferred, the others are answered', async () => {
      for (const error of [
        new FeedError('unauthorized', 401),
        new Error('socket hang up'),
      ]) {
        const s = setup({ batchPauseMs: 0 });
        s.queue();
        s.fake.script('intake', error);

        const result = await s.service.dispatch();

        expect(s.fake.callsOf('intake')).toHaveLength(1);
        expect(s.pauses).toEqual([]);
        expect(result).toMatchObject({ stillPending: 1 });
      }
      const s = setup();
      const answered = s.queue();
      const silent = s.queue();
      s.fake.script('intake', (q: FeedIntakeQuery) => ({
        phaseYear: q.phaseYear,
        taken: [
          {
            resultId: answered.relock.resultId,
            resultCode: 1,
            changed: false,
          },
        ],
        notTaken: [],
      }));

      const result = await s.service.dispatch();

      expect(result).toMatchObject({ attempted: 2, taken: 1, stillPending: 1 });
      expect(answered.relock.status).toBe('taken');
      expect(silent.relock.status).toBe('pending');
      expect(silent.meta.leaseUntil).toEqual(
        new Date(START.getTime() + BACKOFF_FIRST_MS),
      );
    });

    it('never calls intake twice for a result Reporting answered, whatever the later sweeps see', async () => {
      const s = setup();
      s.queue();
      s.fake.script('intake', takenAll(false));
      await s.service.dispatch();
      sleepPast(s.clock, 24 * 60 * 60_000);
      s.fake.script('intake', unavailable());

      await s.service.dispatch();
      await s.service.dispatch();

      expect(s.fake.callsOf('intake')).toHaveLength(1);
    });

    it('a row answered by another dispatcher meanwhile is left as it is, not overwritten', async () => {
      const s = setup();
      const { relock } = s.queue();
      s.fake.script('intake', (q: FeedIntakeQuery) => {
        relock.status = 'not_taken';
        relock.reason = 'other';
        return takenAll(false)(q);
      });

      await s.service.dispatch();

      expect(relock).toMatchObject({ status: 'not_taken', reason: 'other' });
    });
  });

  describe('a re-lock made useless is superseded with no intake (S-1, DD-14)', () => {
    it('the membership ended again, or the result has a later sent release: superseded, and the live row of the same batch is still sent', async () => {
      const s = setup();
      const ended = s.queue({ ended: true });
      const later = s.queue();
      const live = s.queue();
      // A second close's release, sent: not superseded by a reopen.
      s.world.releases.push({
        assessmentId: 321,
        timelineResultId: later.membership.id,
        resultId: later.relock.resultId,
        phaseYear: 2026,
        outcome: 'not_qaed',
        at: START,
        status: 'sent',
      });
      // The first release of the reopen, superseded by it: it does not count.
      s.world.releases.push({
        assessmentId: 322,
        timelineResultId: live.membership.id,
        resultId: live.relock.resultId,
        phaseYear: 2026,
        outcome: 'not_qaed',
        at: START,
        status: 'sent',
        supersededAt: START,
      });
      s.fake.script('intake', takenAll(false));

      const result = await s.service.dispatch();

      expect(result).toMatchObject({ attempted: 3, superseded: 2, taken: 1 });
      expect(ended.relock.status).toBe('superseded');
      expect(later.relock.status).toBe('superseded');
      expect(live.relock.status).toBe('taken');
      expect(s.fake.callsOf('intake')).toEqual([
        { phaseYear: 2026, resultIds: [live.relock.resultId] },
      ]);
    });

    it('a batch that is all superseded makes no intake call', async () => {
      const s = setup();
      s.queue({ ended: true });

      await s.service.dispatch();

      expect(s.fake.callsOf('intake')).toHaveLength(0);
    });
  });

  describe('the intake goes after a release the reopen cancelled in flight (FR-4 Release in flight, FR-5)', () => {
    /** A release that instance A claimed before the reopen: the reopen cancelled it and queued this re-lock; A's lease (60 s from its claim) still runs. */
    function cancelledInFlight(leaseEndsInMs: number) {
      const s = setup();
      const queued = s.queue();
      const release: FakeRelease = {
        assessmentId: 3000,
        timelineResultId: queued.membership.id,
        resultId: queued.relock.resultId,
        phaseYear: 2026,
        outcome: 'not_qaed',
        at: START,
        status: 'cancelled',
        reopenId: REOPEN,
      };
      s.world.releases.push(release);
      const meta = s.world.metaOf(release);
      meta.attempts = 1;
      meta.leaseUntil = new Date(START.getTime() + leaseEndsInMs);
      s.fake.script('intake', takenAll(false));
      return { ...s, ...queued, release };
    }

    it('holds the intake while the lease of that send runs, and sends it after the late ack landed', async () => {
      const s = cancelledInFlight(40_000);

      const first = await s.service.dispatch();

      expect(first.attempted).toBe(0);
      expect(s.fake.callsOf('intake')).toHaveLength(0);
      expect(s.relock.status).toBe('pending');
      // The late ack lands: Reporting released the result, the row is sent and superseded.
      s.release.status = 'sent';
      s.release.supersededAt = START;
      await s.service.dispatch();

      expect(s.fake.callsOf('intake')).toHaveLength(1);
      expect(s.relock.status).toBe('taken');
    });

    it('sends the intake once the lease has passed even when the late ack never landed', async () => {
      const s = cancelledInFlight(40_000);
      await s.service.dispatch();
      sleepPast(s.clock, 41_000);

      await s.service.dispatch();

      expect(s.fake.callsOf('intake')).toHaveLength(1);
      expect(s.relock.status).toBe('taken');
    });

    it.each([
      [
        'a lease no send in flight can have put there (a ten-minute back-off)',
        10 * 60_000,
        REOPEN,
      ],
      ['a release another reopen cancelled', 40_000, REOPEN + 1],
    ])('does not hold it for %s', async (_what, leaseEndsInMs, reopenId) => {
      const s = cancelledInFlight(leaseEndsInMs);
      s.release.reopenId = reopenId;

      await s.service.dispatch();

      expect(s.fake.callsOf('intake')).toHaveLength(1);
    });
  });

  describe('what the program changed (FR-6, S-3)', () => {
    it('taken with changed = true: details for the result, a diff against the stored snapshot, the changed keys recorded, the snapshot never rewritten', async () => {
      const s = setup();
      const { relock, meta, membership } = s.queue();
      s.fake.script('intake', takenAll(true));
      s.fake.script(
        'details',
        detailsOf({ title: 'New title', summary: 'Same summary', extra: 'x' }),
      );

      const result = await s.service.dispatch();

      expect(s.fake.callsOf('details')).toEqual([
        { phaseYear: 2026, resultIds: [relock.resultId] },
      ]);
      // `extra` is not in the snapshot: only what QA took at the load is compared.
      expect(s.world.reportingChanges).toEqual([
        {
          timelineResultId: membership.id,
          fieldKey: 'title',
          detectedAt: expect.any(Date),
        },
      ]);
      expect(meta.changesCheckedAt).not.toBeNull();
      expect(result).toMatchObject({ taken: 1, checked: 1 });
      // The intake of this result was one call, and no second one asked.
      expect(s.fake.callsOf('intake')).toHaveLength(1);
    });

    it('a check that finds nothing changed still ends: the check is set, nothing recorded', async () => {
      const s = setup();
      const { meta } = s.queue();
      s.fake.script('intake', takenAll(true));
      s.fake.script('details', detailsOf(SNAPSHOT_VALUES));

      await s.service.dispatch();

      expect(s.world.reportingChanges).toEqual([]);
      expect(meta.changesCheckedAt).not.toBeNull();
    });

    it('a details failure leaves the check NULL; the next sweep retries it with no intake, and the retry records the change', async () => {
      const s = setup();
      const { relock, meta } = s.queue();
      s.fake.script('intake', takenAll(true));
      s.fake.script(
        'details',
        unavailable(),
        unavailable(),
        unavailable(),
        detailsOf({ ...SNAPSHOT_VALUES, title: 'New title' }),
      );

      await s.service.dispatch();

      expect(relock.status).toBe('taken');
      expect(meta.changesCheckedAt).toBeNull();
      expect(s.world.reportingChanges).toEqual([]);
      expect(s.fake.callsOf('details')).toHaveLength(3);
      // Back-off first: nothing is due a moment later.
      sleepPast(s.clock, 30_000);
      await s.service.dispatch();
      expect(s.fake.callsOf('details')).toHaveLength(3);

      // The intake claim and the check claim are two attempts: the back-off is the second one, 2 min.
      sleepPast(s.clock, 3 * 60_000);
      await s.service.dispatch();

      expect(s.fake.callsOf('details')).toHaveLength(4);
      expect(s.fake.callsOf('intake')).toHaveLength(1);
      expect(meta.changesCheckedAt).not.toBeNull();
      expect(s.world.reportingChanges.map((c) => c.fieldKey)).toEqual([
        'title',
      ]);
    });

    it('a missing snapshot leaves the check NULL (a defect to retry), and a result details does not serve is not marked checked either', async () => {
      const s = setup();
      const noSnapshot = s.queue({ snapshotSk: 'SNAP#none' });
      const unserved = s.queue();
      s.fake.script('intake', takenAll(true));
      s.fake.script('details', (q: FeedDetailsQuery) => ({
        ...detailsOf(SNAPSHOT_VALUES)(q),
        results: [],
        notEligible: q.resultIds.map((resultId) => ({
          resultId,
          reason: 'not_submitted',
        })),
      }));

      await s.service.dispatch();

      expect(noSnapshot.meta.changesCheckedAt).toBeNull();
      expect(unserved.meta.changesCheckedAt).toBeNull();
      expect(s.world.reportingChanges).toEqual([]);
    });

    it('a row whose first answer may have been lost (attempts > 1) is checked even when intake now says changed = false', async () => {
      const s = setup();
      s.queue();
      s.fake.script('intake', unavailable(), unavailable(), unavailable());
      await s.service.dispatch();
      sleepPast(s.clock, BACKOFF_FIRST_MS + 1);
      s.fake.script('intake', takenAll(false));
      s.fake.script('details', detailsOf({ ...SNAPSHOT_VALUES, title: 'New' }));

      await s.service.dispatch();

      expect(s.fake.callsOf('details')).toHaveLength(1);
      expect(s.world.reportingChanges.map((c) => c.fieldKey)).toEqual([
        'title',
      ]);
    });
  });

  describe('the reopen settles (FR-8, forward pointers 1 and 2)', () => {
    it('writes settled_counts and settled_at with the last answer, not before', async () => {
      const s = setup();
      s.queue();
      s.queue();
      s.queue({ ended: true });
      const slow = s.queue();
      s.fake.script('intake', (q: FeedIntakeQuery) => {
        const [first, second] = q.resultIds;
        return {
          phaseYear: q.phaseYear,
          taken: [{ resultId: first!, resultCode: 1, changed: false }],
          notTaken: [{ resultId: second!, resultCode: 2, reason: 'refused' }],
        };
      });

      await s.service.dispatch();

      // The fourth result got no answer: still pending, so nothing is settled yet.
      expect(slow.relock.status).toBe('pending');
      expect(s.world.reopens[0]).toMatchObject({
        settledAt: null,
        settledCounts: null,
      });

      sleepPast(s.clock, BACKOFF_FIRST_MS + 1);
      s.fake.script('intake', takenAll(false));
      await s.service.dispatch();

      expect(s.world.reopens[0]).toMatchObject({
        settledAt: expect.any(Date),
        settledCounts: { relocked: 2, notRelocked: 1, relockSuperseded: 1 },
      });
    });

    it('settles a reopen that has no pending re-lock even when nothing was claimed (a qaed late ack cleared its counts)', async () => {
      const s = setup();
      s.world.relocks.push({
        reopenId: REOPEN,
        timelineResultId: 1,
        resultId: 1,
        phaseYear: 2026,
        status: 'not_taken',
        reason: 'qaed_in_reporting',
        createdAt: START,
        answeredAt: START,
      });
      s.world.reopens.push({
        id: 8,
        timelineId: 1,
        settledAt: null,
        settledCounts: null,
      });
      s.world.relocks.push({
        reopenId: 8,
        timelineResultId: 2,
        resultId: 2,
        phaseYear: 2026,
        status: 'pending',
        reason: null,
        createdAt: START,
        answeredAt: null,
      });
      // Reopen 8's re-lock is held by a lease, so it is not claimed and stays pending.
      s.world.relockMetaOf(s.world.relocks[1]!).leaseUntil = new Date(
        START.getTime() + 60_000,
      );

      await s.service.dispatch();

      expect(s.fake.callsOf('intake')).toHaveLength(0);
      expect(s.world.reopens[0]).toMatchObject({
        settledCounts: { relocked: 0, notRelocked: 1, relockSuperseded: 0 },
      });
      expect(s.world.reopens[1]).toMatchObject({ settledAt: null });
    });

    it('takes the timeline FOR SHARE, then the reopen row, then writes the counts: the order the late ack uses', async () => {
      const s = setup();
      s.queue({ ended: true });

      await s.service.dispatch();

      const log = s.world.writeLog.filter((entry) =>
        ['lockTimelineShared', 'lockReopen', 'settleReopen'].includes(entry),
      );
      expect(log).toEqual(['lockTimelineShared', 'lockReopen', 'settleReopen']);
    });
  });

  describe('pacing and throughput (NFR-2, NFR-3, S-2)', () => {
    /** 2,000 re-locks waiting, Reporting taking every one. */
    const bulk = () => {
      const s = setup();
      for (let i = 0; i < 2000; i++) s.queue();
      s.fake.script('intake', takenAll(false));
      return s;
    };

    it('2,000 rows: every call has at most 50 results, a sweep runs at most 10 rounds, and four sweeps answer them all', async () => {
      const s = bulk();

      const first = await s.service.dispatch({ maxRounds: 10 });

      // NFR-3: no call carries more than 50 results.
      expect(Math.max(...s.calls.map((c) => c.size))).toBeLessThanOrEqual(50);
      expect(s.calls).toHaveLength(10);
      expect(first.attempted).toBe(500);

      for (let sweep = 0; sweep < 3; sweep++) {
        await s.service.dispatch({ maxRounds: 10 });
      }

      expect(s.calls).toHaveLength(40);
      expect(s.calls.every((c) => c.size === 50)).toBe(true);
      expect(s.world.relocks.every((r) => r.status === 'taken')).toBe(true);
      expect(s.world.reopens[0]).toMatchObject({
        settledCounts: { relocked: 2000, notRelocked: 0, relockSuperseded: 0 },
      });
    });

    it('the same pause as releases sits between two calls, counted on a clock that only moves when a wait runs', async () => {
      const s = bulk();

      await s.service.dispatch({ maxRounds: 10 });

      const gaps = s.calls.slice(1).map((c, i) => c.at - s.calls[i]!.at);
      expect(gaps).toHaveLength(9);
      expect(gaps.every((gap) => gap >= GAP)).toBe(true);
      expect(s.pauses).toEqual(Array(9).fill(GAP));
    });

    it('waits nothing when the clock already moved past the gap, so an idle spell costs no pause', async () => {
      const s = setup();
      s.queue();
      s.queue({ phaseYear: 2025 });
      s.world.relocks[1]!.phaseYear = 2025;
      s.fake.script('intake', takenAll(false));
      s.fake.script('intake', takenAll(false));

      await s.service.dispatch({ maxRounds: 1 });
      sleepPast(s.clock, GAP + 1);
      await s.service.dispatch({ maxRounds: 1 });

      expect(s.pauses).toEqual([]);
      expect(s.fake.callsOf('intake')).toHaveLength(2);
    });

    it('goes through the release service gate: a re-lock call starts one gap after the release send ended', async () => {
      const s = setup();
      s.queue();
      s.world.memberships.push({
        id: 900,
        timelineId: 1,
        resultCode: 6900,
        title: null,
        programId: 1,
        resultTypeKey: 'policy_change',
        resultId: 9900,
        phaseYear: 2026,
      });
      s.world.assessments.push({
        id: 1900,
        membershipId: 900,
        stepPosition: 1,
        status: 'returned',
        finishedBy: 10,
        finishedAt: START,
      });
      s.world.releases.push({
        assessmentId: 1900,
        timelineResultId: 900,
        resultId: 9900,
        phaseYear: 2026,
        outcome: 'not_qaed',
        at: START,
        status: 'pending',
      });
      s.fake.script('release', (q: FeedReleaseQuery): FeedRelease => ({
        phaseYear: q.phaseYear,
        released: q.items.map((item) => ({
          resultId: item.resultId,
          resultCode: 1,
          outcome: item.outcome,
        })),
        notReleased: [],
      }));
      s.fake.script('intake', takenAll(false));

      await s.releases.dispatch({ maxRounds: 1 });
      await s.service.dispatch({ maxRounds: 1 });

      const release = s.calls.find((c) => c.op === 'release')!;
      const intake = s.calls.find((c) => c.op === 'intake')!;
      expect(intake.at - release.at).toBeGreaterThanOrEqual(GAP);
      expect(s.pauses).toEqual([GAP]);
    });

    it('a stopped release service ends the round with no claim and no call', async () => {
      const s = setup();
      s.queue();
      s.releases.stop();

      const result = await s.service.dispatch({ maxRounds: 10 });

      expect(result.attempted).toBe(0);
      expect(s.calls).toHaveLength(0);
    });
  });

  describe('log lines (NFR-5)', () => {
    it('carry ids and counts only: no reason text, no value, no title', async () => {
      const lines: string[] = [];
      for (const level of ['log', 'warn'] as const) {
        vi.spyOn(Logger.prototype, level).mockImplementation(
          (line: unknown) => {
            lines.push(String(line));
          },
        );
      }
      const s = setup();
      s.queue();
      s.queue();
      s.queue();
      s.fake.script('intake', (q: FeedIntakeQuery) => ({
        phaseYear: q.phaseYear,
        taken: [{ resultId: q.resultIds[0]!, resultCode: 1, changed: true }],
        notTaken: [
          {
            resultId: q.resultIds[1]!,
            resultCode: 2,
            reason: 'Maria Perez maria@example.org',
          },
        ],
      }));
      s.fake.script(
        'details',
        detailsOf({ ...SNAPSHOT_VALUES, title: 'Secret' }),
      );

      await s.service.dispatch();
      await s.service.dispatch();

      const parsed = lines.map((l) => JSON.parse(l) as Record<string, unknown>);
      expect(parsed.find((l) => l.event === 'relock_send')).toEqual({
        event: 'relock_send',
        phaseYear: 2026,
        sent: 3,
        taken: 1,
        notTaken: 1,
      });
      expect(parsed.some((l) => l.event === 'step_reopen_settled')).toBe(false);
      const text = lines.join('\n');
      expect(text).not.toMatch(/Maria|maria@|Secret|Old title|New title/);
      // Every value is a number or one of the fixed words: nothing that could hold a person's text.
      for (const line of parsed) {
        for (const value of Object.values(line)) {
          expect(
            typeof value === 'number' || /^[a-z_]+$/.test(String(value)),
          ).toBe(true);
        }
      }
    });

    it('logs one step_reopen_settled line with the reopen id and the counts', async () => {
      const lines: string[] = [];
      vi.spyOn(Logger.prototype, 'log').mockImplementation((line: unknown) => {
        lines.push(String(line));
      });
      const s = setup();
      s.queue();
      s.fake.script('intake', takenAll(false));

      await s.service.dispatch();

      const settled = lines
        .map((l) => JSON.parse(l) as Record<string, unknown>)
        .filter((l) => l.event === 'step_reopen_settled');
      expect(settled).toEqual([
        {
          event: 'step_reopen_settled',
          reopenId: REOPEN,
          relocked: 1,
          notRelocked: 0,
          relockSuperseded: 0,
        },
      ]);
    });
  });
});
