// @akili-spec changes/round-one-shared-assessment
import { Inject, Injectable } from '@nestjs/common';
import {
  and,
  asc,
  eq,
  exists,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  notExists,
  or,
  sql,
} from 'drizzle-orm';
import { nowInRome, type RomeMinute } from '../admin-config/rome-date.js';
import { DRIZZLE } from '../database/drizzle/drizzle.constants.js';
import type { DrizzleDB } from '../database/drizzle/drizzle.module.js';
import { assessmentReviewers } from '../database/drizzle/schema/assessment-reviewers.js';
import { cycles } from '../database/drizzle/schema/cycles.js';
import { fieldConfigVersions } from '../database/drizzle/schema/field-config-versions.js';
import { resultAssessments } from '../database/drizzle/schema/result-assessments.js';
import { roleAssignments } from '../database/drizzle/schema/role-assignments.js';
import { roles } from '../database/drizzle/schema/roles.js';
import { timelineResults } from '../database/drizzle/schema/timeline-results.js';
import type { TimelineResultStatus } from '../database/drizzle/schema/timeline-results.js';
import { timelineStepJobs } from '../database/drizzle/schema/timeline-step-jobs.js';
import { timelineSteps } from '../database/drizzle/schema/timeline-steps.js';
import { timelineUsers } from '../database/drizzle/schema/timeline-users.js';
import { timelines } from '../database/drizzle/schema/timelines.js';
import { userProgramExclusions } from '../database/drizzle/schema/user-program-exclusions.js';
import { userPrograms } from '../database/drizzle/schema/user-programs.js';
import { users } from '../database/drizzle/schema/users.js';
import type {
  AssignmentView,
  AuthorizationSubject,
} from '../users/authorization.service.js';
import {
  DrizzleAssessmentWriteStore,
  type AssessmentWriteStore,
} from './assessment.store.js';
import { DEADLOCK_ATTEMPTS, isDeadlock } from './assessment.unit-of-work.js';
import type { ReminderPerson, ReminderResult } from './step-close-reminder.js';

export const STEP_CLOSE_STORE = Symbol('STEP_CLOSE_STORE');
export const STEP_CLOSE_UNIT_OF_WORK = Symbol('STEP_CLOSE_UNIT_OF_WORK');

/** Step 1 is the `assessors` step at position 1 (design 7.3). */
export const CLOSE_STEP_POSITION = 1;

/** Memberships per page of the keyset walk (design 7.3). */
export const CLOSE_PAGE_SIZE = 200;

/** A timeline whose step 1 has closed and that still holds an open round-1 membership. */
export interface DueTimeline {
  timelineId: number;
  cycleId: number;
}

/**
 * An open round-1 membership as the walk reads it (design 7.3): the facts the
 * service needs OUTSIDE the transaction (which field configuration to read).
 * The transaction judges again under the locks, so a page that is a moment old
 * never decides anything.
 */
export interface OpenMembership {
  membershipId: number;
  resultCode: number;
  resultId: number;
  phaseYear: number;
  resultTypeKey: string;
  cycleId: number;
  /** The step-1 assessment; `null` when nobody ever opened the result. */
  assessment: {
    id: number;
    /** The pinned version number. */
    fieldConfigVersion: number;
    /** The id of that version's row; `null` when no such row exists. */
    fieldConfigVersionId: number | null;
  } | null;
}

/** The membership row as read under `FOR UPDATE`. */
export interface LockedMembership {
  status: TimelineResultStatus;
  ended: boolean;
  entryRound: number;
  /** `round_one_unfinished_at` is already set. */
  unfinished: boolean;
}

/** A timeline whose step 1 is open and has no `reminder` marker yet (design 7.4). */
export interface ReminderTimeline {
  timelineId: number;
  /** Step 1's closing minute: the reminder moment is read from it. */
  closesAt: RomeMinute;
}

/** The `reminder` marker of one timeline step (design 5, 7.4). */
export interface ReminderClaim {
  timelineId: number;
  stepPosition: number;
  at: Date;
}

