// @akili-spec assessment/step-1-assessment
import { getEventListeners } from 'node:events';
import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CATALOG_TIMEOUT_MS } from '../users/catalogs/catalog-http.js';
import {
  FeedError,
  type FeedRelease,
  type FeedReleaseQuery,
  type ResultsFeed,
} from '../ingestion/results-feed.port.js';
import {
  InMemoryAssessmentUnitOfWork,
  InMemoryAssessmentWorld,
  InMemoryReleaseStore,
  type FakeAuditEvent,
  type FakeMembership,
} from '../../test/support/in-memory-assessment.js';
import type { AssessmentAuditAction } from '../database/drizzle/schema/assessment-audit-events.js';
import { FakeResultsFeed } from '../../test/support/fake-results-feed.js';
import { ReleaseSweeper } from './release-sweeper.js';
import type { RelockService } from './relock.service.js';

import type { ReleaseStore } from './release.store.js';
import {
  RELEASE_LEASE_MS,
  RELEASE_STUCK_ATTEMPTS,
  ReleaseService,
  WORST_CASE_SEND_MS,
  defaultReleasePause,
  releaseBackoffMs,
  type ReleasePause,
} from './release.service.js';

/** The re-lock half of a sweep (changes/reopen-step-one T-6): nothing queued in these release tests. */
const idleRelocks = {
  dispatch: () => Promise.resolve({}),
} as unknown as RelockService;

// The release outbox (T-12; FR-18, NFR-3, design 7.6) over the fake unit of
// work. Expected values come from the scenarios of requirements.md and are
// written out. The fake feed FAILS (503) before it succeeds in every retry
// test: a feed that answers well on the first call would never run the retry
// path (the task's disqualifier).

const START = new Date('2026-11-13T10:00:00Z');
const ENDED_BY = 10;

const unavailable = () => new FeedError('unavailable', 503);

/** Reporting's answer to a release: every item released as asked. */
const releasedAll = (q: FeedReleaseQuery): FeedRelease => ({
  phaseYear: q.phaseYear,
  released: q.items.map((item) => ({
    resultId: item.resultId,
    resultCode: item.resultId + 1000,
    outcome: item.outcome,
  })),
  notReleased: [],
});

/** Reporting's answer when every item is refused for `reason`. */
const notReleasedAll =
  (reason: string) =>
  (q: FeedReleaseQuery): FeedRelease => ({
    phaseYear: q.phaseYear,
    released: [],
    notReleased: q.items.map((item) => ({
      resultId: item.resultId,
      resultCode: item.resultId + 1000,
      reason,
    })),
  });

function setup(
  wrap: (store: InMemoryReleaseStore, clock: { now: Date }) => ReleaseStore = (
    store,
  ) => store,
) {
  const world = new InMemoryAssessmentWorld();
  world.timelines.push({
    id: 1,
    name: 'Official',
    kind: 'official',
    steps: [],
  });
  world.timelines.push({ id: 2, name: 'Extra', kind: 'additional', steps: [] });
  const clock = { now: START };
  const feed = new FakeResultsFeed();
  const pauses: number[] = [];
  const service = new ReleaseService(
    wrap(new InMemoryReleaseStore(world), clock),
    feed,
    new InMemoryAssessmentUnitOfWork(world),
    () => clock.now,
    (ms) => {
      pauses.push(ms);
      return Promise.resolve();
    },
  );
  let next = 1;
  /** A finished assessment whose release is queued: the state right after an end commits. */
  const queue = (
    outcome: 'qaed' | 'not_qaed',
    extra: Partial<FakeMembership> = {},
  ) => {
    const id = next++;
    const membership: FakeMembership = {
      id,
      timelineId: 1,
      resultCode: 5000 + id,
      title: null,
      programId: 1,
      resultTypeKey: 'policy_change',
      resultId: 9000 + id,
      phaseYear: 2026,
      ...extra,
    };
    world.memberships.push(membership);
    world.assessments.push({
      id: 100 + id,
      membershipId: id,
      stepPosition: 1,
      status: outcome === 'qaed' ? 'quality_assessed' : 'returned',
      finishedBy: ENDED_BY,
      finishedAt: START,
    });
    world.releases.push({
      assessmentId: 100 + id,
      timelineResultId: id,
      resultId: membership.resultId!,
      phaseYear: membership.phaseYear!,
      outcome,
      at: START,
      status: 'pending',
    });
    return membership;
  };
  const row = (membership: FakeMembership) =>
    world.releases.find((r) => r.timelineResultId === membership.id)!;
  return { world, clock, feed, pauses, service, queue, row };
}

