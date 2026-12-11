// @akili-spec changes/reopen-step-one
// Opt-in: runs only when `ASSESSMENT_IT_DATABASE_URL` names a SCRATCH MySQL
// schema (migrations through 0022 applied, no active cycle). Never in the
// default run, never against `qadb`, TEST or PROD. Every row it writes is
// deleted in `afterAll` (and any leftover of a crashed run at the start). The
// guards are those of `step-close.mysql.spec.ts` (`refuseScratchDatabase`), all
// before the first write.
//
//   ASSESSMENT_IT_DATABASE_URL=mysql://user:pass@localhost:3306/qa_it pnpm exec vitest run src/assessment/step-reopen.mysql.spec.ts
//
// This is the gate (G-2) of what the fakes cannot prove for the step-1 reopen
// (design 5, 7 *Guarded un-end*; DD-12; P-5): the CHECK of migration 0019 accepts
// the revert and REFUSES a revert that leaves a finished column behind, the
// guarded un-end is a derived-table UPDATE that MySQL accepts (error 1093
// otherwise), and a result that is active in another timeline is left ended
// with no error. The row-level numbers of the service are `step-reopen.service.spec.ts`.
import { and, eq, inArray } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/mysql2';
import { createPool, type Pool } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { RomeMinute } from '../admin-config/rome-date.js';
import type { DrizzleDB } from '../database/drizzle/drizzle.module.js';
import * as schema from '../database/drizzle/schema/index.js';
import {
  assessmentAuditEvents,
  assessmentComments,
  assessmentRelocks,
  assessmentReleases,
  cycles,
  resultAssessments,
  timelineAuditEvents,
  timelineLoads,
  timelineReopens,
  timelineResults,
  timelineStepJobs,
  timelineSteps,
  timelines,
  users,
} from '../database/drizzle/schema/index.js';
import { refuseScratchDatabase } from './step-close.it-guard.js';
import { StepReopenService } from './step-reopen.service.js';
import {
  DrizzleStepReopenStore,
  DrizzleStepReopenUnitOfWork,
  DrizzleStepReopenWriteStore,
} from './step-reopen.store.js';

const url = process.env.ASSESSMENT_IT_DATABASE_URL;

/** A year no real cycle and no other IT spec uses; the migration's CHECK allows 2020 to 2100. */
const IT_YEAR = 2098;
const IT_EMAIL = 'step-reopen-it@example.invalid';
const CODE_BASE = 97_000_000;
/** 10:00 Rome on 21 March 2098 (CET, UTC+1); step 1 closed at 23:59 the day before. */
const NOW = new Date('2098-03-21T09:00:00Z');
const minute = (value: string) => value as RomeMinute;