/**
 * What the reminder needs about one timeline: its open round-1 results nobody
 * signed off, and the users assigned to it with the access facts the worklist
 * reads (design 7.4, judgment W-3).
 */
export interface ReminderAudience {
  results: ReminderResult[];
  people: ReminderPerson[];
}

/** What the first full close of a timeline's step 1 did (design 5, `timeline_step_jobs.counts`). */
export interface CloseMarker {
  timelineId: number;
  stepPosition: number;
  counts: Record<string, number>;
  at: Date;
}

/** The reads of the close and its run-once marker, on the pool (design 7.3). */
export interface StepCloseStore {
  /**
   * The timelines of the ACTIVE cycle whose step 1 (the `assessors` step at
   * position 1) closed before `now` and that still hold at least one open
   * round-1 membership. The `close` marker is deliberately not a filter: step 2
   * is still round 1, so a load during step 2 adds round-1 memberships after a
   * close ran (P-17).
   */
  findDueTimelines(now: RomeMinute): Promise<DueTimeline[]>;
  /**
   * One page of the open round-1 memberships of a timeline, by keyset:
   * `timeline_results.id > afterId`, ascending, at most `limit`. Only
   * `status = 'pending'` memberships (an `auto_validated` or `not_in_qa` one is
   * never touched), not ended, round 1, with no `round_one_unfinished_at` and no
   * ended step-1 assessment.
   */
  findOpenMemberships(
    timelineId: number,
    afterId: number,
    limit: number,
  ): Promise<OpenMembership[]>;
  /**
   * `INSERT IGNORE` of the `close` marker. `true` when this call wrote it,
   * `false` when the UNIQUE key found one already (a later sweep, or another
   * instance): the first full close keeps its counts.
   */
  recordClose(marker: CloseMarker): Promise<boolean>;
  /**
   * The timelines of the ACTIVE cycle whose step 1 is open at `now` (opened,
   * and not past the :59 of its closing minute) and that have no `reminder`
   * marker. The reminder moment is judged by the caller on the Rome date strings.
   */
  findReminderTimelines(now: RomeMinute): Promise<ReminderTimeline[]>;
  /**
   * `INSERT IGNORE` of the `reminder` marker, with no counts. `true` when this
   * call wrote it; `false` when another instance, or an earlier sweep, already
   * holds it (judgment W-2: the claim comes before any send).
   */
  claimReminder(claim: ReminderClaim): Promise<boolean>;
  /** Open round-1 results with no sign-off, and the people assigned to the timeline (a fixed number of statements, none per row). */
  findReminderAudience(timelineId: number): Promise<ReminderAudience>;
}

/**
 * What the close writes to `timeline_results`, inside the transaction of one
 * membership (the assessment rows go through `AssessmentWriteStore`).
 */
export interface StepCloseWriteStore {
  /** One statement: the membership row `FOR UPDATE`; `undefined` when it is gone. */
  lockMembership(membershipId: number): Promise<LockedMembership | undefined>;
  /** One statement: keeps the unreviewed Assessed fields on the membership (FR-12). Under the row lock. */
  keepUnreviewedKeys(
    membershipId: number,
    keys: readonly string[],
  ): Promise<void>;
  /**
   * One conditional statement: sets `round_one_unfinished_at` and the unreviewed
   * keys where it is still NULL, the membership pending and not ended. `false`
   * when it matched nothing.
   */
  markUnfinished(
    membershipId: number,
    keys: readonly string[],
    at: Date,
  ): Promise<boolean>;
}

/** The stores of one close transaction. */
export interface StepCloseRepositories {
  assessments: AssessmentWriteStore;
  closing: StepCloseWriteStore;
}

/** Runs `work` in one database transaction: it commits when `work` resolves, rolls back when it throws. */
export interface StepCloseUnitOfWork {
  run<T>(work: (repositories: StepCloseRepositories) => Promise<T>): Promise<T>;
}

const t = timelineResults;
const a = resultAssessments;