/** A feed whose `release` waits for the test: the deferred interleaving. */
function deferredFeed() {
  const calls: FeedReleaseQuery[] = [];
  const resolvers: Array<() => void> = [];
  const feed = {
    release: (q: FeedReleaseQuery) => {
      calls.push(q);
      return new Promise<FeedRelease>((resolve) => {
        resolvers.push(() => resolve(releasedAll(q)));
      });
    },
  } as unknown as ResultsFeed;
  return {
    feed,
    calls,
    answerAll: () => {
      for (const resolve of resolvers.splice(0)) resolve();
    },
  };
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('ReleaseService.dispatch (design 7.6)', () => {
  describe('Reporting down (FR-18 scenario)', () => {
    it('keeps the row pending after three 503s, keeps the attempt, waits 1 s then 4 s, and ends nothing', async () => {
      const { world, feed, pauses, service, queue, row } = setup();
      const membership = queue('not_qaed');
      feed.script('release', unavailable());

      const result = await service.dispatch();

      expect(feed.callsOf('release')).toHaveLength(3);
      expect(pauses).toEqual([1000, 4000]);
      expect(result).toEqual({
        attempted: 1,
        sent: 0,
        refused: 0,
        stillPending: 1,
      });
      expect(row(membership).status).toBe('pending');
      expect(world.metaOf(row(membership)).attempts).toBe(1);
      // The membership is ended only once the release is acknowledged.
      expect(membership.ended).toBeUndefined();
      expect(world.audits).toEqual([]);
    });

    it('sends the row on the next retry once Reporting answers, and ends the membership then', async () => {
      const { world, clock, feed, service, queue, row } = setup();
      const membership = queue('not_qaed');
      feed.script(
        'release',
        unavailable(),
        unavailable(),
        unavailable(),
        releasedAll,
      );

      await service.dispatch();
      expect(row(membership).status).toBe('pending');

      // Still leased a moment later: not due, not sent again.
      clock.now = new Date(START.getTime() + 30_000);
      expect(await service.dispatch()).toEqual({
        attempted: 0,
        sent: 0,
        refused: 0,
        stillPending: 0,
      });
      expect(feed.callsOf('release')).toHaveLength(3);

      // The lease (60 s) has passed.
      clock.now = new Date(START.getTime() + 61_000);
      const result = await service.dispatch();

      expect(result).toEqual({
        attempted: 1,
        sent: 1,
        refused: 0,
        stillPending: 0,
      });
      expect(row(membership).status).toBe('sent');
      expect(world.metaOf(row(membership)).attempts).toBe(2);
      expect(membership).toMatchObject({ ended: true, endReason: 'returned' });
    });

    it('stays pending at once on a 401 or a 400 without retrying, keeping the attempt', async () => {
      for (const error of [
        new FeedError('unauthorized', 401),
        new FeedError('rejected', 400),
      ]) {
        const { world, feed, pauses, service, queue, row } = setup();
        const membership = queue('qaed');
        feed.script('release', error);

        const result = await service.dispatch();

        expect(feed.callsOf('release')).toHaveLength(1);
        expect(pauses).toEqual([]);
        expect(result.stillPending).toBe(1);
        expect(row(membership).status).toBe('pending');
        expect(world.metaOf(row(membership)).attempts).toBe(1);
        expect(membership.ended).toBeUndefined();
      }
    });

    it('never throws: a feed that fails in a way no retry helps leaves the row pending', async () => {
      const { feed, service, queue, row } = setup();
      const membership = queue('qaed');
      feed.script('release', new Error('socket hang up'));

      await expect(service.dispatch()).resolves.toMatchObject({
        stillPending: 1,
      });
      expect(row(membership).status).toBe('pending');
    });
  });

  describe('the ack', () => {
    it('released: qaed becomes sent and the membership ends released_qaed; not_qaed ends returned; each with its audit row', async () => {
      const { world, feed, service, queue, row } = setup();
      const qaed = queue('qaed');
      const notQaed = queue('not_qaed');
      feed.script('release', releasedAll);

      const result = await service.dispatch();

      expect(result).toEqual({
        attempted: 2,
        sent: 2,
        refused: 0,
        stillPending: 0,
      });
      expect(feed.callsOf('release')).toEqual([
        {
          phaseYear: 2026,
          items: [
            { resultId: qaed.resultId, outcome: 'qaed' },
            { resultId: notQaed.resultId, outcome: 'not_qaed' },
          ],
        },
      ]);
      expect(row(qaed).status).toBe('sent');
      expect(row(notQaed).status).toBe('sent');
      expect(world.metaOf(row(qaed)).sentAt).toEqual(START);
      expect(world.metaOf(row(qaed)).reason).toBeNull();
      expect(qaed).toMatchObject({ ended: true, endReason: 'released_qaed' });
      expect(notQaed).toMatchObject({ ended: true, endReason: 'returned' });
      // FR-21: one `release_sent` row per release, by the person who ended the assessment, ids only.
      expect(world.audits).toEqual([
        {
          assessmentId: 101,
          actorId: ENDED_BY,
          action: 'release_sent',
          fieldKeys: null,
          commentId: null,
          requestId: `release-${world.metaOf(row(qaed)).id}`,
          at: START,
        },
        {
          assessmentId: 102,
          actorId: ENDED_BY,
          action: 'release_sent',
          fieldKeys: null,
          commentId: null,
          requestId: `release-${world.metaOf(row(notQaed)).id}`,
          at: START,
        },
      ]);
    });

    it('takes the timeline FOR SHARE, then the assessment FOR UPDATE, before it settles the row and ends the membership (design 5)', async () => {
      const { world, feed, service, queue } = setup();
      queue('qaed');
      queue('not_qaed', { timelineId: 2 });
      feed.script('release', releasedAll);

      await service.dispatch();

      expect(world.writeLog).toEqual([
        'claimDue',
        'lockTimelineShared',
        'lockTimelineShared',
        'lockReleaseAssessment',
        'settleRelease',
        'endAsReleasedQaed',
        'insertAudit',
        'lockReleaseAssessment',
        'settleRelease',
        'endAsReturned',
        'insertAudit',
      ]);
    });

    it('acknowledges a batch in ONE transaction', async () => {
      const { world, feed, service, queue } = setup();
      queue('qaed');
      queue('qaed');
      queue('not_qaed');
      feed.script('release', releasedAll);

      await service.dispatch();

      expect(world.transactions).toBe(1);
    });

    it('not_in_qa on a retry counts as sent with its reason, and the membership ends (the first send reached Reporting, its ack was lost)', async () => {
      const { world, clock, feed, service, queue, row } = setup();
      const qaed = queue('qaed');
      const notQaed = queue('not_qaed');
      // The first dispatch gets no answer (503 three times); Reporting has the release all the same, so the repeat answers not_in_qa.
      feed.script(
        'release',
        unavailable(),
        unavailable(),
        unavailable(),
        notReleasedAll('not_in_qa'),
      );

      expect(await service.dispatch()).toMatchObject({ stillPending: 2 });
      expect(row(qaed).status).toBe('pending');

      clock.now = new Date(START.getTime() + 61_000);
      const result = await service.dispatch();

      expect(result).toEqual({
        attempted: 2,
        sent: 2,
        refused: 0,
        stillPending: 0,
      });
      expect(row(qaed).status).toBe('sent');
      expect(world.metaOf(row(qaed)).reason).toBe('not_in_qa');
      expect(world.metaOf(row(qaed)).sentAt).toEqual(
        new Date('2026-11-13T10:01:01Z'),
      );
      expect(qaed).toMatchObject({ ended: true, endReason: 'released_qaed' });
      expect(notQaed).toMatchObject({ ended: true, endReason: 'returned' });
      expect(world.audits.map((a) => a.action)).toEqual([
        'release_sent',
        'release_sent',
      ]);
    });

    it('not_submitted, not_found and other_phase are refused with their reason, and the membership stays active', async () => {
      for (const reason of ['not_submitted', 'not_found', 'other_phase']) {
        const { world, feed, service, queue, row } = setup();
        const membership = queue('qaed');
        feed.script('release', notReleasedAll(reason));

        const result = await service.dispatch();

        expect(result).toEqual({
          attempted: 1,
          sent: 0,
          refused: 1,
          stillPending: 0,
        });
        expect(row(membership).status).toBe('refused');
        expect(world.metaOf(row(membership)).reason).toBe(reason);
        expect(world.metaOf(row(membership)).sentAt).toBeNull();
        expect(membership.ended).toBeUndefined();
        expect(world.audits.map((a) => a.action)).toEqual(['release_refused']);
      }
    });

    it('does not take a refused row again, and a mixed answer settles each row on its own', async () => {
      const { world, feed, service, queue, row } = setup();
      const ok = queue('qaed');
      const refused = queue('qaed');
      feed.script('release', (q: FeedReleaseQuery) => ({
        phaseYear: q.phaseYear,
        released: [{ resultId: ok.resultId!, resultCode: 1, outcome: 'qaed' }],
        notReleased: [
          {
            resultId: refused.resultId!,
            resultCode: 2,
            reason: 'not_submitted',
          },
        ],
      }));

      await service.dispatch();
      expect(row(ok).status).toBe('sent');
      expect(row(refused).status).toBe('refused');

      world.releaseMeta.get(row(refused).assessmentId)!.leaseUntil = null;
      expect(await service.dispatch()).toEqual({
        attempted: 0,
        sent: 0,
        refused: 0,
        stillPending: 0,
      });
      expect(feed.callsOf('release')).toHaveLength(1);
    });

    it('ends a round-2 membership as released_qaed, and leaves a round-2 returned one active (round 1 only, P-1)', async () => {
      const { feed, service, queue, row } = setup();
      const qaed = queue('qaed', { round: 2 });
      const returned = queue('not_qaed', { round: 2 });
      feed.script('release', releasedAll);

      await service.dispatch();

      expect(qaed).toMatchObject({ ended: true, endReason: 'released_qaed' });
      // The release is sent; `endAsReturned` is a no-op on a round-2 row.
      expect(row(returned).status).toBe('sent');
      expect(returned.ended).toBeUndefined();
    });

    it('leaves an item Reporting did not answer pending', async () => {
      const { feed, service, queue, row } = setup();
      const membership = queue('qaed');
      feed.script('release', (q: FeedReleaseQuery) => ({
        phaseYear: q.phaseYear,
        released: [],
        notReleased: [],
      }));

      const result = await service.dispatch();

      expect(result.stillPending).toBe(1);
      expect(row(membership).status).toBe('pending');
    });

    it('rolls the whole batch back when the ack transaction fails, leaves the rows pending and does not throw', async () => {
      const { world, feed, service, queue, row } = setup();
      const first = queue('qaed');
      const second = queue('not_qaed');
      feed.script('release', releasedAll);
      world.beforeLockTimeline = () => {
        throw new Error('connection lost');
      };

      const result = await service.dispatch();

      expect(result).toEqual({
        attempted: 2,
        sent: 0,
        refused: 0,
        stillPending: 2,
      });
      expect(row(first).status).toBe('pending');
      expect(row(second).status).toBe('pending');
      expect(first.ended).toBeUndefined();
      expect(world.audits).toEqual([]);
    });

    it('writes nothing for a row another dispatcher settled while this one was sending', async () => {
      const { world, feed, service, queue, row } = setup();
      const membership = queue('qaed');
      feed.script('release', (q: FeedReleaseQuery) => {
        // The lease ran out and a second dispatcher acknowledged the row first.
        row(membership).status = 'sent';
        return releasedAll(q);
      });

      const result = await service.dispatch();

      expect(result).toEqual({
        attempted: 1,
        sent: 0,
        refused: 0,
        stillPending: 1,
      });
      expect(membership.ended).toBeUndefined();
      expect(world.audits).toEqual([]);
    });
  });

  // @akili-spec changes/reopen-step-one
  describe('a late ack on a row a reopen cancelled (reopen-step-one FR-4, FR-5, DD-6, DD-14, N-1)', () => {
    const REOPEN = 7;
    const SETTLED_AT = new Date('2026-11-12T08:00:00Z');
    const SETTLED_COUNTS = { relocked: 1, notRelocked: 0, relockSuperseded: 0 };
    type Scenario = ReturnType<typeof setup>;
    /** The reopen row, already settled: its counts sum to the re-locks it had. */
    const settledReopen = (world: Scenario['world']) =>
      world.reopens.push({
        id: REOPEN,
        settledAt: SETTLED_AT,
        settledCounts: SETTLED_COUNTS,
      });
    /** A reopen cancels the row while the send is in flight; Reporting still answers `answer`. */
    const cancelDuringSend = (
      s: Scenario,
      membership: FakeMembership,
      answer: (q: FeedReleaseQuery) => FeedRelease = releasedAll,
      /** What else the reopen's transaction commits at that moment. */
      alsoQueued?: () => void,
    ) =>
      s.feed.script('release', (q: FeedReleaseQuery) => {
        const cancelled = s.row(membership);
        cancelled.status = 'cancelled';
        cancelled.reopenId = REOPEN;
        alsoQueued?.();
        return answer(q);
      });

    /**
     * What the reopen leaves on the assessment (design 5): `finished_by` and
     * `ended_by_system` cleared, plus the audit history: the end (`end`, or none)
     * and the reopen's own row, by another person, which the lookup must skip.
     */
    const reopened = (
      s: Scenario,
      membership: FakeMembership,
      end: { action: AssessmentAuditAction; actorId: number | null } | null,
    ) => {
      const assessment = s.world.assessments.find(
        (a) => a.membershipId === membership.id,
      )!;
      assessment.finishedBy = null;
      assessment.endedBySystem = false;
      const audit = (
        action: AssessmentAuditAction,
        actorId: number | null,
      ): FakeAuditEvent => ({
        assessmentId: assessment.id,
        actorId,
        action,
        fieldKeys: null,
        commentId: null,
        requestId: null,
        at: new Date('2026-11-10T08:00:00Z'),
      });
      if (end !== null) s.world.audits.push(audit(end.action, end.actorId));
      s.world.audits.push(audit('reopen', 4444));
    };
    const releaseAudits = (s: Scenario) =>
      s.world.audits.filter((a) => a.action === 'release_sent');

    it('a cancelled not_qaed row acked released becomes sent and superseded, queues ONE re-lock and does not end the membership', async () => {
      const s = setup();
      const membership = s.queue('not_qaed');
      settledReopen(s.world);
      reopened(s, membership, { action: 'end_returned', actorId: 77 });
      cancelDuringSend(s, membership);

      const result = await s.service.dispatch();

      expect(result).toMatchObject({ attempted: 1, sent: 1, refused: 0 });
      expect(s.row(membership).status).toBe('sent');
      expect(s.row(membership).supersededAt).toEqual(START);
      expect(s.world.metaOf(s.row(membership)).sentAt).toEqual(START);
      expect(membership.ended).toBeUndefined();
      expect(s.world.relocks).toEqual([
        {
          reopenId: REOPEN,
          timelineResultId: membership.id,
          resultId: membership.resultId,
          phaseYear: 2026,
          status: 'pending',
          reason: null,
          createdAt: START,
          answeredAt: null,
        },
      ]);
      // The audit row is the release's own and names the person who ended the assessment (an Admin, after the close), read from the end audit row: the reopen cleared `finished_by`.
      expect(releaseAudits(s)).toEqual([
        {
          assessmentId: 101,
          actorId: 77,
          action: 'release_sent',
          fieldKeys: null,
          commentId: null,
          requestId: `release-${s.world.metaOf(s.row(membership)).id}`,
          at: START,
        },
      ]);
    });

    it('a late ack whose assessment was last ended by the system writes a release_sent row with a NULL actor', async () => {
      const s = setup();
      const membership = s.queue('not_qaed');
      settledReopen(s.world);
      // An Admin's end came earlier; the latest end is the system's close.
      reopened(s, membership, { action: 'end_returned', actorId: 77 });
      reopened(s, membership, { action: 'close_returned', actorId: null });
      cancelDuringSend(s, membership);

      await s.service.dispatch();

      expect(releaseAudits(s)).toHaveLength(1);
      expect(releaseAudits(s)[0]).toMatchObject({ actorId: null });
    });

    it('a late ack with no end audit row and no system flag writes no audit row and names no_actor (as the normal ack does)', async () => {
      const lines: Array<Record<string, unknown>> = [];
      vi.spyOn(Logger.prototype, 'log').mockImplementation((line: unknown) => {
        lines.push(JSON.parse(String(line)) as Record<string, unknown>);
      });
      try {
        const s = setup();
        const membership = s.queue('not_qaed');
        settledReopen(s.world);
        reopened(s, membership, null);
        cancelDuringSend(s, membership);

        const result = await s.service.dispatch();

        expect(result).toMatchObject({ sent: 1 });
        expect(s.row(membership).status).toBe('sent');
        expect(releaseAudits(s)).toEqual([]);
        expect(lines).toMatchObject([
          { outcome: 'sent', note: 'relock_queued no_actor' },
        ]);
      } finally {
        vi.restoreAllMocks();
      }
    });

    it('a cancelled row with no reopen is dropped with ONE warn line (late_ack_dropped) and writes nothing', async () => {
      const warns: Array<Record<string, unknown>> = [];
      vi.spyOn(Logger.prototype, 'warn').mockImplementation((line: unknown) => {
        warns.push(JSON.parse(String(line)) as Record<string, unknown>);
      });
      try {
        const s = setup();
        const membership = s.queue('not_qaed');
        settledReopen(s.world);
        s.feed.script('release', (q: FeedReleaseQuery) => {
          s.row(membership).status = 'cancelled';
          return releasedAll(q);
        });

        const result = await s.service.dispatch();

        expect(result).toMatchObject({ sent: 0 });
        expect(s.row(membership).status).toBe('cancelled');
        expect(s.world.relocks).toEqual([]);
        expect(s.world.audits).toEqual([]);
        expect(warns).toEqual([
          {
            event: 'assessment_release',
            outcome: 'late_ack_dropped',
            releaseId: s.world.metaOf(s.row(membership)).id,
            assessmentId: 101,
          },
        ]);
      } finally {
        vi.restoreAllMocks();
      }
    });

    it('the late ack clears the reopen counts BEFORE it queues the re-lock (no S-to-X upgrade on the reopen row)', async () => {
      const s = setup();
      const membership = s.queue('not_qaed');
      settledReopen(s.world);
      reopened(s, membership, { action: 'end_returned', actorId: 77 });
      cancelDuringSend(s, membership);

      await s.service.dispatch();

      const log = s.world.writeLog;
      expect(log.indexOf('clearSettled')).toBeGreaterThan(-1);
      expect(log.indexOf('clearSettled')).toBeLessThan(
        log.indexOf('queueRelock'),
      );
    });

    it('a cancelled qaed row acked released queues a not_taken re-lock with qaed_in_reporting and tries no intake', async () => {
      const s = setup();
      const membership = s.queue('qaed');
      settledReopen(s.world);
      reopened(s, membership, { action: 'end_quality_assessed', actorId: 88 });
      cancelDuringSend(s, membership);

      await s.service.dispatch();

      // The qaed late ack names the ender by the same rule.
      expect(releaseAudits(s)).toMatchObject([{ actorId: 88 }]);

      expect(s.row(membership).status).toBe('sent');
      expect(s.row(membership).supersededAt).toEqual(START);
      expect(membership.ended).toBeUndefined();
      expect(s.world.relocks).toEqual([
        {
          reopenId: REOPEN,
          timelineResultId: membership.id,
          resultId: membership.resultId,
          phaseYear: 2026,
          status: 'not_taken',
          reason: 'qaed_in_reporting',
          createdAt: START,
          answeredAt: START,
        },
      ]);
      // No `pending` re-lock exists, so nothing sends an intake call for it.
      expect(s.world.relocks.some((r) => r.status === 'pending')).toBe(false);
    });

    it('not_in_qa counts as released: the row is sent, superseded and locked again', async () => {
      const s = setup();
      const membership = s.queue('not_qaed');
      settledReopen(s.world);
      cancelDuringSend(s, membership, notReleasedAll('not_in_qa'));

      await s.service.dispatch();

      expect(s.row(membership).status).toBe('sent');
      expect(s.world.metaOf(s.row(membership)).reason).toBe('not_in_qa');
      expect(s.world.relocks.map((r) => r.status)).toEqual(['pending']);
    });

    /** The re-lock the reopen queued itself for a release it cancelled while it was attempted (design 7, option A-prime). */
    const queuedByReopen = (
      s: Scenario,
      membership: FakeMembership,
      status: 'pending' | 'taken' = 'pending',
    ) =>
      s.world.relocks.push({
        reopenId: REOPEN,
        timelineResultId: membership.id,
        resultId: membership.resultId!,
        phaseYear: 2026,
        status,
        reason: null,
        createdAt: new Date('2026-11-10T08:00:00Z'),
        answeredAt: status === 'pending' ? null : START,
      });

    it('a late not_qaed ack finds the re-lock the reopen already queued: no second row, the release is still settled (option A-prime)', async () => {
      const s = setup();
      const membership = s.queue('not_qaed');
      settledReopen(s.world);
      reopened(s, membership, { action: 'end_returned', actorId: 77 });
      cancelDuringSend(s, membership, releasedAll, () =>
        queuedByReopen(s, membership),
      );

      await s.service.dispatch();

      expect(s.row(membership).status).toBe('sent');
      expect(s.row(membership).supersededAt).toEqual(START);
      expect(s.world.relocks).toHaveLength(1);
      expect(s.world.relocks[0]).toMatchObject({
        status: 'pending',
        reason: null,
        answeredAt: null,
      });
    });

    it('a late qaed ack turns the still-pending queued re-lock into not_taken with qaed_in_reporting, and leaves an answered one alone', async () => {
      const pending = setup();
      const first = pending.queue('qaed');
      settledReopen(pending.world);
      cancelDuringSend(pending, first, releasedAll, () =>
        queuedByReopen(pending, first),
      );

      await pending.service.dispatch();

      expect(pending.world.relocks).toHaveLength(1);
      expect(pending.world.relocks[0]).toMatchObject({
        status: 'not_taken',
        reason: 'qaed_in_reporting',
        answeredAt: START,
      });

      const answered = setup();
      const second = answered.queue('qaed');
      settledReopen(answered.world);
      cancelDuringSend(answered, second, releasedAll, () =>
        queuedByReopen(answered, second, 'taken'),
      );

      await answered.service.dispatch();

      expect(answered.world.relocks).toHaveLength(1);
      expect(answered.world.relocks[0]).toMatchObject({
        status: 'taken',
        reason: null,
      });
    });

    it('a refusal on a cancelled row writes nothing: Reporting did not release it', async () => {
      const s = setup();
      const membership = s.queue('not_qaed');
      settledReopen(s.world);
      cancelDuringSend(s, membership, notReleasedAll('result_not_found'));

      await s.service.dispatch();

      expect(s.row(membership).status).toBe('cancelled');
      expect(s.row(membership).supersededAt).toBeUndefined();
      expect(s.world.relocks).toEqual([]);
      expect(s.world.audits).toEqual([]);
    });

    it('a row another dispatcher already sent writes nothing: no re-lock, no audit row, no change to the reopen', async () => {
      const s = setup();
      const membership = s.queue('not_qaed');
      settledReopen(s.world);
      s.feed.script('release', (q: FeedReleaseQuery) => {
        s.row(membership).status = 'sent';
        return releasedAll(q);
      });

      await s.service.dispatch();

      expect(s.world.relocks).toEqual([]);
      expect(s.world.audits).toEqual([]);
      expect(s.row(membership).supersededAt).toBeUndefined();
      expect(s.world.reopens[0]).toMatchObject({ settledAt: SETTLED_AT });
    });

    it('a late ack clears settled_at and settled_counts of ITS reopen, and leaves another reopen alone (N-1)', async () => {
      const s = setup();
      const membership = s.queue('not_qaed');
      settledReopen(s.world);
      s.world.reopens.push({
        id: 8,
        settledAt: SETTLED_AT,
        settledCounts: SETTLED_COUNTS,
      });
      cancelDuringSend(s, membership);

      await s.service.dispatch();

      expect(s.world.reopens).toEqual([
        { id: REOPEN, settledAt: null, settledCounts: null },
        { id: 8, settledAt: SETTLED_AT, settledCounts: SETTLED_COUNTS },
      ]);
    });

    it('a release whose result has a pending re-lock is not claimed; the other result is, and the held one goes once the re-lock is answered (DD-14, S-1)', async () => {
      const s = setup();
      const held = s.queue('not_qaed');
      const free = s.queue('not_qaed');
      s.world.relocks.push({
        reopenId: REOPEN,
        timelineResultId: held.id,
        resultId: held.resultId!,
        phaseYear: 2026,
        status: 'pending',
        reason: null,
        createdAt: START,
        answeredAt: null,
      });
      s.feed.script('release', releasedAll);

      const first = await s.service.dispatch();

      expect(first).toMatchObject({ attempted: 1, sent: 1 });
      expect(s.feed.callsOf('release')).toEqual([
        {
          phaseYear: 2026,
          items: [{ resultId: free.resultId, outcome: 'not_qaed' }],
        },
      ]);
      expect(s.row(held).status).toBe('pending');

      s.world.relocks[0]!.status = 'taken';
      const second = await s.service.dispatch();

      expect(second).toMatchObject({ attempted: 1, sent: 1 });
      expect(s.row(held).status).toBe('sent');
    });

    it('a cancelled row is never claimed', async () => {
      const s = setup();
      const cancelled = s.queue('not_qaed');
      const due = s.queue('not_qaed');
      s.row(cancelled).status = 'cancelled';
      s.row(cancelled).reopenId = REOPEN;
      s.feed.script('release', releasedAll);

      const result = await s.service.dispatch();

      expect(result).toMatchObject({ attempted: 1, sent: 1 });
      expect(s.feed.callsOf('release')).toEqual([
        {
          phaseYear: 2026,
          items: [{ resultId: due.resultId, outcome: 'not_qaed' }],
        },
      ]);
      expect(s.row(cancelled).status).toBe('cancelled');
    });
  });

  describe('batches (P-4)', () => {
    it('51 due rows are sent in two calls of at most 50', async () => {
      const { feed, service, queue } = setup();
      for (let i = 0; i < 51; i++) queue('qaed');
      feed.script('release', releasedAll);

      const result = await service.dispatch();

      expect(
        feed
          .callsOf('release')
          .map((q) => (q as FeedReleaseQuery).items.length),
      ).toEqual([50, 1]);
      expect(result).toEqual({
        attempted: 51,
        sent: 51,
        refused: 0,
        stillPending: 0,
      });
    });

    it('sends one call per phase year', async () => {
      const { feed, service, queue } = setup();
      queue('qaed', { phaseYear: 2026 });
      queue('qaed', { phaseYear: 2025 });
      queue('not_qaed', { phaseYear: 2026 });
      feed.script('release', releasedAll);

      // A claim of fewer than 50 rows ends the drain (FR-8): each year is its own claim, so one call per dispatch.
      while ((await service.dispatch()).attempted > 0);

      const calls = feed.callsOf('release') as FeedReleaseQuery[];
      expect(
        calls
          .map((q) => [q.phaseYear, q.items.length] as const)
          .sort((x, y) => x[0] - y[0]),
      ).toEqual([
        [2025, 1],
        [2026, 2],
      ]);
    });
  });

  describe('one claim is one batch', () => {
    it('a result in two memberships of one year goes to two calls, never twice in one (P-4)', async () => {
      const { feed, service, queue } = setup();
      queue('qaed', { resultId: 4242 });
      queue('qaed', { resultId: 4242, timelineId: 2 });
      feed.script('release', releasedAll);

      // The first claim is short, so it ends the drain; the second row goes with the next dispatch.
      const first = await service.dispatch();
      const second = await service.dispatch();

      const calls = feed.callsOf('release') as FeedReleaseQuery[];
      expect(calls.map((q) => q.items.length)).toEqual([1, 1]);
      expect(first.attempted + second.attempted).toBe(2);
    });

    it('a bounded sweep runs at most maxRounds batches and leaves the rest due', async () => {
      const { feed, service, queue, row } = setup();
      // Four full batches (a short claim would end the drain before maxRounds does).
      const years = [2021, 2022, 2023, 2024];
      const rows = years.map((year) =>
        Array.from({ length: 50 }, () => queue('qaed', { phaseYear: year })),
      );
      feed.script('release', releasedAll);

      const result = await service.dispatch({ maxRounds: 3 });

      expect(feed.callsOf('release')).toHaveLength(3);
      expect(result).toMatchObject({ attempted: 150, sent: 150 });
      expect(row(rows[3]![0]!).status).toBe('pending');
      expect(await service.dispatch()).toMatchObject({
        attempted: 50,
        sent: 50,
      });
    });
  });

  describe('what the ack could not do is on the log line', () => {
    let lines: Array<Record<string, unknown>>;
    beforeEach(() => {
      lines = [];
      vi.spyOn(Logger.prototype, 'log').mockImplementation((line: unknown) => {
        lines.push(JSON.parse(String(line)) as Record<string, unknown>);
      });
    });
    afterEach(() => vi.restoreAllMocks());

    it('names already_ended, not_round_1 and no_actor, and still settles the row', async () => {
      const { world, feed, service, queue, row } = setup();
      const ended = queue('qaed', { ended: true, endReason: 'returned' });
      const round2 = queue('not_qaed', { round: 2 });
      const anonymous = queue('qaed');
      world.assessments.find(
        (a) => a.membershipId === anonymous.id,
      )!.finishedBy = null;
      feed.script('release', releasedAll);

      await service.dispatch();

      const notes = Object.fromEntries(
        lines.map((l) => [l.assessmentId, l.note]),
      );
      expect(notes).toEqual({
        [100 + ended.id]: 'already_ended',
        [100 + round2.id]: 'not_round_1',
        [100 + anonymous.id]: 'no_actor',
      });
      expect(row(anonymous).status).toBe('sent');
      expect(world.audits.map((a) => a.assessmentId)).toEqual([
        100 + ended.id,
        100 + round2.id,
      ]);
    });
  });

  describe('two dispatchers (FR-18: AND IT MUST NOT send two releases for one end)', () => {
    it('sends one release for the row while both are in flight, and the second finds nothing due', async () => {
      const { world, service: _unused, queue, clock } = setup();
      const { feed, calls, answerAll } = deferredFeed();
      const newInstance = () =>
        new ReleaseService(
          new InMemoryReleaseStore(world),
          feed,
          new InMemoryAssessmentUnitOfWork(world),
          () => clock.now,
          () => Promise.resolve(),
        );
      // Two API processes: one service each, so each has its own send gate (a gate serializes the calls of ONE process, design 7.8).
      const service = newInstance();
      const otherProcess = newInstance();
      const membership = queue('qaed');

      const first = service.dispatch();
      await vi.waitFor(() => expect(calls).toHaveLength(1));
      // The first is waiting on Reporting; the second runs now.
      const second = await Promise.race([
        otherProcess.dispatch(),
        sleep(100).then(() => 'hung'),
      ]);

      expect(second).toEqual({
        attempted: 0,
        sent: 0,
        refused: 0,
        stillPending: 0,
      });
      expect(calls).toHaveLength(1);

      answerAll();
      expect(await first).toMatchObject({ attempted: 1, sent: 1 });
      expect(calls).toHaveLength(1);
      expect(membership).toMatchObject({
        ended: true,
        endReason: 'released_qaed',
      });
      expect(world.audits.map((a) => a.action)).toEqual(['release_sent']);
    });
  });

  describe('a lease that runs out during a slow round (FR-18, NFR-3)', () => {
    it('sends each row once: the first batch takes longer than the lease, a second dispatcher starts during the second send', async () => {
      const { world, clock, queue } = setup();
      const calls: FeedReleaseQuery[] = [];
      const resolvers: Array<() => void> = [];
      const feed = {
        release: (q: FeedReleaseQuery) => {
          calls.push(q);
          if (calls.length === 1) {
            // Reporting is slow: the first batch uses 40 s.
            clock.now = new Date(clock.now.getTime() + 40_000);
            return Promise.resolve(releasedAll(q));
          }
          return new Promise<FeedRelease>((resolve) => {
            resolvers.push(() => resolve(releasedAll(q)));
          });
        },
      } as unknown as ResultsFeed;
      const newInstance = () =>
        new ReleaseService(
          new InMemoryReleaseStore(world),
          feed,
          new InMemoryAssessmentUnitOfWork(world),
          () => clock.now,
          () => Promise.resolve(),
        );
      // Two API processes, each with its own send gate (design 7.8). The first batch is full, so the first call goes on to a second round.
      const service = newInstance();
      const otherProcess = newInstance();
      const earlyRows = Array.from({ length: 50 }, () =>
        queue('qaed', { phaseYear: 2025 }),
      );
      const early = earlyRows[0]!;
      const late = queue('qaed', { phaseYear: 2026 });

      const first = service.dispatch();
      await vi.waitFor(() => expect(calls).toHaveLength(2));
      // 61 s after the start: any lease taken at the start has run out.
      clock.now = new Date(START.getTime() + 61_000);
      const second = await Promise.race([
        otherProcess.dispatch(),
        sleep(100).then(() => 'hung' as const),
      ]);

      expect(second).toEqual({
        attempted: 0,
        sent: 0,
        refused: 0,
        stillPending: 0,
      });
      expect(calls.map((q) => q.phaseYear)).toEqual([2025, 2026]);

      for (const resolve of resolvers.splice(0)) resolve();
      expect(await first).toMatchObject({ attempted: 51, sent: 51 });
      expect(early).toMatchObject({ ended: true });
      expect(late).toMatchObject({ ended: true });
      expect(world.audits.map((a) => a.action)).toEqual(
        Array.from({ length: 51 }, () => 'release_sent'),
      );
    });

    it('keeps the worst-case time of one send below the lease', () => {
      expect(WORST_CASE_SEND_MS).toBeLessThan(RELEASE_LEASE_MS);
      // 3 tries of the 10 s feed timeout, plus 1 s and 4 s waits spread 20 % up.
      expect(WORST_CASE_SEND_MS).toBe(3 * 10_000 + 5_000 * 1.2);
    });
  });

  describe('hardening of the claim (T-14)', () => {
    /** The pool wait before the claim's transaction: the clock moves between the service's decision and the transaction's first statement. */
    const slowPool =
      (waitMs: number) =>
      (store: InMemoryReleaseStore, clock: { now: Date }): ReleaseStore => ({
        list: (status) => store.list(status),
        deferUntil: (ids, until, attempts) =>
          store.deferUntil(ids, until, attempts),
        listStuck: (min) => store.listStuck(min),
        claimDue: (...args) => {
          clock.now = new Date(clock.now.getTime() + waitMs);
          return store.claimDue(...args);
        },
      });
    /** Time that passes AFTER the claim committed and before the send starts (a slow ack of the previous round, a busy event loop). */
    const lateAfterClaim =
      (lateMs: number) =>
      (store: InMemoryReleaseStore, clock: { now: Date }): ReleaseStore => ({
        list: (status) => store.list(status),
        deferUntil: (ids, until, attempts) =>
          store.deferUntil(ids, until, attempts),
        listStuck: (min) => store.listStuck(min),
        claimDue: async (...args) => {
          const rows = await store.claimDue(...args);
          clock.now = new Date(clock.now.getTime() + lateMs);
          return rows;
        },
      });

    it('measures the lease from the clock read INSIDE the claim, after a pool wait', async () => {
      const { world, feed, service, queue, row } = setup(slowPool(30_000));
      const membership = queue('qaed');
      feed.script('release', releasedAll);

      await service.dispatch();

      // The service decided at START; the transaction began 30 s later: the lease runs from there.
      expect(world.metaOf(row(membership)).leaseUntil).toEqual(
        new Date(START.getTime() + 30_000 + RELEASE_LEASE_MS),
      );
    });

    it('sends when exactly the worst-case send still fits in the lease', async () => {
      const { feed, service, queue, row } = setup(
        lateAfterClaim(RELEASE_LEASE_MS - WORST_CASE_SEND_MS),
      );
      const membership = queue('qaed');
      feed.script('release', releasedAll);

      await service.dispatch();

      expect(feed.callsOf('release')).toHaveLength(1);
      expect(row(membership).status).toBe('sent');
    });

    it('skips a claimed batch whose lease can no longer cover a worst-case send: nothing is sent, the rows stay pending and the next dispatch after the lease sends them', async () => {
      const { world, clock, feed, service, queue, row } = setup(
        lateAfterClaim(RELEASE_LEASE_MS - WORST_CASE_SEND_MS + 1),
      );
      const membership = queue('qaed');
      feed.script('release', releasedAll);
      const warn = vi
        .spyOn(Logger.prototype, 'warn')
        .mockImplementation(() => {});

      const result = await service.dispatch();

      expect(feed.callsOf('release')).toHaveLength(0);
      expect(result).toEqual({
        attempted: 1,
        sent: 0,
        refused: 0,
        stillPending: 1,
      });
      expect(row(membership).status).toBe('pending');
      expect(JSON.parse(String(warn.mock.calls[0]![0]))).toEqual({
        event: 'assessment_release',
        outcome: 'lease_short',
        phaseYear: 2026,
        rows: 1,
      });
      warn.mockRestore();

      // The lease runs out and the row is due again.
      clock.now = new Date(START.getTime() + 2 * RELEASE_LEASE_MS);
      const later = await new ReleaseService(
        new InMemoryReleaseStore(world),
        feed,
        new InMemoryAssessmentUnitOfWork(world),
        () => clock.now,
      ).dispatch();
      expect(later.sent).toBe(1);
      expect(row(membership).status).toBe('sent');
    });

    it('takes the feed timeout from the one the feed client uses, not a copy', () => {
      expect(WORST_CASE_SEND_MS).toBe(3 * CATALOG_TIMEOUT_MS + 5_000 * 1.2);
    });

    it('tries the next due phase year when every row of the oldest year is locked by another dispatcher', async () => {
      const { world, feed, service, queue, row } = setup();
      const old = queue('qaed', { phaseYear: 2025 });
      const current = queue('qaed', { phaseYear: 2026 });
      feed.script('release', releasedAll);
      // Another dispatcher holds the 2025 row (`SKIP LOCKED` leaves it out).
      world.lockedReleaseIds.add(world.metaOf(row(old)).id);

      const result = await service.dispatch();

      expect(feed.callsOf('release')).toHaveLength(1);
      expect(feed.callsOf('release')[0]!.phaseYear).toBe(2026);
      expect(result.sent).toBe(1);
      expect(row(current).status).toBe('sent');
      // The locked row was neither sent nor leased by this dispatch.
      expect(row(old).status).toBe('pending');
      expect(world.metaOf(row(old))).toMatchObject({
        attempts: 0,
        leaseUntil: null,
      });
    });
  });

  describe('the fake claims as MySQL does (T-14)', () => {
    it('applies the limit BEFORE the result-id dedupe, so a duplicate inside the limit leaves a shorter batch', async () => {
      const { world, queue } = setup();
      queue('qaed', { resultId: 7001 });
      queue('not_qaed', { resultId: 7001 });
      queue('qaed', { resultId: 7003 });

      const rows = await new InMemoryReleaseStore(world).claimDue(
        () => START,
        RELEASE_LEASE_MS,
        2,
      );

      // `limit 2` reads rows 1 and 2; they share a result id, so one is kept. Row 3 waits for the next claim.
      expect(rows.map((r) => r.resultId)).toEqual([7001]);
    });

    it('stops counting attempts at 255 (a tinyint)', async () => {
      const { world, queue, row } = setup();
      const membership = queue('qaed');
      world.metaOf(row(membership)).attempts = 255;

      const rows = await new InMemoryReleaseStore(world).claimDue(
        () => START,
        RELEASE_LEASE_MS,
        50,
      );

      expect(rows[0]!.attempts).toBe(255);
      expect(world.metaOf(row(membership)).attempts).toBe(255);
    });
  });

  describe('the log line (FR-21, NFR-5)', () => {
    let lines: Array<Record<string, unknown>>;
    beforeEach(() => {
      lines = [];
      for (const level of ['log', 'warn', 'error'] as const) {
        vi.spyOn(Logger.prototype, level).mockImplementation(
          (line: unknown) => {
            lines.push(JSON.parse(String(line)) as Record<string, unknown>);
          },
        );
      }
    });
    afterEach(() => vi.restoreAllMocks());

    it('is event assessment_release and carries ids and a reason word only', async () => {
      const { feed, service, queue } = setup();
      queue('qaed');
      queue('qaed');
      feed.script('release', (q: FeedReleaseQuery) => ({
        phaseYear: q.phaseYear,
        released: [
          { resultId: q.items[0]!.resultId, resultCode: 1, outcome: 'qaed' },
        ],
        notReleased: [
          {
            resultId: q.items[1]!.resultId,
            resultCode: 2,
            reason: 'not_submitted',
          },
        ],
      }));

      await service.dispatch();

      expect(lines.map((l) => l.event)).toEqual([
        'assessment_release',
        'assessment_release',
      ]);
      expect(lines).toEqual([
        {
          event: 'assessment_release',
          outcome: 'sent',
          releaseId: 500,
          assessmentId: 101,
        },
        {
          event: 'assessment_release',
          outcome: 'refused',
          releaseId: 501,
          assessmentId: 102,
          reason: 'not_submitted',
        },
      ]);
    });

    it('names a failed send by phase year, the kind of failure and the row count, never a body or a message', async () => {
      const { feed, service, queue } = setup();
      queue('qaed');
      feed.script('release', unavailable());

      await service.dispatch();

      expect(lines).toEqual([
        {
          event: 'assessment_release',
          outcome: 'send_failed',
          phaseYear: 2026,
          kind: 'unavailable',
          rows: 1,
        },
      ]);
    });
  });
});

describe('the backoff and the sweep safety net (P2-3910 bug)', () => {
  const MIN = 60_000;
  const lease = (
    world: InMemoryAssessmentWorld,
    row: { assessmentId: number },
  ) => world.releaseMeta.get(row.assessmentId)!.leaseUntil;

  describe('the backoff table', () => {
    it('doubles from a minute and stops at 30 minutes', () => {
      expect([1, 2, 3, 4, 5, 6, 7, 10, 12, 255].map(releaseBackoffMs)).toEqual(
        [1, 2, 4, 8, 16, 30, 30, 30, 30, 30].map((minutes) => minutes * MIN),
      );
    });
  });

  describe('every failure path leaves the row waiting its backoff', () => {
    it('a failed send (three 503s): the lease is now + 1 min for attempt 1, and nothing is due until it passes', async () => {
      const { world, feed, clock, service, queue, row } = setup();
      const membership = queue('qaed');
      feed.script('release', unavailable(), unavailable(), unavailable());

      await service.dispatch();

      expect(lease(world, row(membership))).toEqual(
        new Date(START.getTime() + MIN),
      );
      clock.now = new Date(START.getTime() + MIN - 1000);
      expect((await service.dispatch()).attempted).toBe(0);
      clock.now = new Date(START.getTime() + MIN + 1000);
      feed.script('release', releasedAll);
      expect(await service.dispatch()).toMatchObject({ attempted: 1, sent: 1 });
    });

    it('waits 2, 4, 8, 16 and then 30 minutes as the attempts grow', async () => {
      const { world, feed, clock, service, queue, row } = setup();
      const membership = queue('qaed');
      feed.script('release', unavailable());
      const waits: number[] = [];
      for (let attempt = 1; attempt <= 7; attempt++) {
        await service.dispatch();
        waits.push(
          (lease(world, row(membership))!.getTime() - clock.now.getTime()) /
            MIN,
        );
        clock.now = new Date(lease(world, row(membership))!.getTime() + 1000);
      }
      expect(waits).toEqual([1, 2, 4, 8, 16, 30, 30]);
    });

    it('an unanswered row waits its backoff, and an answered one next to it is not deferred', async () => {
      const { world, feed, service, queue, row } = setup();
      const answered = queue('qaed');
      const silent = queue('qaed');
      feed.script('release', (q: FeedReleaseQuery) => ({
        phaseYear: q.phaseYear,
        released: [
          { resultId: q.items[0]!.resultId, resultCode: 1, outcome: 'qaed' },
        ],
        notReleased: [],
      }));

      await service.dispatch();

      expect(row(answered).status).toBe('sent');
      expect(lease(world, row(silent))).toEqual(
        new Date(START.getTime() + MIN),
      );
    });

    it('a rolled-back ack waits its backoff', async () => {
      const { world, feed, service, queue, row } = setup();
      const membership = queue('qaed');
      feed.script('release', releasedAll);
      world.beforeLockTimeline = () => {
        throw new Error('connection lost');
      };

      await service.dispatch();

      expect(row(membership).status).toBe('pending');
      expect(lease(world, row(membership))).toEqual(
        new Date(START.getTime() + MIN),
      );
    });

    it('a row that was settled meanwhile is not deferred (the conditional UPDATE needs it still pending)', async () => {
      const { world, queue, row } = setup();
      const membership = queue('qaed');
      row(membership).status = 'sent';

      await new InMemoryReleaseStore(world).deferUntil(
        [world.metaOf(row(membership)).id],
        new Date(START.getTime() + MIN),
        0,
      );

      expect(lease(world, row(membership))).toBeNull();
    });

    it('a late defer of a dispatcher whose lease ran out does not touch a row another dispatcher re-claimed', async () => {
      const { world, clock, queue, row } = setup();
      const membership = queue('qaed');
      const store = new InMemoryReleaseStore(world);
      // A claims (attempts 1); its lease runs out; B claims the row again (attempts 2).
      const [byA] = await store.claimDue(() => clock.now, RELEASE_LEASE_MS, 50);
      clock.now = new Date(clock.now.getTime() + RELEASE_LEASE_MS + 1000);
      const [byB] = await store.claimDue(() => clock.now, RELEASE_LEASE_MS, 50);
      expect([byA!.attempts, byB!.attempts]).toEqual([1, 2]);

      // A's ack finally fails and A defers with ITS claim's attempts.
      await store.deferUntil(
        [byA!.id],
        new Date(clock.now.getTime() + 60 * MIN),
        byA!.attempts,
      );

      expect(lease(world, row(membership))).toEqual(byB!.leaseUntil);
      // B's own defer (attempts 2) does land.
      await store.deferUntil(
        [byB!.id],
        new Date(clock.now.getTime() + 2 * MIN),
        2,
      );
      expect(lease(world, row(membership))).toEqual(
        new Date(clock.now.getTime() + 2 * MIN),
      );
    });

    it('a failing defer is logged and never makes dispatch throw', async () => {
      const lines: string[] = [];
      vi.spyOn(Logger.prototype, 'warn').mockImplementation((line: unknown) => {
        lines.push(String(line));
      });
      const { feed, service, queue } = setup((store) => ({
        list: (status) => store.list(status),
        claimDue: (...args) => store.claimDue(...args),
        listStuck: (min) => store.listStuck(min),
        deferUntil: () => Promise.reject(new Error('db down')),
      }));
      queue('qaed');
      feed.script('release', unavailable());

      await expect(service.dispatch()).resolves.toMatchObject({ attempted: 1 });

      expect(lines.map((l) => JSON.parse(l).outcome)).toContain('defer_failed');
      expect(lines.join('')).not.toContain('db down');
      vi.restoreAllMocks();
    });
  });

  describe('the admin retry ignores the backoff, never a send in flight', () => {
    it('sends a row that waits out a 30 minute backoff now, where the plain dispatch finds nothing', async () => {
      const { world, feed, service, queue, row } = setup();
      const membership = queue('qaed');
      feed.script(
        'release',
        unavailable(),
        unavailable(),
        unavailable(),
        releasedAll,
      );
      // Five failed attempts: the lease is 16 minutes away.
      await service.dispatch();
      world.metaOf(row(membership)).attempts = 5;
      world.metaOf(row(membership)).leaseUntil = new Date(
        START.getTime() + 16 * MIN,
      );

      expect((await service.dispatch()).attempted).toBe(0);
      const retry = await service.dispatch({ ignoreBackoff: true });

      expect(retry).toMatchObject({ attempted: 1, sent: 1 });
      expect(row(membership).status).toBe('sent');
    });

    it('does not take a row another dispatcher is sending right now, even with a long lease on the books', async () => {
      const { world, service: _unused, queue, clock } = setup();
      const { feed, calls, answerAll } = deferredFeed();
      const newInstance = () =>
        new ReleaseService(
          new InMemoryReleaseStore(world),
          feed,
          new InMemoryAssessmentUnitOfWork(world),
          () => clock.now,
          () => Promise.resolve(),
        );
      // Another API process: the lease guards the row across processes, the send gate only inside one (design 7.8).
      const service = newInstance();
      const otherProcess = newInstance();
      queue('qaed');
      const sweep = service.dispatch();
      await vi.waitFor(() => expect(calls).toHaveLength(1));

      const retry = await otherProcess.dispatch({ ignoreBackoff: true });

      expect(retry.attempted).toBe(0);
      expect(calls).toHaveLength(1);
      answerAll();
      await sweep;
    });

    it('sends a failing row once per call, not once per round', async () => {
      const { world, feed, service, queue, row } = setup();
      const membership = queue('qaed');
      feed.script('release', unavailable());
      // Attempt 2 backs off 2 minutes: beyond the in-flight cut-off, so only skipIds stops a second round.
      world.metaOf(row(membership)).attempts = 1;

      const retry = await service.dispatch({
        ignoreBackoff: true,
        maxRounds: 3,
      });

      expect(retry.attempted).toBe(1);
      expect(feed.callsOf('release')).toHaveLength(3);
    });
  });

  describe('release_stuck', () => {
    let lines: Array<Record<string, unknown>>;
    beforeEach(() => {
      lines = [];
      vi.spyOn(Logger.prototype, 'warn').mockImplementation((line: unknown) => {
        lines.push(JSON.parse(String(line)) as Record<string, unknown>);
      });
    });
    afterEach(() => vi.restoreAllMocks());

    it('warns once per pending row at 10 attempts, with the id and the count only, and leaves the row pending', async () => {
      const { world, service, queue, row } = setup();
      const stuck = queue('qaed');
      const fine = queue('qaed');
      world.metaOf(row(stuck)).attempts = RELEASE_STUCK_ATTEMPTS;
      world.metaOf(row(fine)).attempts = RELEASE_STUCK_ATTEMPTS - 1;

      expect(await service.reportStuck()).toBe(1);

      expect(lines).toEqual([
        {
          event: 'assessment_release',
          outcome: 'release_stuck',
          releaseId: world.metaOf(row(stuck)).id,
          attempts: RELEASE_STUCK_ATTEMPTS,
        },
      ]);
      expect(row(stuck).status).toBe('pending');
    });

    it('does not report a sent or refused row, and never throws when the read fails', async () => {
      const { world, service, queue, row } = setup();
      const sent = queue('qaed');
      world.metaOf(row(sent)).attempts = 12;
      row(sent).status = 'sent';
      expect(await service.reportStuck()).toBe(0);

      const broken = setup((store) => ({
        list: (status) => store.list(status),
        claimDue: (...args) => store.claimDue(...args),
        deferUntil: (ids, until, attempts) =>
          store.deferUntil(ids, until, attempts),
        listStuck: () => Promise.reject(new Error('db down')),
      }));
      expect(await broken.service.reportStuck()).toBe(0);
      expect(lines).toEqual([
        {
          event: 'assessment_release',
          outcome: 'stuck_read_failed',
          kind: 'error',
        },
      ]);
    });
  });
});

describe('send pacing and the stop signal (FR-8, design 7.8; DD-6, judgment C-1, C-2, N-1, N-6)', () => {
  const GAP = 3000;
  const BATCH = 50;
  const MINUTE = 60_000;

  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  /** One service whose feed and pause write to one ordered event list: the pause is injected, so no timer runs. */
  function paced(
    options: {
      batchPauseMs?: number;
      pause?: ReleasePause;
      feed?: ResultsFeed;
    } = {},
  ) {
    const base = setup();
    const events: string[] = [];
    const sent: FeedReleaseQuery[] = [];
    const inner = options.feed ?? base.feed;
    const recording = {
      release: (q: FeedReleaseQuery) => {
        events.push(`send:${q.items.length}`);
        sent.push(q);
        return inner.release(q);
      },
    } as unknown as ResultsFeed;
    const service = new ReleaseService(
      new InMemoryReleaseStore(base.world),
      recording,
      new InMemoryAssessmentUnitOfWork(base.world),
      () => base.clock.now,
      options.pause ??
        ((ms) => {
          events.push(`pause:${ms}`);
          return Promise.resolve();
        }),
      { sweepIntervalMs: 60_000, batchPauseMs: options.batchPauseMs ?? GAP },
    );
    return { ...base, service, events, sent };
  }

  /** Every send but the first follows a pause of exactly one gap. */
  const everySendFollowsAGap = (events: string[]) => {
    events.forEach((event, i) => {
      if (event.startsWith('send') && i > 0) {
        expect(events[i - 1]).toBe(`pause:${GAP}`);
      }
    });
  };

  describe('the February batch (NFR-1: 2,000 releases)', () => {
    it('sends 2,000 queued releases in 40 calls of 50, a gap before each send but the first, every row once', async () => {
      const { world, feed, service, queue, events, sent } = paced();
      for (let i = 0; i < 2000; i++) queue('qaed');
      feed.script('release', releasedAll);

      const result = await service.dispatch();

      expect(sent).toHaveLength(40);
      expect(sent.every((q) => q.items.length === BATCH)).toBe(true);
      const ids = sent.flatMap((q) => q.items.map((item) => item.resultId));
      expect(new Set(ids).size).toBe(2000);
      expect(result).toEqual({
        attempted: 2000,
        sent: 2000,
        refused: 0,
        stillPending: 0,
      });
      expect(world.releases.every((r) => r.status === 'sent')).toBe(true);
      everySendFollowsAGap(events);
      expect(events.filter((e) => e === `pause:${GAP}`)).toHaveLength(40);
    });

    it('retries a refused call with back-off and still delivers each of the 2,000 rows once', async () => {
      const { world, feed, service, queue, events, sent } = paced();
      for (let i = 0; i < 2000; i++) queue('qaed');
      let attempt = 0;
      feed.script('release', (q) => {
        attempt++;
        if (attempt === 7) throw unavailable();
        return releasedAll(q);
      });

      const result = await service.dispatch();

      // 40 batches, one of them sent twice: the refused attempt and its retry carry the same 50 rows.
      expect(sent).toHaveLength(41);
      expect(sent[7]!.items).toEqual(sent[6]!.items);
      expect(events.indexOf('pause:1000')).toBeGreaterThan(0);
      expect(events[events.indexOf('pause:1000') - 1]).toBe('send:50');
      expect(events[events.indexOf('pause:1000') + 1]).toBe('send:50');
      expect(result).toMatchObject({ attempted: 2000, sent: 2000, refused: 0 });
      const deliveredIds = world.audits
        .filter((a) => a.action === 'release_sent')
        .map((a) => a.assessmentId);
      expect(deliveredIds).toHaveLength(2000);
      expect(new Set(deliveredIds).size).toBe(2000);
    });
  });

  describe('every path is paced (judgment C-1)', () => {
    it('paces the sweeper path: its back-to-back dispatch({ maxRounds: 1 }) calls are separated by the gap, and none follows the short batch', async () => {
      const { feed, service, queue, events } = paced();
      const sweeper = new ReleaseSweeper(service, idleRelocks, {
        sweepIntervalMs: 60_000,
        batchPauseMs: GAP,
      });
      const dispatch = vi.spyOn(service, 'dispatch');
      for (let i = 0; i < 120; i++) queue('qaed');
      feed.script('release', releasedAll);

      await sweeper.sweepOnce();

      // The whole list: the short batch (20) ends the sweep, so no claim and no gap come after it.
      expect(events).toEqual([
        'send:50',
        `pause:${GAP}`,
        'send:50',
        `pause:${GAP}`,
        'send:20',
      ]);
      expect(dispatch).toHaveBeenCalledTimes(3);
    });

    it('ends the drain on a claim of fewer than 50 rows: no claim and no pause follow the last batch', async () => {
      const { feed, service, queue, events } = paced();
      for (let i = 0; i < 70; i++) queue('qaed');
      feed.script('release', releasedAll);

      const result = await service.dispatch();

      expect(result.attempted).toBe(70);
      expect(events).toEqual(['send:50', `pause:${GAP}`, 'send:20']);
    });

    it('pays only what is left of the gap, counted from the end of the previous send', async () => {
      const { feed, service, queue, clock, events } = paced();
      queue('qaed');
      queue('qaed', { phaseYear: 2025 });
      feed.script('release', releasedAll);

      await service.dispatch({ maxRounds: 1 });
      clock.now = new Date(START.getTime() + 2000);
      await service.dispatch({ maxRounds: 1 });

      expect(events).toEqual(['send:1', `pause:${GAP - 2000}`, 'send:1']);
    });

    it('an idle call pays no gap: the first send ever and a send long after the previous one start at once', async () => {
      const { feed, service, queue, clock, events } = paced();
      queue('qaed');
      feed.script('release', releasedAll);
      await service.dispatch();
      clock.now = new Date(START.getTime() + 10 * MINUTE);
      queue('qaed', { phaseYear: 2025 });

      await service.dispatch();

      expect(events).toEqual(['send:1', 'send:1']);
    });

    it('a failed send counts as a send: the next call waits its gap from the failure', async () => {
      const { feed, service, queue, events } = paced();
      queue('qaed');
      feed.script(
        'release',
        unavailable(),
        unavailable(),
        unavailable(),
        releasedAll,
      );
      await service.dispatch();
      events.length = 0;
      queue('qaed', { phaseYear: 2025 });

      await service.dispatch({ ignoreBackoff: true, maxRounds: 1 });

      expect(events[0]).toBe(`pause:${GAP}`);
    });

    it('RELEASE_BATCH_PAUSE_MS=0 means no pause between sends', async () => {
      const { feed, service, queue, events } = paced({ batchPauseMs: 0 });
      for (let i = 0; i < 100; i++) queue('qaed');
      feed.script('release', releasedAll);

      await service.dispatch();

      expect(events).toEqual(['send:50', 'send:50']);
    });
  });

  describe('the production gap wait (the default pause on fake timers, FR-8)', () => {
    /** A service with no injected pause, so the gap runs on the production timer; the clock stays the test's. */
    function onProductionPause() {
      const base = setup();
      const sent: number[] = [];
      const recording = {
        release: (q: FeedReleaseQuery) => {
          sent.push(q.items.length);
          return base.feed.release(q);
        },
      } as unknown as ResultsFeed;
      const service = new ReleaseService(
        new InMemoryReleaseStore(base.world),
        recording,
        new InMemoryAssessmentUnitOfWork(base.world),
        () => base.clock.now,
        undefined,
        { sweepIntervalMs: 60_000, batchPauseMs: GAP },
      );
      base.queue('qaed');
      base.queue('qaed', { phaseYear: 2025 });
      base.feed.script('release', releasedAll);
      return { ...base, service, sent };
    }

    beforeEach(() => {
      vi.useFakeTimers();
      // The lowest draw of the back-off's spread: it would cut a 3000 ms wait to 2400 ms.
      vi.spyOn(Math, 'random').mockReturnValue(0);
    });

    it('does not send before RELEASE_BATCH_PAUSE_MS has passed, whatever the jitter would draw', async () => {
      const { service, sent } = onProductionPause();
      await service.dispatch({ maxRounds: 1 });
      expect(sent).toEqual([1]);

      const next = service.dispatch({ maxRounds: 1 });
      await vi.advanceTimersByTimeAsync(GAP - 1);
      expect(sent).toEqual([1]);
      await vi.advanceTimersByTimeAsync(1);

      expect(await next).toMatchObject({ attempted: 1, sent: 1 });
      expect(sent).toEqual([1, 1]);
    });

    it('stop() ends the wait at once and leaves no timer behind', async () => {
      const { service, sent } = onProductionPause();
      await service.dispatch({ maxRounds: 1 });
      const waiting = service.dispatch({ maxRounds: 1 });
      await vi.advanceTimersByTimeAsync(0);
      expect(vi.getTimerCount()).toBe(1);

      service.stop();

      expect((await waiting).attempted).toBe(0);
      expect(vi.getTimerCount()).toBe(0);
      expect(sent).toEqual([1]);
    });

    it('asks for the gap exactly and leaves the back-off of a refused call spread', async () => {
      const asked: Array<{ ms: number; jitter: boolean | undefined }> = [];
      const { feed, service, queue } = paced({
        pause: (ms, options) => {
          asked.push({ ms, jitter: options?.jitter });
          return Promise.resolve();
        },
      });
      queue('qaed');
      queue('qaed', { phaseYear: 2025 });
      feed.script('release', unavailable(), releasedAll);

      await service.dispatch();
      await service.dispatch({ maxRounds: 1 });

      expect(asked).toEqual([
        { ms: 1000, jitter: undefined },
        { ms: GAP, jitter: false },
      ]);
    });

    describe('defaultReleasePause', () => {
      it('waits exactly ms with jitter off, and spreads the wait by default', async () => {
        const done: string[] = [];
        void defaultReleasePause(1000, { jitter: false }).then(() =>
          done.push('exact'),
        );
        void defaultReleasePause(1000).then(() => done.push('spread'));

        // The spread's lowest draw ends the default wait at 800 ms; the exact wait runs the full 1000.
        await vi.advanceTimersByTimeAsync(799);
        expect(done).toEqual([]);
        await vi.advanceTimersByTimeAsync(1);
        expect(done).toEqual(['spread']);
        await vi.advanceTimersByTimeAsync(199);
        expect(done).toEqual(['spread']);
        await vi.advanceTimersByTimeAsync(1);
        expect(done).toEqual(['spread', 'exact']);
      });

      it('an abort ends the wait, clears its timer and leaves no listener on the signal', async () => {
        const controller = new AbortController();
        let done = false;
        void defaultReleasePause(1000, { signal: controller.signal }).then(
          () => {
            done = true;
          },
        );
        expect(getEventListeners(controller.signal, 'abort')).toHaveLength(1);

        controller.abort();
        await vi.advanceTimersByTimeAsync(0);

        expect(done).toBe(true);
        expect(vi.getTimerCount()).toBe(0);
        expect(getEventListeners(controller.signal, 'abort')).toHaveLength(0);
      });

      it('a wait that ends on its timer removes its abort listener, and an aborted signal arms no timer', async () => {
        const controller = new AbortController();
        const waited = defaultReleasePause(1000, {
          jitter: false,
          signal: controller.signal,
        });
        await vi.advanceTimersByTimeAsync(1000);
        await waited;
        expect(getEventListeners(controller.signal, 'abort')).toHaveLength(0);

        controller.abort();
        await defaultReleasePause(1000, { signal: controller.signal });
        expect(vi.getTimerCount()).toBe(0);
      });
    });
  });

  describe('concurrent calls interleave by round and keep their own options (judgment C-2, N-1)', () => {
    it('two concurrent dispatch calls share the gate round by round: each keeps its own maxRounds', async () => {
      const { feed, service, queue, events } = paced();
      for (let i = 0; i < 150; i++) queue('qaed');
      feed.script('release', releasedAll);

      const [bounded, unbounded] = await Promise.all([
        service.dispatch({ maxRounds: 1 }),
        service.dispatch(),
      ]);

      // The bounded call took one batch and no more; the other took the rest, never the bounded call's result.
      expect(bounded).toMatchObject({ attempted: 50, sent: 50 });
      expect(unbounded).toMatchObject({ attempted: 100, sent: 100 });
      expect(events.filter((e) => e.startsWith('send'))).toEqual([
        'send:50',
        'send:50',
        'send:50',
      ]);
      everySendFollowsAGap(events);
    });

    it('a call with ignoreBackoff sends the row in backoff while a plain call runs beside it: no call joins another', async () => {
      const { world, feed, service, queue, row } = paced();
      const waiting = queue('qaed');
      feed.script(
        'release',
        unavailable(),
        unavailable(),
        unavailable(),
        releasedAll,
      );
      await service.dispatch();
      world.metaOf(row(waiting)).attempts = 5;
      world.metaOf(row(waiting)).leaseUntil = new Date(
        START.getTime() + 16 * MINUTE,
      );

      const [plain, retry] = await Promise.all([
        service.dispatch(),
        service.dispatch({ ignoreBackoff: true }),
      ]);

      expect(plain.attempted).toBe(0);
      expect(retry).toMatchObject({ attempted: 1, sent: 1 });
      expect(row(waiting).status).toBe('sent');
    });
  });

  describe('stop() (design 7.8)', () => {
    const claims = (world: { writeLog: string[] }) =>
      world.writeLog.filter((w) => w === 'claimDue').length;

    it('resolves a round queued behind a send in flight with no claim and no send; the send in flight finishes', async () => {
      const deferred = deferredFeed();
      const { world, service, queue, sent } = paced({ feed: deferred.feed });
      for (let i = 0; i < 60; i++) queue('qaed');
      const inFlight = service.dispatch({ maxRounds: 1 });
      await vi.waitFor(() => expect(deferred.calls).toHaveLength(1));
      const queued = service.dispatch({ maxRounds: 1 });
      const claimsBefore = claims(world);

      service.stop();

      // The queued round ends at once, while the send is still waiting on Reporting.
      expect(await queued).toEqual({
        attempted: 0,
        sent: 0,
        refused: 0,
        stillPending: 0,
      });
      expect(claims(world)).toBe(claimsBefore);
      deferred.answerAll();
      expect(await inFlight).toMatchObject({ attempted: 50, sent: 50 });
      expect(sent).toHaveLength(1);
    });

    it('resolves a round waiting out the gap with no claim and no send', async () => {
      const waits: number[] = [];
      let release: () => void = () => undefined;
      const { feed, service, queue, events } = paced({
        pause: (ms, options) => {
          waits.push(ms);
          return new Promise<void>((resolve) => {
            release = resolve;
            // Like the production pause: it settles when the stop signal aborts.
            options?.signal?.addEventListener('abort', () => resolve());
          });
        },
      });
      queue('qaed');
      queue('qaed', { phaseYear: 2025 });
      feed.script('release', releasedAll);
      await service.dispatch({ maxRounds: 1 });
      const waiting = service.dispatch({ maxRounds: 1 });
      await vi.waitFor(() => expect(waits).toEqual([GAP]));

      service.stop();

      expect((await waiting).attempted).toBe(0);
      expect(events).toEqual(['send:1']);
      release();
    });

    it('after stop() a new dispatch claims nothing and sends nothing; a second stop() changes nothing', async () => {
      const { feed, service, queue, events, world } = paced();
      queue('qaed');
      feed.script('release', releasedAll);
      service.stop();
      service.stop();

      const result = await service.dispatch();

      expect(result.attempted).toBe(0);
      expect(events).toEqual([]);
      expect(claims(world)).toBe(0);
    });

    it('the shutdown waits for at most one send: ReleaseSweeper.beforeApplicationShutdown stops the round queued behind it', async () => {
      const deferred = deferredFeed();
      const { service, queue, sent } = paced({ feed: deferred.feed });
      const sweeper = new ReleaseSweeper(service, idleRelocks, {
        sweepIntervalMs: 60_000,
        batchPauseMs: GAP,
      });
      for (let i = 0; i < 120; i++) queue('qaed');
      // The sweep's first round is in flight; the Admin retry is queued behind it.
      const sweep = sweeper.sweepOnce();
      await vi.waitFor(() => expect(deferred.calls).toHaveLength(1));
      const queued = service.dispatch({ ignoreBackoff: true, maxRounds: 3 });

      const shutdown = sweeper.beforeApplicationShutdown();
      deferred.answerAll();
      const outcome = await Promise.race([
        Promise.all([shutdown, sweep, queued]).then(() => 'done' as const),
        sleep(500).then(() => 'hung' as const),
      ]);

      // One send went out; the queued round and the sweep's second round never claimed.
      expect(outcome).toBe('done');
      expect(sent).toHaveLength(1);
    });
  });
});
