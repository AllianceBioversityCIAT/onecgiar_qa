// @akili-spec changes/round-one-shared-assessment
// Opt-in: runs only when `ASSESSMENT_IT_DATABASE_URL` names a SCRATCH MySQL
// schema (migrations through 0019 applied, no active cycle). Never in the
// default run, never against `qadb`, TEST or PROD. Every row it writes is
// deleted in `afterAll` (and any leftover of a crashed run at the start).
// Guards (all before the first write, `cleanup()` included): the schema name
// ends in `_it`, the host is this machine (`refuseScratchDatabase`, pinned by
// `step-close.it-guard.spec.ts`), and the schema has no active cycle.
//
//   ASSESSMENT_IT_DATABASE_URL=mysql://user:pass@localhost:3306/qa_it pnpm exec vitest run src/assessment/step-close.mysql.spec.ts
//
// This is the gate of NFR-2 for the step-1 close (requirements section 7:
// "Double end or double release on retry or concurrency"): two instances run the
// close at the same time over the real statements, the real locks and the real
// CHECK of migration 0019, and every result must end once with ONE release row.
// The fakes cannot prove that (`FOR UPDATE`, the conditional UPDATE and the
// UNIQUE key are MySQL's), so a green unit run is not evidence for it.
import { and, count, eq, inArray, isNull, ne } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/mysql2';
import { createPool, type Pool } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ConfigItem } from '../admin-config/field-config/field-config-diff.js';
import type { FieldConfigEffective } from '../admin-config/field-config/field-config.module.js';
import type { RomeMinute } from '../admin-config/rome-date.js';
import { DrizzleTimelineLoads } from '../admin-config/timelines/timeline-loads.js';
import type { DrizzleDB } from '../database/drizzle/drizzle.module.js';
import * as schema from '../database/drizzle/schema/index.js';
import {
  assessmentAuditEvents,
  assessmentComments,
  assessmentFieldValidations,
  assessmentReleases,
  assessmentReviewers,
  cycles,
  fieldConfigVersions,
  resultAssessments,
  timelineLoads,
  timelineResults,
  timelineStepJobs,
  timelineSteps,
  timelines,
  users,
} from '../database/drizzle/schema/index.js';
import { refuseScratchDatabase } from './step-close.it-guard.js';
import type { ReleaseDispatcher } from './release.service.js';
import type { EmailClient } from '../notifications/email.client.js';
import { StepCloseService } from './step-close.service.js';
import {
  DrizzleStepCloseStore,
  DrizzleStepCloseUnitOfWork,
} from './step-close.store.js';

const url = process.env.ASSESSMENT_IT_DATABASE_URL;

/** A year no real cycle uses; the migration's CHECK allows 2020 to 2100. */
const IT_YEAR = 2099;
const IT_EMAIL = 'step-close-it@example.invalid';
/** Result codes of this spec's memberships. */
const CODE_BASE = 98_000_000;
/** 00:00 Rome on 11 March 2099 (CET, UTC+1): step 1 closed at 23:59 the day before. */
const NOW = new Date('2099-03-10T23:00:30Z');

const FIELDS = ['f.a', 'f.b', 'f.c'];
const ITEMS: ConfigItem[] = FIELDS.map((fieldKey) => ({
  resultTypeKey: 'policy_change',
  fieldKey,
  visibility: 'assessed',
  isCore: false,
  isAiInput: false,
}));
/** What the close reads from the field configuration; the version tables are not under test. */
const fieldConfig = {
  versionItems: () => Promise.resolve(ITEMS),
  currentFor: (_cycleId: number, timelineId: number) =>
    Promise.resolve({
      timelineId,
      resultTypeKey: 'policy_change',
      version: 1,
      provisional: false,
      items: ITEMS,
    }),
} as unknown as FieldConfigEffective;

const minute = (value: string) => value as RomeMinute;