/**
 * The "open round-1 membership" condition of design 7.3, over `timeline_results`
 * joined to its step-1 assessment (a LEFT JOIN: a result nobody opened has
 * none). One definition for the due query and the walk, so they cannot drift.
 */
export function openRoundOne() {
  return and(
    eq(t.status, 'pending'),
    isNull(t.endedAt),
    eq(t.entryRound, 1),
    isNull(t.roundOneUnfinishedAt),
    // No assessment row (never opened) or one still pending: an ended one is not the close's.
    or(isNull(a.id), eq(a.status, 'pending')),
  );
}

type StepCloseReadDb = Pick<DrizzleDB, 'select' | 'insert'>;

/** Drizzle adapter of `StepCloseStore`, on the pool. The `build*` methods are public so a spec can read each statement's SQL. */
@Injectable()
export class DrizzleStepCloseStore implements StepCloseStore {
  constructor(@Inject(DRIZZLE) private readonly db: StepCloseReadDb) {}

  buildDueTimelines(now: RomeMinute) {
    return this.db
      .select({ timelineId: timelines.id, cycleId: timelines.cycleId })
      .from(timelines)
      .innerJoin(cycles, eq(cycles.id, timelines.cycleId))
      .innerJoin(
        timelineSteps,
        and(
          eq(timelineSteps.timelineId, timelines.id),
          eq(timelineSteps.position, CLOSE_STEP_POSITION),
          eq(timelineSteps.audience, 'assessors'),
        ),
      )
      .where(
        and(
          eq(cycles.status, 'active'),
          // A step is open through the :59 of its closing minute, so "closed" is strictly before the Rome minute (`viewTimeline`).
          lt(timelineSteps.closesAt, now),
          exists(
            this.db
              .select({ one: sql`1` })
              .from(t)
              .leftJoin(
                a,
                and(
                  eq(a.timelineResultId, t.id),
                  eq(a.stepPosition, CLOSE_STEP_POSITION),
                ),
              )
              .where(and(eq(t.timelineId, timelines.id), openRoundOne())),
          ),
        ),
      )
      .orderBy(asc(timelines.id));
  }

  async findDueTimelines(now: RomeMinute): Promise<DueTimeline[]> {
    return await this.buildDueTimelines(now);
  }

  buildOpenMemberships(timelineId: number, afterId: number, limit: number) {
    return (
      this.db
        .select({
          membershipId: t.id,
          resultCode: t.resultCode,
          resultId: t.resultId,
          phaseYear: t.phaseYear,
          resultTypeKey: t.resultTypeKey,
          cycleId: t.cycleId,
          assessmentId: a.id,
          fieldConfigVersion: a.fieldConfigVersion,
          fieldConfigVersionId: fieldConfigVersions.id,
        })
        .from(t)
        .leftJoin(
          a,
          and(
            eq(a.timelineResultId, t.id),
            eq(a.stepPosition, CLOSE_STEP_POSITION),
          ),
        )
        // The pinned NUMBER is the version of the membership's cycle: its row id, with no extra statement.
        .leftJoin(
          fieldConfigVersions,
          and(
            eq(fieldConfigVersions.cycleId, t.cycleId),
            eq(fieldConfigVersions.number, a.fieldConfigVersion),
          ),
        )
        .where(
          and(eq(t.timelineId, timelineId), gt(t.id, afterId), openRoundOne()),
        )
        .orderBy(asc(t.id))
        .limit(limit)
    );
  }

  async findOpenMemberships(
    timelineId: number,
    afterId: number,
    limit: number,
  ): Promise<OpenMembership[]> {
    const rows = await this.buildOpenMemberships(timelineId, afterId, limit);
    return rows.map((row) => ({
      membershipId: row.membershipId,
      resultCode: row.resultCode,
      resultId: row.resultId,
      phaseYear: row.phaseYear,
      resultTypeKey: row.resultTypeKey,
      cycleId: row.cycleId,
      assessment:
        row.assessmentId === null || row.fieldConfigVersion === null
          ? null
          : {
              id: row.assessmentId,
              fieldConfigVersion: row.fieldConfigVersion,
              fieldConfigVersionId: row.fieldConfigVersionId,
            },
    }));
  }