describe.skipIf(!url)('the step-1 reopen against a real MySQL schema', () => {
  let pool: Pool;
  let db: DrizzleDB;
  let userId = 0;
  let cycleId = 0;
  let timelineId = 0;
  let otherTimelineId = 0;
  let loadId = 0;
  let guarded = false;
  /** Membership ids of this spec. */
  const ids = {
    sent: [] as number[],
    pending: 0,
    elsewhere: 0,
    elsewhereOther: 0,
  };
  const assessmentIds = new Map<number, number>();

  /** Removes everything this spec wrote, children first. Safe to run twice. */
  async function cleanup() {
    const [cycle] = await db
      .select({ id: cycles.id })
      .from(cycles)
      .where(eq(cycles.year, IT_YEAR));
    if (cycle !== undefined) {
      const members = db
        .select({ id: timelineResults.id })
        .from(timelineResults)
        .where(eq(timelineResults.cycleId, cycle.id));
      const timelineIds = db
        .select({ id: timelines.id })
        .from(timelines)
        .where(eq(timelines.cycleId, cycle.id));
      const assessmentRows = (
        await db
          .select({ id: resultAssessments.id })
          .from(resultAssessments)
          .where(inArray(resultAssessments.timelineResultId, members))
      ).map((row) => row.id);
      if (assessmentRows.length > 0) {
        await db
          .delete(assessmentAuditEvents)
          .where(inArray(assessmentAuditEvents.assessmentId, assessmentRows));
        await db
          .delete(assessmentReleases)
          .where(inArray(assessmentReleases.assessmentId, assessmentRows));
        await db
          .delete(assessmentComments)
          .where(inArray(assessmentComments.assessmentId, assessmentRows));
        await db
          .delete(resultAssessments)
          .where(inArray(resultAssessments.id, assessmentRows));
      }
      const reopens = db
        .select({ id: timelineReopens.id })
        .from(timelineReopens)
        .where(inArray(timelineReopens.timelineId, timelineIds));
      await db
        .delete(assessmentRelocks)
        .where(inArray(assessmentRelocks.reopenId, reopens));
      await db
        .delete(timelineReopens)
        .where(inArray(timelineReopens.timelineId, timelineIds));
      await db
        .delete(timelineAuditEvents)
        .where(inArray(timelineAuditEvents.timelineId, timelineIds));
      await db
        .delete(timelineStepJobs)
        .where(inArray(timelineStepJobs.timelineId, timelineIds));
      await db
        .delete(timelineResults)
        .where(eq(timelineResults.cycleId, cycle.id));
      await db.delete(timelineLoads).where(eq(timelineLoads.cycleId, cycle.id));
      await db
        .delete(timelineSteps)
        .where(inArray(timelineSteps.timelineId, timelineIds));
      await db.delete(timelines).where(eq(timelines.cycleId, cycle.id));
      await db.delete(cycles).where(eq(cycles.id, cycle.id));
    }
    await db.delete(users).where(eq(users.email, IT_EMAIL));
  }

  async function member(index: number, timeline: number, code: number) {
    const [row] = await db.insert(timelineResults).values({
      cycleId,
      timelineId: timeline,
      loadId,
      resultCode: code,
      resultId: code,
      phaseYear: IT_YEAR,
      programClarisaId: 1,
      resultTypeKey: 'policy_change',
      status: 'pending',
      snapshotSk: `SNAP#step-reopen-it-${index}`,
      snapshotHash: 'a'.repeat(64),
      catalogVersion: 'it',
    });
    return row.insertId;
  }

  /** A system-ended `returned` assessment with a visible comment and a release in the given state. */
  async function endReturned(
    membershipId: number,
    release: 'pending' | 'sent',
    endMembership: boolean,
  ) {
    const [assessment] = await db.insert(resultAssessments).values({
      timelineResultId: membershipId,
      stepPosition: 1,
      roleCode: 'ASSESSOR',
      fieldConfigVersion: 1,
      createdBy: userId,
      status: 'returned',
      finishedAt: NOW,
      endedBySystem: true,
    });
    assessmentIds.set(membershipId, assessment.insertId);
    await db.insert(assessmentComments).values({
      assessmentId: assessment.insertId,
      fieldKey: 'f.a',
      authorId: userId,
      stepPosition: 1,
      round: 1,
      body: 'a comment',
      valueCopy: { value: 'x' },
      visibleToProgramAt: NOW,
    });
    await db.insert(assessmentReleases).values({
      assessmentId: assessment.insertId,
      timelineResultId: membershipId,
      resultId: membershipId,
      phaseYear: IT_YEAR,
      outcome: 'not_qaed',
      status: release,
      sentAt: release === 'sent' ? NOW : null,
    });
    if (endMembership) {
      await db
        .update(timelineResults)
        .set({ endedAt: NOW, endReason: 'returned' })
        .where(eq(timelineResults.id, membershipId));
    }
  }

  const service = () =>
    new StepReopenService(
      new DrizzleStepReopenStore(db, () => NOW),
      new DrizzleStepReopenUnitOfWork(
        db,
        () => NOW,
        () => NOW,
      ),
      () => NOW,
    );

  beforeAll(async () => {
    const refusal = refuseScratchDatabase(url!);
    if (refusal !== null) throw new Error(refusal);
    pool = createPool({ uri: url!, connectionLimit: 8 });
    db = drizzle({ client: pool, schema, mode: 'default' });
    guarded = true;
    await cleanup();

    const [user] = await db
      .insert(users)
      .values({ email: IT_EMAIL, nickname: 'step-reopen-it' });
    userId = user.insertId;
    const [cycle] = await db.insert(cycles).values({
      year: IT_YEAR,
      status: 'active',
      createdBy: userId,
      activatedAt: NOW,
      activatedBy: userId,
    });
    cycleId = cycle.insertId;
    const makeTimeline = async (
      name: string,
      kind: 'official' | 'additional',
    ) => {
      const [timeline] = await db.insert(timelines).values({
        cycleId,
        name,
        kind,
        allPrograms: true,
        allResultTypes: true,
        createdBy: userId,
      });
      const [stepOne] = await db.insert(timelineSteps).values({
        timelineId: timeline.insertId,
        position: 1,
        name: 'Assessors',
        audience: 'assessors',
        opensAt: minute('2098-03-01T00:00'),
        closesAt: minute('2098-03-20T23:59'),
        round: 1,
        requiresLoad: true,
      });
      await db.insert(timelineSteps).values([
        {
          timelineId: timeline.insertId,
          position: 2,
          name: 'Programs',
          audience: 'programs',
          opensAt: minute('2098-03-25T00:00'),
          closesAt: minute('2098-04-05T23:59'),
          round: 1,
          requiresLoad: false,
        },
        {
          timelineId: timeline.insertId,
          position: 3,
          name: 'Lead assessors',
          audience: 'lead_assessors',
          opensAt: minute('2098-04-06T00:00'),
          closesAt: minute('2098-04-30T23:59'),
          round: 2,
          requiresLoad: true,
        },
      ]);
      return { id: timeline.insertId, stepOneId: stepOne.insertId };
    };
    const one = await makeTimeline('step-reopen-it', 'official');
    const other = await makeTimeline('step-reopen-it-other', 'additional');
    timelineId = one.id;
    otherTimelineId = other.id;
    const [load] = await db.insert(timelineLoads).values({
      cycleId,
      timelineId,
      timelineStepId: one.stepOneId,
      phaseYear: IT_YEAR,
      scope: {
        allPrograms: true,
        programIds: [],
        allResultTypes: true,
        resultTypeKeys: [],
      },
      status: 'completed',
      startedBy: userId,
      startedAt: NOW,
      heartbeatAt: NOW,
      finishedAt: NOW,
    });
    loadId = load.insertId;
    await db.insert(timelineStepJobs).values([
      { timelineId, stepPosition: 1, job: 'close', doneAt: NOW, counts: {} },
      { timelineId, stepPosition: 1, job: 'reminder', doneAt: NOW, counts: {} },
    ]);

    // Three results released `not_qaed` (membership ended `returned`), one with a release not sent, one active elsewhere.
    for (let i = 0; i < 3; i++) {
      const id = await member(i, timelineId, CODE_BASE + i);
      ids.sent.push(id);
      await endReturned(id, 'sent', true);
    }
    ids.pending = await member(10, timelineId, CODE_BASE + 10);
    await endReturned(ids.pending, 'pending', false);
    ids.elsewhere = await member(20, timelineId, CODE_BASE + 20);
    await endReturned(ids.elsewhere, 'sent', true);
    // The same result, active in the other timeline of the cycle.
    ids.elsewhereOther = await member(21, otherTimelineId, CODE_BASE + 20);
  });

  afterAll(async () => {
    if (pool === undefined) return;
    try {
      if (guarded) await cleanup();
    } finally {
      await pool.end();
    }
  });

  const dbError = (error: unknown): string => {
    const cause = (error as { cause?: { message?: string } }).cause;
    return `${(error as Error).message} ${cause?.message ?? ''}`;
  };

  it('the CHECK accepts the revert: every column the CHECK reads is reset together', async () => {
    const target = assessmentIds.get(ids.pending)!;
    await db.transaction(async (tx) => {
      await new DrizzleStepReopenWriteStore(tx, () => NOW).resetAssessments([
        target,
      ]);
    });
    const [row] = await db
      .select()
      .from(resultAssessments)
      .where(eq(resultAssessments.id, target));
    expect(row).toMatchObject({
      status: 'pending',
      finishedAt: null,
      finishedBy: null,
      finishedAsAdmin: false,
    });
    expect(Boolean(row!.endedBySystem)).toBe(false);
    // Put it back for the later tests.
    await db
      .update(resultAssessments)
      .set({ status: 'returned', finishedAt: NOW, endedBySystem: true })
      .where(eq(resultAssessments.id, target));
  });

  it('FALSIFIER: a revert that leaves ended_by_system, or finished_at, behind is REFUSED by chk_result_assessments_finished', async () => {
    const target = assessmentIds.get(ids.pending)!;
    // `ended_by_system = 1` left on a pending row.
    await expect(
      db
        .update(resultAssessments)
        .set({ status: 'pending', finishedAt: null, finishedBy: null })
        .where(eq(resultAssessments.id, target)),
    ).rejects.toSatisfy((error) =>
      dbError(error).includes('chk_result_assessments_finished'),
    );
    // `finished_at` left on a pending row.
    await expect(
      db
        .update(resultAssessments)
        .set({ status: 'pending', finishedBy: null, endedBySystem: false })
        .where(eq(resultAssessments.id, target)),
    ).rejects.toSatisfy((error) =>
      dbError(error).includes('chk_result_assessments_finished'),
    );
  });

  it('the CHECK does not read finished_as_admin: the reopen resets it for the row to read as never ended, not for MySQL', async () => {
    const target = assessmentIds.get(ids.pending)!;
    await db
      .update(resultAssessments)
      .set({ finishedAsAdmin: true })
      .where(eq(resultAssessments.id, target));
    await db
      .update(resultAssessments)
      .set({
        status: 'pending',
        finishedAt: null,
        finishedBy: null,
        endedBySystem: false,
      })
      .where(eq(resultAssessments.id, target));
    await db
      .update(resultAssessments)
      .set({
        status: 'returned',
        finishedAt: NOW,
        endedBySystem: true,
        finishedAsAdmin: false,
      })
      .where(eq(resultAssessments.id, target));
  });

  it('the guarded un-end is a derived-table UPDATE MySQL accepts: a released result goes back, and one active elsewhere stays ended with no error', async () => {
    const outcomes = await db.transaction(async (tx) => {
      const store = new DrizzleStepReopenWriteStore(tx, () => NOW);
      return [
        await store.unendMembership({
          membershipId: ids.sent[0]!,
          cycleId,
          resultCode: CODE_BASE,
        }),
        await store.unendMembership({
          membershipId: ids.elsewhere,
          cycleId,
          resultCode: CODE_BASE + 20,
        }),
      ];
    });

    expect(outcomes).toEqual(['moved', 'active_elsewhere']);
    const rows = await db
      .select({
        id: timelineResults.id,
        endedAt: timelineResults.endedAt,
        endReason: timelineResults.endReason,
      })
      .from(timelineResults)
      .where(inArray(timelineResults.id, [ids.sent[0]!, ids.elsewhere]));
    expect(rows.find((r) => r.id === ids.sent[0])).toMatchObject({
      endedAt: null,
      endReason: null,
    });
    expect(rows.find((r) => r.id === ids.elsewhere)!.endReason).toBe(
      'returned',
    );
    // Back as it was, for the end-to-end test below.
    await db
      .update(timelineResults)
      .set({ endedAt: NOW, endReason: 'returned' })
      .where(eq(timelineResults.id, ids.sent[0]!));
  });

  it('a membership that is not ended `returned` is not un-ended', async () => {
    const result = await db.transaction((tx) =>
      new DrizzleStepReopenWriteStore(tx, () => NOW).unendMembership({
        membershipId: ids.pending,
        cycleId,
        resultCode: CODE_BASE + 10,
      }),
    );
    expect(result).toBe('active_elsewhere');
  });

  it('the whole reopen over the real statements: 4 back, 1 cancelled, 3 re-locks, the close marker gone, the reminder kept, one result active elsewhere', async () => {
    const outcome = await service().reopen(
      { actorId: userId, requestId: 'it-reopen' },
      timelineId,
      { version: 1, closesAt: '2098-03-23T23:59' },
    );

    expect(outcome.counts).toEqual({
      back: 4,
      notFinished: 0,
      cancelled: 1,
      relockQueued: 3,
      keptQaed: 0,
      activeElsewhere: 1,
    });
    const relocks = await db
      .select({ id: assessmentRelocks.timelineResultId })
      .from(assessmentRelocks)
      .where(eq(assessmentRelocks.reopenId, outcome.reopenId));
    expect(relocks.map((r) => r.id).sort((x, y) => x - y)).toEqual(
      [...ids.sent].sort((x, y) => x - y),
    );
    const releases = await db
      .select({
        assessmentId: assessmentReleases.assessmentId,
        status: assessmentReleases.status,
        supersededAt: assessmentReleases.supersededAt,
        liveKey: assessmentReleases.liveKey,
      })
      .from(assessmentReleases)
      .where(
        inArray(assessmentReleases.assessmentId, [...assessmentIds.values()]),
      );
    const of = (membershipId: number) =>
      releases.find((r) => r.assessmentId === assessmentIds.get(membershipId))!;
    expect(of(ids.pending).status).toBe('cancelled');
    expect(of(ids.pending).liveKey).toBeNull();
    expect(of(ids.sent[1]!).status).toBe('sent');
    expect(of(ids.sent[1]!).supersededAt).not.toBeNull();
    expect(of(ids.sent[1]!).liveKey).toBeNull();
    // The one active elsewhere keeps its live, sent release.
    expect(of(ids.elsewhere).supersededAt).toBeNull();
    expect(of(ids.elsewhere).liveKey).not.toBeNull();
    const jobs = await db
      .select({ job: timelineStepJobs.job })
      .from(timelineStepJobs)
      .where(eq(timelineStepJobs.timelineId, timelineId));
    expect(jobs).toEqual([{ job: 'reminder' }]);
    const comments = await db
      .select({
        assessmentId: assessmentComments.assessmentId,
        visible: assessmentComments.visibleToProgramAt,
      })
      .from(assessmentComments)
      .where(
        inArray(assessmentComments.assessmentId, [...assessmentIds.values()]),
      );
    const visible = comments.filter((c) => c.visible !== null);
    expect(visible.map((c) => c.assessmentId)).toEqual([
      assessmentIds.get(ids.elsewhere),
    ]);
    const [step] = await db
      .select({ closesAt: timelineSteps.closesAt })
      .from(timelineSteps)
      .where(
        and(
          eq(timelineSteps.timelineId, timelineId),
          eq(timelineSteps.position, 1),
        ),
      );
    expect(step!.closesAt).toBe('2098-03-23T23:59');
  }, 60_000);
});