describe.skipIf(!url)('the step-1 close against a real MySQL schema', () => {
  let pool: Pool;
  let db: DrizzleDB;
  let timelineId = 0;
  /** True once every guard passed: only then may `afterAll` delete anything. */
  let guarded = false;
  /** Membership ids by what the close must do with them. */
  const groups = {
    qualityAssessed: [] as number[],
    returned: [] as number[],
    notFinishedOpened: [] as number[],
    notFinishedNeverOpened: [] as number[],
    autoValidated: [] as number[],
    endedBefore: [] as number[],
  };
  let endedBeforeAssessmentId = 0;

  const dispatcher: ReleaseDispatcher = {
    dispatch: () =>
      Promise.resolve({ attempted: 0, sent: 0, refused: 0, stillPending: 0 }),
  };
  /** One API instance: its own service over the shared pool. */
  const instance = () =>
    new StepCloseService(
      new DrizzleStepCloseStore(db),
      new DrizzleStepCloseUnitOfWork(db),
      fieldConfig,
      new DrizzleTimelineLoads(db, () => NOW),
      dispatcher,
      // The close never sends; the reminder has its own spec.
      { send: () => Promise.resolve('disabled') } as unknown as EmailClient,
      { appUrl: null },
    );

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
      const assessmentIds = (
        await db
          .select({ id: resultAssessments.id })
          .from(resultAssessments)
          .where(inArray(resultAssessments.timelineResultId, members))
      ).map((row) => row.id);
      if (assessmentIds.length > 0) {
        await db
          .delete(assessmentAuditEvents)
          .where(inArray(assessmentAuditEvents.assessmentId, assessmentIds));
        await db
          .delete(assessmentReleases)
          .where(inArray(assessmentReleases.assessmentId, assessmentIds));
        await db
          .delete(assessmentComments)
          .where(inArray(assessmentComments.assessmentId, assessmentIds));
        await db
          .delete(assessmentFieldValidations)
          .where(
            inArray(assessmentFieldValidations.assessmentId, assessmentIds),
          );
        await db
          .delete(resultAssessments)
          .where(inArray(resultAssessments.id, assessmentIds));
      }
      const timelineIds = db
        .select({ id: timelines.id })
        .from(timelines)
        .where(eq(timelines.cycleId, cycle.id));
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
      await db
        .delete(fieldConfigVersions)
        .where(eq(fieldConfigVersions.cycleId, cycle.id));
      await db.delete(timelines).where(eq(timelines.cycleId, cycle.id));
      await db.delete(cycles).where(eq(cycles.id, cycle.id));
    }
    await db.delete(users).where(eq(users.email, IT_EMAIL));
  }

  beforeAll(async () => {
    // Every guard runs before the first write (`cleanup()` deletes too).
    const refusal = refuseScratchDatabase(url!);
    if (refusal !== null) throw new Error(refusal);
    pool = createPool({ uri: url!, connectionLimit: 8 });
    db = drizzle({ client: pool, schema, mode: 'default' });
    // An active cycle other than this spec's own (a crashed run's is removed by cleanup below).
    const [{ others }] = await db
      .select({ others: count() })
      .from(cycles)
      .where(and(eq(cycles.status, 'active'), ne(cycles.year, IT_YEAR)));
    if (others !== 0) {
      throw new Error(
        'refusing to run: the schema already has an active cycle (the close reads the active cycle only); use a scratch schema',
      );
    }
    guarded = true;
    await cleanup();

    const [user] = await db.insert(users).values({
      email: IT_EMAIL,
      nickname: 'step-close-it',
    });
    const userId = user.insertId;
    const [cycle] = await db.insert(cycles).values({
      year: IT_YEAR,
      status: 'active',
      createdBy: userId,
      activatedAt: NOW,
      activatedBy: userId,
    });
    const cycleId = cycle.insertId;
    const [timeline] = await db.insert(timelines).values({
      cycleId,
      name: 'step-close-it',
      kind: 'official',
      allPrograms: true,
      allResultTypes: true,
      createdBy: userId,
    });
    timelineId = timeline.insertId;
    const [stepOne] = await db.insert(timelineSteps).values({
      timelineId,
      position: 1,
      name: 'Assessors',
      audience: 'assessors',
      opensAt: minute('2099-03-01T00:00'),
      closesAt: minute('2099-03-10T23:59'),
      round: 1,
      requiresLoad: true,
    });
    await db.insert(timelineSteps).values([
      {
        timelineId,
        position: 2,
        name: 'Programs',
        audience: 'programs',
        opensAt: minute('2099-03-11T00:00'),
        closesAt: minute('2099-03-20T23:59'),
        round: 1,
        requiresLoad: false,
      },
      {
        timelineId,
        position: 3,
        name: 'Lead assessors',
        audience: 'lead_assessors',
        opensAt: minute('2099-03-21T00:00'),
        closesAt: minute('2099-03-31T23:59'),
        round: 2,
        requiresLoad: true,
      },
    ]);
    const [load] = await db.insert(timelineLoads).values({
      cycleId,
      timelineId,
      timelineStepId: stepOne.insertId,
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
    await db.insert(fieldConfigVersions).values({
      cycleId,
      number: 1,
      catalogVersion: 'it',
      publishedAt: NOW,
      publishedBy: userId,
    });

    // 27 memberships: six of each outcome, two auto_validated (never touched) and one ended before.
    const plan: Array<{
      group: keyof typeof groups;
      status?: 'auto_validated';
    }> = [];
    for (let i = 0; i < 6; i++) {
      plan.push(
        { group: 'qualityAssessed' },
        { group: 'returned' },
        { group: 'notFinishedOpened' },
        { group: 'notFinishedNeverOpened' },
      );
    }
    plan.push(
      { group: 'autoValidated', status: 'auto_validated' },
      { group: 'autoValidated', status: 'auto_validated' },
      { group: 'endedBefore' },
    );
    await db.insert(timelineResults).values(
      plan.map((entry, index) => ({
        cycleId,
        timelineId,
        loadId: load.insertId,
        resultCode: CODE_BASE + index,
        resultId: CODE_BASE + index,
        phaseYear: IT_YEAR,
        programClarisaId: 1,
        resultTypeKey: 'policy_change',
        status: entry.status ?? ('pending' as const),
        snapshotSk: `SNAP#step-close-it-${index}`,
        snapshotHash: 'a'.repeat(64),
        catalogVersion: 'it',
      })),
    );
    const rows = await db
      .select({ id: timelineResults.id, code: timelineResults.resultCode })
      .from(timelineResults)
      .where(eq(timelineResults.cycleId, cycleId))
      .orderBy(timelineResults.resultCode);
    plan.forEach((entry, index) => {
      groups[entry.group].push(rows[index]!.id);
    });

    // Opened assessments: green fields (and a comment for `returned`) as the group asks.
    const opened = [
      ...groups.qualityAssessed,
      ...groups.returned,
      ...groups.notFinishedOpened,
      ...groups.endedBefore,
    ];
    await db.insert(resultAssessments).values(
      opened.map((timelineResultId) => ({
        timelineResultId,
        stepPosition: 1,
        roleCode: 'ASSESSOR',
        fieldConfigVersion: 1,
        createdBy: userId,
      })),
    );
    const assessments = await db
      .select({
        id: resultAssessments.id,
        membershipId: resultAssessments.timelineResultId,
      })
      .from(resultAssessments)
      .where(inArray(resultAssessments.timelineResultId, opened));
    const assessmentOf = (membershipId: number) =>
      assessments.find((a) => a.membershipId === membershipId)!.id;
    await db.insert(assessmentFieldValidations).values(
      groups.qualityAssessed.flatMap((membershipId) =>
        FIELDS.map((fieldKey) => ({
          assessmentId: assessmentOf(membershipId),
          fieldKey,
          validated: true,
          updatedBy: userId,
        })),
      ),
    );
    // `returned`: f.a has a comment, f.b and f.c are green, so nothing is unreviewed.
    await db.insert(assessmentFieldValidations).values(
      groups.returned.flatMap((membershipId) =>
        ['f.b', 'f.c'].map((fieldKey) => ({
          assessmentId: assessmentOf(membershipId),
          fieldKey,
          validated: true,
          updatedBy: userId,
        })),
      ),
    );
    await db.insert(assessmentComments).values(
      groups.returned.map((membershipId) => ({
        assessmentId: assessmentOf(membershipId),
        fieldKey: 'f.a',
        authorId: userId,
        stepPosition: 1,
        round: 1,
        body: 'a comment',
        valueCopy: { value: 'x' },
      })),
    );
    // The one result a person ended before the deploy, with its release already queued.
    const before = groups.endedBefore[0]!;
    endedBeforeAssessmentId = assessmentOf(before);
    await db
      .update(resultAssessments)
      .set({ status: 'returned', finishedAt: NOW, finishedBy: userId })
      .where(eq(resultAssessments.id, endedBeforeAssessmentId));
    await db.insert(assessmentReleases).values({
      assessmentId: endedBeforeAssessmentId,
      timelineResultId: before,
      resultId: CODE_BASE + plan.length - 1,
      phaseYear: IT_YEAR,
      outcome: 'not_qaed',
    });
  });

  afterAll(async () => {
    if (pool === undefined) return;
    try {
      if (guarded) await cleanup();
    } finally {
      await pool.end();
    }
  });

  const idsOf = (...lists: number[][]) => lists.flat();

  it('does nothing while step 1 is open: the due query reads the Rome minute, through the :59 of the closing minute', async () => {
    // 23:59:30 Rome on 10 March (CET is UTC+1, so 22:59:30Z).
    const stillOpen = new Date('2099-03-10T22:59:30Z');

    const run = await instance().run(stillOpen);

    expect(run.timelines).toEqual([]);
    const [{ ended }] = await db
      .select({ ended: count() })
      .from(resultAssessments)
      .where(eq(resultAssessments.endedBySystem, true));
    expect(ended).toBe(0);
  }, 60_000);

  it('two instances running at the same time end each result ONCE: one release row per assessment, one close audit row, one marker', async () => {
    const [one, other] = await Promise.all([
      instance().run(NOW),
      instance().run(NOW),
    ]);
    // A row a deadlock victim could not finish (three attempts) is the next sweep's: resume needs no manual SQL.
    const resume = await instance().run(NOW);

    const processed = [one, other, resume]
      .flatMap((run) => run.timelines)
      .reduce(
        (sum, t) =>
          sum +
          t.counts.returned +
          t.counts.quality_assessed +
          t.counts.not_finished,
        0,
      );
    // 24 results are closed (6 returned, 6 quality assessed, 12 not finished) and counted by exactly one sweep each.
    expect(processed).toBe(24);

    // The ended ones: the system ended them, once (the CHECK of 0019 holds for the system end: G-1).
    const ended = idsOf(groups.qualityAssessed, groups.returned);
    const endedRows = await db
      .select({
        id: resultAssessments.id,
        membershipId: resultAssessments.timelineResultId,
        status: resultAssessments.status,
        finishedBy: resultAssessments.finishedBy,
        endedBySystem: resultAssessments.endedBySystem,
        finishedAt: resultAssessments.finishedAt,
      })
      .from(resultAssessments)
      .where(inArray(resultAssessments.timelineResultId, ended));
    expect(endedRows).toHaveLength(12);
    const assessmentMembership = new Map(
      endedRows.map((row) => [row.id, row.membershipId]),
    );
    for (const row of endedRows) {
      expect(row.status).toBe(
        groups.qualityAssessed.includes(row.membershipId)
          ? 'quality_assessed'
          : 'returned',
      );
      expect(row.finishedBy).toBeNull();
      expect(Boolean(row.endedBySystem)).toBe(true);
      expect(row.finishedAt).not.toBeNull();
    }

    // ONE release row per ended assessment, with the outcome of the table.
    const releases = await db
      .select({
        assessmentId: assessmentReleases.assessmentId,
        timelineResultId: assessmentReleases.timelineResultId,
        outcome: assessmentReleases.outcome,
      })
      .from(assessmentReleases)
      .innerJoin(
        resultAssessments,
        eq(resultAssessments.id, assessmentReleases.assessmentId),
      )
      .where(
        inArray(resultAssessments.timelineResultId, [
          ...ended,
          ...groups.endedBefore,
        ]),
      );
    expect(releases).toHaveLength(13);
    expect(new Set(releases.map((r) => r.assessmentId)).size).toBe(13);
    for (const release of releases) {
      if (groups.qualityAssessed.includes(release.timelineResultId)) {
        expect(release.outcome).toBe('qaed');
      } else {
        expect(release.outcome).toBe('not_qaed');
      }
    }

    // One close audit row per ended assessment, with a NULL actor.
    const audits = await db
      .select({
        assessmentId: assessmentAuditEvents.assessmentId,
        actorId: assessmentAuditEvents.actorId,
        action: assessmentAuditEvents.action,
      })
      .from(assessmentAuditEvents)
      .innerJoin(
        resultAssessments,
        eq(resultAssessments.id, assessmentAuditEvents.assessmentId),
      )
      .where(inArray(resultAssessments.timelineResultId, ended));
    expect(audits).toHaveLength(12);
    expect(new Set(audits.map((a) => a.assessmentId)).size).toBe(12);
    expect(audits.every((a) => a.actorId === null)).toBe(true);
    // The action says how each one closed: `close_quality_assessed` or `close_returned`.
    for (const audit of audits) {
      if (audit.assessmentId === null)
        throw new Error('audit without an assessment');
      const membershipId = assessmentMembership.get(audit.assessmentId);
      expect(audit.action).toBe(
        groups.qualityAssessed.includes(membershipId!)
          ? 'close_quality_assessed'
          : 'close_returned',
      );
    }
    // The system's close is nobody's sign-off: no `assessment_reviewers` row is written.
    const [{ reviewers }] = await db
      .select({ reviewers: count() })
      .from(assessmentReviewers)
      .innerJoin(
        resultAssessments,
        eq(resultAssessments.id, assessmentReviewers.assessmentId),
      )
      .where(inArray(resultAssessments.timelineResultId, ended));
    expect(reviewers).toBe(0);

    // The returned results' comments became visible to the program.
    const hidden = await db
      .select({ id: assessmentComments.id })
      .from(assessmentComments)
      .innerJoin(
        resultAssessments,
        eq(resultAssessments.id, assessmentComments.assessmentId),
      )
      .where(
        and(
          inArray(resultAssessments.timelineResultId, groups.returned),
          isNull(assessmentComments.visibleToProgramAt),
        ),
      );
    expect(hidden).toEqual([]);

    // The not-finished ones: marked once, listed every Assessed field they lack, nothing ended or released.
    const notFinished = idsOf(
      groups.notFinishedOpened,
      groups.notFinishedNeverOpened,
    );
    const marked = await db
      .select({
        id: timelineResults.id,
        unfinishedAt: timelineResults.roundOneUnfinishedAt,
        keys: timelineResults.roundOneUnreviewedKeys,
      })
      .from(timelineResults)
      .where(inArray(timelineResults.id, notFinished));
    expect(marked).toHaveLength(12);
    for (const row of marked) {
      expect(row.unfinishedAt).not.toBeNull();
      expect(row.keys).toEqual(FIELDS);
    }
    const stillPending = await db
      .select({ id: resultAssessments.id })
      .from(resultAssessments)
      .where(
        and(
          inArray(resultAssessments.timelineResultId, groups.notFinishedOpened),
          ne(resultAssessments.status, 'pending'),
        ),
      );
    expect(stillPending).toEqual([]);

    // Never touched: the auto_validated, and the one a person ended before (its outcome, its one release).
    const untouched = await db
      .select({ unfinishedAt: timelineResults.roundOneUnfinishedAt })
      .from(timelineResults)
      .where(
        inArray(timelineResults.id, [
          ...groups.autoValidated,
          ...groups.endedBefore,
        ]),
      );
    expect(untouched.every((row) => row.unfinishedAt === null)).toBe(true);
    const [previous] = await db
      .select({
        status: resultAssessments.status,
        finishedBy: resultAssessments.finishedBy,
        endedBySystem: resultAssessments.endedBySystem,
      })
      .from(resultAssessments)
      .where(eq(resultAssessments.id, endedBeforeAssessmentId));
    expect(previous!.status).toBe('returned');
    expect(previous!.finishedBy).not.toBeNull();
    expect(Boolean(previous!.endedBySystem)).toBe(false);

    // ONE marker for step 1 of the timeline, written by exactly one of the instances.
    const markers = await db
      .select({ counts: timelineStepJobs.counts })
      .from(timelineStepJobs)
      .where(
        and(
          eq(timelineStepJobs.timelineId, timelineId),
          eq(timelineStepJobs.stepPosition, 1),
          eq(timelineStepJobs.job, 'close'),
        ),
      );
    expect(markers).toHaveLength(1);
    const recorded = [one, other, resume]
      .flatMap((run) => run.timelines)
      .filter((t) => t.marker === 'recorded');
    expect(recorded).toHaveLength(1);
  }, 120_000);

  it('a later sweep ends nothing again and queues no second release', async () => {
    const before = await db
      .select({ total: count() })
      .from(assessmentReleases)
      .innerJoin(
        resultAssessments,
        eq(resultAssessments.id, assessmentReleases.assessmentId),
      )
      .where(
        inArray(
          resultAssessments.timelineResultId,
          idsOf(groups.qualityAssessed, groups.returned, groups.endedBefore),
        ),
      );

    const again = await instance().run(NOW);

    // Every open membership was ended or marked, so the timeline is no longer due.
    expect(again.timelines).toEqual([]);
    const after = await db
      .select({ total: count() })
      .from(assessmentReleases)
      .innerJoin(
        resultAssessments,
        eq(resultAssessments.id, assessmentReleases.assessmentId),
      )
      .where(
        inArray(
          resultAssessments.timelineResultId,
          idsOf(groups.qualityAssessed, groups.returned, groups.endedBefore),
        ),
      );
    expect(after).toEqual(before);
    expect(
      (
        await db
          .select({ total: count() })
          .from(timelineStepJobs)
          .where(eq(timelineStepJobs.timelineId, timelineId))
      )[0]!.total,
    ).toBe(1);
  }, 60_000);
});