  buildRecordClose(marker: CloseMarker) {
    // @akili-spec changes/reopen-step-one
    // One statement: the row is selected only while step 1 is still closed at the marker's Rome minute, the due list's condition (DD-13). A reopen that committed first selects nothing.
    return (
      this.db
        .insert(timelineStepJobs)
        // On the UNIQUE (timeline, step, job): a second run finds the row and writes nothing.
        .ignore()
        .select((qb) =>
          qb
            .select({
              // NULL takes the next AUTO_INCREMENT value.
              id: sql<number>`null`.as('id'),
              timelineId: sql<number>`${marker.timelineId}`.as('timeline_id'),
              stepPosition: sql<number>`${marker.stepPosition}`.as(
                'step_position',
              ),
              job: sql<string>`${'close'}`.as('job'),
              doneAt: sql<Date>`${sql.param(marker.at, timelineStepJobs.doneAt)}`.as(
                'done_at',
              ),
              counts: sql<
                Record<string, number>
              >`cast(${JSON.stringify(marker.counts)} as json)`.as('counts'),
            })
            .from(timelineSteps)
            .where(
              and(
                eq(timelineSteps.timelineId, marker.timelineId),
                eq(timelineSteps.position, marker.stepPosition),
                eq(timelineSteps.audience, 'assessors'),
                lt(timelineSteps.closesAt, nowInRome(marker.at)),
              ),
            ),
        )
    );
  }

  async recordClose(marker: CloseMarker): Promise<boolean> {
    const [header] = await this.buildRecordClose(marker);
    return header.affectedRows > 0;
  }

  buildReminderTimelines(now: RomeMinute) {
    return this.db
      .select({
        timelineId: timelines.id,
        closesAt: timelineSteps.closesAt,
      })
      .from(timelines)
      .innerJoin(cycles, eq(cycles.id, timelines.cycleId))
      .innerJoin(
        timelineSteps,
        and(
          eq(timelineSteps.timelineId, timelines.id),
          eq(timelineSteps.position, CLOSE_STEP_POSITION),
          eq(timelineSteps.audience, 'assessors'),
        ),
      )
      .where(
        and(
          eq(cycles.status, 'active'),
          // Open: from the :00 of the opening minute through the :59 of the closing one.
          lte(timelineSteps.opensAt, now),
          gte(timelineSteps.closesAt, now),
          notExists(
            this.db
              .select({ one: sql`1` })
              .from(timelineStepJobs)
              .where(
                and(
                  eq(timelineStepJobs.timelineId, timelines.id),
                  eq(timelineStepJobs.stepPosition, CLOSE_STEP_POSITION),
                  eq(timelineStepJobs.job, 'reminder'),
                ),
              ),
          ),
        ),
      )
      .orderBy(asc(timelines.id));
  }

  async findReminderTimelines(now: RomeMinute): Promise<ReminderTimeline[]> {
    return await this.buildReminderTimelines(now);
  }

  buildClaimReminder(claim: ReminderClaim) {
    return (
      this.db
        .insert(timelineStepJobs)
        // On the UNIQUE (timeline, step, job): a second claim writes nothing.
        .ignore()
        .values({
          timelineId: claim.timelineId,
          stepPosition: claim.stepPosition,
          job: 'reminder',
          doneAt: claim.at,
          counts: {},
        })
    );
  }

  async claimReminder(claim: ReminderClaim): Promise<boolean> {
    const [header] = await this.buildClaimReminder(claim);
    return header.affectedRows > 0;
  }

  /** Open round-1 results with no sign-off by anyone (design 7.4): the open condition of the close, and no signed reviewer row on the step-1 assessment. */
  buildReminderResults(timelineId: number) {
    return this.db
      .select({
        membershipId: t.id,
        resultCode: t.resultCode,
        title: t.title,
        resultTypeKey: t.resultTypeKey,
        programId: t.programClarisaId,
      })
      .from(t)
      .leftJoin(
        a,
        and(
          eq(a.timelineResultId, t.id),
          eq(a.stepPosition, CLOSE_STEP_POSITION),
        ),
      )
      .where(
        and(
          eq(t.timelineId, timelineId),
          openRoundOne(),
          notExists(
            this.db
              .select({ one: sql`1` })
              .from(assessmentReviewers)
              .where(
                and(
                  eq(assessmentReviewers.assessmentId, a.id),
                  isNotNull(assessmentReviewers.signedAt),
                ),
              ),
          ),
        ),
      )
      .orderBy(asc(t.resultCode), asc(t.id));
  }

  /** The active `timeline_users` rows of the timeline, with the user and the role. */
  buildReminderPeople(timelineId: number) {
    return this.db
      .select({
        userId: users.id,
        email: users.email,
        firstName: users.firstName,
        isActive: users.isActive,
        roleCode: roles.code,
      })
      .from(timelineUsers)
      .innerJoin(users, eq(users.id, timelineUsers.userId))
      .innerJoin(roles, eq(roles.id, timelineUsers.roleId))
      .where(
        and(
          eq(timelineUsers.timelineId, timelineId),
          isNull(timelineUsers.removedAt),
        ),
      )
      .orderBy(asc(users.id), asc(roles.code));
  }

  /** The views `CurrentUserCache` loads (`findActiveViewsByUserId`), for several users at once. */
  buildReminderAssignments(userIds: readonly number[]) {
    return this.db
      .select({
        userId: roleAssignments.userId,
        roleCode: roles.code,
        roleIsActive: roles.isActive,
        isActive: roleAssignments.isActive,
        revokedAt: roleAssignments.revokedAt,
        resultTypeKey: roleAssignments.resultTypeKey,
        programId: roleAssignments.programId,
      })
      .from(roleAssignments)
      .innerJoin(roles, eq(roleAssignments.roleId, roles.id))
      .where(
        and(
          inArray(roleAssignments.userId, [...userIds]),
          eq(roleAssignments.isActive, true),
        ),
      );
  }

  buildReminderPrograms(userIds: readonly number[]) {
    return this.db
      .select({
        userId: userPrograms.userId,
        programId: userPrograms.programId,
      })
      .from(userPrograms)
      .where(inArray(userPrograms.userId, [...userIds]));
  }

  buildReminderExclusions(userIds: readonly number[]) {
    return this.db
      .select({
        userId: userProgramExclusions.userId,
        programId: userProgramExclusions.programId,
        status: userProgramExclusions.status,
      })
      .from(userProgramExclusions)
      .where(
        and(
          inArray(userProgramExclusions.userId, [...userIds]),
          eq(userProgramExclusions.status, 'active'),
        ),
      );
  }

  async findReminderAudience(timelineId: number): Promise<ReminderAudience> {
    const results = await this.buildReminderResults(timelineId);
    // Nobody to remind about: the people are not read.
    if (results.length === 0) return { results: [], people: [] };
    const rows = await this.buildReminderPeople(timelineId);
    const userIds = [...new Set(rows.map((row) => row.userId))];
    if (userIds.length === 0) return { results, people: [] };
    const [assignments, programs, exclusions] = await Promise.all([
      this.buildReminderAssignments(userIds),
      this.buildReminderPrograms(userIds),
      this.buildReminderExclusions(userIds),
    ]);
    const people = new Map<number, ReminderPerson>();
    for (const row of rows) {
      const held = people.get(row.userId);
      if (held !== undefined) {
        // A user holds one entry however many roles they are assigned.
        (held.timelineRoles as string[]).push(row.roleCode);
        continue;
      }
      const views: AssignmentView[] = assignments
        .filter((assignment) => assignment.userId === row.userId)
        .map((assignment) => ({
          roleCode: assignment.roleCode,
          roleIsActive: assignment.roleIsActive,
          isActive: assignment.isActive,
          revokedAt: assignment.revokedAt,
          resultTypeKey: assignment.resultTypeKey,
          programId: assignment.programId,
        }));
      const subject: AuthorizationSubject = {
        assignments: views,
        programScope: programs
          .filter((program) => program.userId === row.userId)
          .map((program) => program.programId),
        exclusions: exclusions
          .filter((exclusion) => exclusion.userId === row.userId)
          .map(({ programId, status }) => ({ programId, status })),
      };
      people.set(row.userId, {
        userId: row.userId,
        email: row.email,
        firstName: row.firstName,
        isActive: row.isActive,
        timelineRoles: [row.roleCode],
        subject,
      });
    }
    return { results, people: [...people.values()] };
  }
}

type StepCloseWriteDb = Pick<DrizzleDB, 'select' | 'update'>;

/** Drizzle adapter of `StepCloseWriteStore`, built ON a transaction by `DrizzleStepCloseUnitOfWork`. */
export class DrizzleStepCloseWriteStore implements StepCloseWriteStore {
  constructor(private readonly db: StepCloseWriteDb) {}

  buildMembershipLock(membershipId: number) {
    return this.db
      .select({
        status: t.status,
        endedAt: t.endedAt,
        entryRound: t.entryRound,
        unfinishedAt: t.roundOneUnfinishedAt,
      })
      .from(t)
      .where(eq(t.id, membershipId))
      .limit(1)
      .for('update');
  }

  async lockMembership(
    membershipId: number,
  ): Promise<LockedMembership | undefined> {
    const [row] = await this.buildMembershipLock(membershipId);
    return row === undefined
      ? undefined
      : {
          status: row.status,
          ended: row.endedAt !== null,
          entryRound: row.entryRound,
          unfinished: row.unfinishedAt !== null,
        };
  }

  buildKeepUnreviewedKeys(membershipId: number, keys: readonly string[]) {
    return this.db
      .update(t)
      .set({ roundOneUnreviewedKeys: [...keys] })
      .where(eq(t.id, membershipId));
  }

  async keepUnreviewedKeys(
    membershipId: number,
    keys: readonly string[],
  ): Promise<void> {
    await this.buildKeepUnreviewedKeys(membershipId, keys);
  }

  buildMarkUnfinished(membershipId: number, keys: readonly string[], at: Date) {
    return this.db
      .update(t)
      .set({ roundOneUnfinishedAt: at, roundOneUnreviewedKeys: [...keys] })
      .where(
        and(
          eq(t.id, membershipId),
          // The guard: a second instance, or a second sweep, matches nothing.
          isNull(t.roundOneUnfinishedAt),
          isNull(t.endedAt),
          eq(t.status, 'pending'),
        ),
      );
  }

  async markUnfinished(
    membershipId: number,
    keys: readonly string[],
    at: Date,
  ): Promise<boolean> {
    const [header] = await this.buildMarkUnfinished(membershipId, keys, at);
    return header.affectedRows > 0;
  }
}

/**
 * One MySQL transaction for the close of ONE membership (design 7.3): READ
 * COMMITTED, the stores bound to it. Same shape and deadlock rule as
 * `DrizzleAssessmentUnitOfWork`: a deadlock victim is rolled back whole and the
 * work runs again, at most `DEADLOCK_ATTEMPTS` times. Lock order: the timeline
 * `FOR SHARE`, the assessment row `FOR UPDATE`, then the membership row
 * `FOR UPDATE`, as the release ack takes them.
 */
@Injectable()
export class DrizzleStepCloseUnitOfWork implements StepCloseUnitOfWork {
  constructor(@Inject(DRIZZLE) private readonly db: DrizzleDB) {}

  async run<T>(
    work: (repositories: StepCloseRepositories) => Promise<T>,
  ): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.db.transaction(
          (tx) =>
            work({
              assessments: new DrizzleAssessmentWriteStore(tx),
              closing: new DrizzleStepCloseWriteStore(tx),
            }),
          { isolationLevel: 'read committed' },
        );
      } catch (error) {
        if (attempt >= DEADLOCK_ATTEMPTS || !isDeadlock(error)) throw error;
      }
    }
  }
}
