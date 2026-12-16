// @akili-spec changes/round-one-shared-assessment
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import {
  FieldConfigNoVersionError,
  FieldConfigTypeNotInTimelineError,
} from '../admin-config/admin-config.errors.js';
import type { ConfigItem } from '../admin-config/field-config/field-config-diff.js';
import {
  FIELD_CONFIG_EFFECTIVE,
  type FieldConfigEffective,
} from '../admin-config/field-config/field-config.module.js';
import { compareMinutes, nowInRome } from '../admin-config/rome-date.js';
import {
  TIMELINE_LOADS,
  type TimelineLoads,
} from '../admin-config/timelines/timeline-loads.js';
import { notificationsConfig } from '../config/notifications.config.js';
import { EmailClient } from '../notifications/email.client.js';
import {
  closeOutcome,
  unreviewedKeys,
  type CloseOutcome,
} from './assessment-rules.js';
import { AssessmentFinishedError } from './assessment.errors.js';
import { applyEndCore } from './assessment.service.js';
import {
  RELEASE_DISPATCHER,
  type ReleaseDispatcher,
} from './release.service.js';
import {
  buildReminderEmail,
  reminderMoment,
  reminderRecipients,
} from './step-close-reminder.js';
import {
  CLOSE_PAGE_SIZE,
  CLOSE_STEP_POSITION,
  STEP_CLOSE_STORE,
  STEP_CLOSE_UNIT_OF_WORK,
  type DueTimeline,
  type OpenMembership,
  type ReminderTimeline,
  type StepCloseRepositories,
  type StepCloseStore,
  type StepCloseUnitOfWork,
} from './step-close.store.js';

/** A datetime column keeps whole seconds. */
const wholeSecond = (at: Date): Date =>
  new Date(Math.floor(at.getTime() / 1000) * 1000);

/** What the shared end needs of one membership. */
export interface MembershipEndInput {
  /** The locked assessment; `undefined` when the result was never opened (never finished). */
  assessmentId: number | undefined;
  membership: Pick<OpenMembership, 'membershipId' | 'resultId' | 'phaseYear'>;
  /** Field key to validated, from the locked assessment. */
  validations: ReadonlyMap<string, boolean>;
  /** Live (not withdrawn, not deleted) commented field keys of the locked assessment. */
  liveCommentedKeys: readonly string[];
  /** The Assessed field keys of the version in force. */
  assessedKeys: readonly string[];
  /** The end instant as the caller read it. */
  at: Date;
  requestId: string;
}

/**
 * The close's per-membership end, shared (design 7.2, DD-2, DD-7). Under the
 * caller's locks: computes the FR-6 outcome from the inputs and, for `returned`
 * and `quality_assessed`, keeps the unreviewed keys (FR-12) and ends the
 * assessment with the SYSTEM actor (`close_*` audit, `ended_by_system`). A
 * `not_finished` outcome writes nothing: the caller marks it. A 0-row end
 * throws `AssessmentFinishedError`; the caller decides what that means.
 */
export async function endMembershipByOutcome(
  { assessments, closing }: StepCloseRepositories,
  input: MembershipEndInput,
): Promise<{ outcome: CloseOutcome; unreviewed: string[] }> {
  const unreviewed = unreviewedKeys(
    input.assessedKeys,
    input.validations,
    input.liveCommentedKeys,
  );
  const outcome = closeOutcome(
    input.liveCommentedKeys.length > 0,
    unreviewed,
    input.assessmentId !== undefined,
  );
  if (input.assessmentId === undefined || outcome === 'not_finished') {
    return { outcome: 'not_finished', unreviewed };
  }
  // FR-12: the gaps are kept at the end, with the end, never recomputed.
  await closing.keepUnreviewedKeys(input.membership.membershipId, unreviewed);
  await applyEndCore(assessments, {
    assessmentId: input.assessmentId,
    timelineResultId: input.membership.membershipId,
    resultId: input.membership.resultId,
    phaseYear: input.membership.phaseYear,
    // The close ends round-1 assessments only (T-2 forward pointer).
    round: 1,
    status: outcome,
    actor: { kind: 'system' },
    at: input.at,
    requestId: input.requestId,
  });
  return { outcome, unreviewed };
}

/**
 * The Assessed fields of the version in force for a membership (design 7.2):
 * the PINNED version when the assessment row exists, the cycle's latest when
 * nobody opened the result. A type the timeline does not cover, or a cycle
 * with no version, holds no Assessed field to review. Shared with the step-two
 * readiness (changes/move-ahead-early-step-two) so both read the same keys.
 */
export async function assessedKeysOf(
  fieldConfig: FieldConfigEffective,
  timeline: Pick<DueTimeline, 'cycleId' | 'timelineId'>,
  membership: Pick<OpenMembership, 'resultTypeKey' | 'assessment'>,
  cache: Map<string, readonly string[]>,
): Promise<readonly string[]> {
  const type = membership.resultTypeKey;
  const pinned = membership.assessment;
  const key =
    pinned === null
      ? `latest:${type}`
      : `version:${pinned.fieldConfigVersionId}:${type}`;
  const held = cache.get(key);
  if (held !== undefined) return held;
  let items: readonly ConfigItem[];
  if (pinned !== null) {
    // The pinned number has no row in its cycle: a defect, counted as a failed row.
    if (pinned.fieldConfigVersionId === null) {
      throw new Error('field_config_version_missing');
    }
    items = await fieldConfig.versionItems(pinned.fieldConfigVersionId, type);
  } else {
    try {
      items = (
        await fieldConfig.currentFor(
          timeline.cycleId,
          timeline.timelineId,
          type,
        )
      ).items;
    } catch (error) {
      if (
        !(error instanceof FieldConfigNoVersionError) &&
        !(error instanceof FieldConfigTypeNotInTimelineError)
      ) {
        throw error;
      }
      items = [];
    }
  }
  const keys = items
    .filter(
      (item) => item.resultTypeKey === type && item.visibility === 'assessed',
    )
    .map((item) => item.fieldKey);
  cache.set(key, keys);
  return keys;
}

/**
 * What the close did to one membership. `step_open` (changes/reopen-step-one,
 * DD-13) is not an outcome of the row: a reopen committed and step 1 is no
 * longer closed, so the walk stops. It is never counted.
 */
type CloseResult =
  | 'returned'
  | 'quality_assessed'
  | 'not_finished'
  | 'skipped'
  | 'step_open';

/** The counts of one timeline in one sweep (the `step_close` line, NFR-5). */
export interface StepCloseCounts {
  returned: number;
  quality_assessed: number;
  not_finished: number;
  skipped: number;
  failed: number;
}

/**
 * Whether this sweep wrote the run-once marker: `recorded` (the first walk that
 * reached the end), `existing` (a later sweep that closed late memberships),
 * `not_reached` (the walk was stopped before its end) or `failed`.
 */
export type CloseMarkerOutcome =
  'recorded' | 'existing' | 'not_reached' | 'failed';

export interface TimelineCloseResult {
  timelineId: number;
  counts: StepCloseCounts;
  marker: CloseMarkerOutcome;
}

export interface StepCloseRunResult {
  timelines: TimelineCloseResult[];
}

/** What one timeline's reminder did (the `step_close_reminder` line, NFR-5): counts of people and of email outcomes only. */
export interface ReminderCounts {
  recipients: number;
  queued: number;
  disabled: number;
  failed: number;
}

export interface TimelineReminderResult {
  timelineId: number;
  /** `false`: another instance, or an earlier sweep, holds the marker and this call sent nothing. */
  claimed: boolean;
  counts: ReminderCounts;
}

export interface StepReminderRunResult {
  timelines: TimelineReminderResult[];
}

export interface StepCloseRunOptions {
  /** Polled between memberships: a sweeper that is shutting down stops the walk at the row in hand. The rest is the next sweep's. */
  stop?: () => boolean;
}

/**
 * The step-1 close (spec changes/round-one-shared-assessment, design 7.3; FR-6,
 * FR-7; NFR-2, NFR-3, NFR-5). `run(now)` finds the timelines whose step 1
 * closed before the Rome minute of `now` and that still hold open round-1
 * memberships, and ends each of those memberships by the FR-6 table with the
 * system as the actor, one short transaction per membership.
 *
 * Every write is conditional and every row is judged again under its locks, so
 * a crash only leaves work for the next sweep and two instances racing on one
 * membership end it once. The run-once marker (`timeline_step_jobs`) is
 * written when a walk reaches its end; it is NOT a filter, because a load
 * during step 2 (still round 1, P-17) adds memberships after a close ran.
 */
@Injectable()
export class StepCloseService {
  private readonly logger = new Logger(StepCloseService.name);

  constructor(
    @Inject(STEP_CLOSE_STORE) private readonly store: StepCloseStore,
    @Inject(STEP_CLOSE_UNIT_OF_WORK)
    private readonly unitOfWork: StepCloseUnitOfWork,
    @Inject(FIELD_CONFIG_EFFECTIVE)
    private readonly fieldConfig: FieldConfigEffective,
    @Inject(TIMELINE_LOADS) private readonly loads: TimelineLoads,
    @Inject(RELEASE_DISPATCHER) private readonly releases: ReleaseDispatcher,
    @Inject(EmailClient) private readonly email: EmailClient,
    @Inject(notificationsConfig.KEY)
    private readonly notifications: Pick<
      ConfigType<typeof notificationsConfig>,
      'appUrl'
    >,
  ) {}

  /**
   * One sweep. `now` is read once by the caller (the only time source is the
   * admin-config clock, NFR-4): it judges which steps are closed and is the end
   * instant of every membership closed in this sweep. A timeline that fails is
   * logged and the next one is processed; a failing due query rejects (the
   * sweeper logs it).
   */
  async run(
    now: Date,
    options: StepCloseRunOptions = {},
  ): Promise<StepCloseRunResult> {
    const stop = options.stop ?? (() => false);
    const due = await this.store.findDueTimelines(nowInRome(now));
    // A timeline on hold has no load, so no results: nothing to close (design 7.3).
    const withLoad =
      due.length === 0
        ? new Set<number>()
        : await this.loads.withLoad(due.map((timeline) => timeline.timelineId));
    const timelines: TimelineCloseResult[] = [];
    for (const timeline of due) {
      if (stop()) break;
      if (!withLoad.has(timeline.timelineId)) continue;
      try {
        timelines.push(await this.closeTimeline(timeline, now, stop));
      } catch (error) {
        this.logFailure('timeline_failed', error, timeline.timelineId);
      }
    }
    // After every timeline is processed, ONCE, and never awaited: a paced drain
    // must not delay the close of another timeline closing at the same minute (NFR-3, S-4).
    if (
      timelines.some(
        ({ counts }) => counts.returned + counts.quality_assessed > 0,
      )
    ) {
      this.dispatchRelease();
    }
    return { timelines };
  }

  /**
   * The reminder (design 7.4, FR-13), in the same sweep as the close: for each
   * timeline of the active cycle whose step 1 is still open, that has a load, no
   * `reminder` marker, and whose Rome now has reached the reminder moment, claim
   * the marker with an `INSERT IGNORE` and ONLY THEN send (judgment W-2). The
   * claim is written even when nobody is due, and a send that fails is counted
   * and logged, never retried: a reminder goes out at most once per timeline
   * step. The close does not feed it (T-5 forward pointer: the `close` marker
   * can be missing) and the reminder does not wait for it.
   */
  async remind(
    now: Date,
    options: StepCloseRunOptions = {},
  ): Promise<StepReminderRunResult> {
    const stop = options.stop ?? (() => false);
    const rome = nowInRome(now);
    const open = await this.store.findReminderTimelines(rome);
    // The moment is a Rome date string (never closes_at - 72 h), compared with the Rome minute.
    const due = open.filter(
      (timeline) =>
        compareMinutes(rome, reminderMoment(timeline.closesAt)) >= 0,
    );
    // A timeline on hold has no load, so no results (design 7.3).
    const withLoad =
      due.length === 0
        ? new Set<number>()
        : await this.loads.withLoad(due.map((timeline) => timeline.timelineId));
    const timelines: TimelineReminderResult[] = [];
    for (const timeline of due) {
      // A stop is read between timelines only: a timeline already claimed finishes its sends.
      if (stop()) break;
      if (!withLoad.has(timeline.timelineId)) continue;
      try {
        timelines.push(await this.remindTimeline(timeline, now));
      } catch (error) {
        this.logFailure('reminder_failed', error, timeline.timelineId);
      }
    }
    return { timelines };
  }

  private async remindTimeline(
    timeline: ReminderTimeline,
    now: Date,
  ): Promise<TimelineReminderResult> {
    const started = performance.now();
    const counts: ReminderCounts = {
      recipients: 0,
      queued: 0,
      disabled: 0,
      failed: 0,
    };
    // 1. Claim. A second instance, or a second sweep, inserts nothing and stops here.
    const claimed = await this.store.claimReminder({
      timelineId: timeline.timelineId,
      stepPosition: CLOSE_STEP_POSITION,
      at: wholeSecond(now),
    });
    if (!claimed) return { timelineId: timeline.timelineId, claimed, counts };
    // 2. Then send. From here the marker is written: whatever fails is counted, never retried.
    try {
      const audience = await this.store.findReminderAudience(
        timeline.timelineId,
      );
      const recipients = reminderRecipients(audience.people, audience.results);
      counts.recipients = recipients.length;
      for (const { person, results } of recipients) {
        try {
          const outcome = await this.email.send(
            buildReminderEmail({
              email: person.email,
              firstName: person.firstName,
              timelineId: timeline.timelineId,
              closesAt: timeline.closesAt,
              results,
              appUrl: this.notifications.appUrl,
            }),
          );
          counts[outcome] += 1;
        } catch (error) {
          // `EmailClient.send` never throws (P-13); a defect must not drop the other recipients.
          counts.failed += 1;
          this.logFailure('reminder_send_failed', error, timeline.timelineId);
        }
      }
    } catch (error) {
      this.logFailure('reminder_failed', error, timeline.timelineId);
    }
    // NFR-5: ids and counts only, never an email, a name or a title.
    this.logger.log(
      JSON.stringify({
        event: 'step_close_reminder',
        timeline: timeline.timelineId,
        ...counts,
        duration_ms: Math.round(performance.now() - started),
      }),
    );
    return { timelineId: timeline.timelineId, claimed, counts };
  }

  /** Design 7.3 steps 2 and 3: the keyset walk of one timeline, then its marker and its log line. */
  private async closeTimeline(
    timeline: DueTimeline,
    now: Date,
    stop: () => boolean,
  ): Promise<TimelineCloseResult> {
    const started = performance.now();
    const counts: StepCloseCounts = {
      returned: 0,
      quality_assessed: 0,
      not_finished: 0,
      skipped: 0,
      failed: 0,
    };
    const runId = now.getTime();
    // Assessed field keys by pinned version and type (immutable once published), read once per walk.
    const assessedCache = new Map<string, readonly string[]>();
    let after = 0;
    let reachedEnd = false;
    walk: for (;;) {
      const page = await this.store.findOpenMemberships(
        timeline.timelineId,
        after,
        CLOSE_PAGE_SIZE,
      );
      for (const membership of page) {
        // A shutdown stops the walk at the row in hand: no marker, the rest is the next sweep's.
        if (stop()) break walk;
        // The cursor moves past the row whatever becomes of it: a row that is
        // skipped or fails never stalls the walk (judgment S-2); the next sweep
        // finds it again if it is still open.
        after = membership.membershipId;
        try {
          const result = await this.closeMembership(
            timeline,
            membership,
            now,
            `step-close-${timeline.timelineId}-${runId}`,
            assessedCache,
          );
          // @akili-spec changes/reopen-step-one
          // A reopen committed while the walk ran: stop like a shutdown, with no marker. The rest waits for the new closing moment.
          if (result === 'step_open') break walk;
          counts[result] += 1;
        } catch (error) {
          counts.failed += 1;
          this.logFailure(
            'row_failed',
            error,
            timeline.timelineId,
            membership.membershipId,
          );
        }
      }
      // A short page is the last one: the walk reached its end.
      if (page.length < CLOSE_PAGE_SIZE) {
        reachedEnd = true;
        break;
      }
    }
    let marker: CloseMarkerOutcome = 'not_reached';
    if (reachedEnd) {
      try {
        // INSERT IGNORE on the UNIQUE (design 7.3 step 3): the first full close keeps its counts, a later sweep only logs.
        marker = (await this.store.recordClose({
          timelineId: timeline.timelineId,
          stepPosition: CLOSE_STEP_POSITION,
          counts: { ...counts },
          at: wholeSecond(now),
        }))
          ? 'recorded'
          : 'existing';
      } catch (error) {
        marker = 'failed';
        this.logFailure('marker_failed', error, timeline.timelineId);
      }
    }
    // NFR-5: ids and counts only, never a title, an email or a field value.
    this.logger.log(
      JSON.stringify({
        event: 'step_close',
        timeline: timeline.timelineId,
        ...counts,
        marker,
        duration_ms: Math.round(performance.now() - started),
      }),
    );
    return { timelineId: timeline.timelineId, counts, marker };
  }

  /**
   * One membership in its own transaction (design 7.3 step 2). Lock order: the
   * timeline `FOR SHARE`, the assessment row `FOR UPDATE`, the membership row
   * `FOR UPDATE`. Everything is read again under those locks.
   */
  private async closeMembership(
    timeline: DueTimeline,
    membership: OpenMembership,
    at: Date,
    requestId: string,
    assessedCache: Map<string, readonly string[]>,
  ): Promise<CloseResult> {
    // Outside the transaction: the published version a pinned assessment holds never changes, and the cycle's latest is what a result nobody opened reads (F-012).
    const assessed = await this.assessedKeys(
      timeline,
      membership,
      assessedCache,
    );
    try {
      return await this.unitOfWork.run(async ({ assessments, closing }) => {
        const steps = await assessments.lockTimelineShared(timeline.timelineId);
        if (steps === null) return 'skipped';
        // @akili-spec changes/reopen-step-one
        // Judged again under the share lock: a reopen takes the timeline FOR UPDATE, so step 1 cannot reopen until this transaction ends (P-4, DD-13).
        const stepOne = steps.find(
          (step) =>
            step.position === CLOSE_STEP_POSITION &&
            step.audience === 'assessors',
        );
        if (
          stepOne === undefined ||
          compareMinutes(nowInRome(at), stepOne.closesAt) <= 0
        ) {
          return 'step_open';
        }
        let locked =
          membership.assessment === null
            ? undefined
            : await assessments.lockAssessment(
                membership.membershipId,
                CLOSE_STEP_POSITION,
              );
        const row = await closing.lockMembership(membership.membershipId);
        // Judged again under the lock: the page is a moment old.
        if (
          row === undefined ||
          row.status !== 'pending' ||
          row.ended ||
          row.entryRound !== 1 ||
          row.unfinished
        ) {
          return 'skipped';
        }
        if (membership.assessment === null) {
          // Opened since the page was read: its pinned version is the assessment's, which the next sweep reads.
          locked = await assessments.lockAssessment(
            membership.membershipId,
            CLOSE_STEP_POSITION,
          );
          if (locked !== undefined) return 'skipped';
        } else if (locked === undefined || locked.status !== 'pending') {
          // FR-7 "ended before": an assessment that is not pending is left alone.
          return 'skipped';
        }
        const validations =
          locked === undefined
            ? new Map<string, boolean>()
            : new Map(
                (await assessments.findValidations(locked.id)).map((v) => [
                  v.fieldKey,
                  v.validated,
                ]),
              );
        const live =
          locked === undefined
            ? []
            : await assessments.findLiveCommentedFieldKeys(locked.id);
        // A result with no assessment row was never opened: not finished, every Assessed field unreviewed.
        const { outcome, unreviewed } = await endMembershipByOutcome(
          { assessments, closing },
          {
            assessmentId: locked?.id,
            membership,
            validations,
            liveCommentedKeys: live,
            assessedKeys: assessed,
            at,
            requestId,
          },
        );
        if (outcome === 'not_finished') {
          const marked = await closing.markUnfinished(
            membership.membershipId,
            unreviewed,
            wholeSecond(at),
          );
          return marked ? 'not_finished' : 'skipped';
        }
        return outcome;
      });
    } catch (error) {
      // The conditional UPDATE matched nothing: another instance ended it first (NFR-2). Its transaction rolled back whole.
      if (error instanceof AssessmentFinishedError) return 'skipped';
      throw error;
    }
  }

  /** The Assessed fields of the version in force for a membership; see `assessedKeysOf`. */
  private assessedKeys(
    timeline: DueTimeline,
    membership: OpenMembership,
    cache: Map<string, readonly string[]>,
  ): Promise<readonly string[]> {
    return assessedKeysOf(this.fieldConfig, timeline, membership, cache);
  }

  /** NFR-6: the release is sent after the ends commit and is never awaited. */
  private dispatchRelease(): void {
    this.releases
      .dispatch()
      .then((result) => {
        // Design 7.3 "Release refusals", 7.9: every refusal lands at the close, so it is counted here. Counts only (NFR-5).
        this.logger.log(
          `step_close_releases attempted=${result.attempted} sent=${result.sent} refused=${result.refused} stillPending=${result.stillPending}`,
        );
      })
      .catch((error: unknown) => {
        this.logger.error(
          `assessment_release_dispatch_failed ${error instanceof Error ? error.name : 'error'}`,
        );
      });
  }

  /** A fixed word, ids and the error's class: never its message (NFR-5). */
  private logFailure(
    outcome: string,
    error: unknown,
    timelineId: number,
    membershipId?: number,
  ): void {
    this.logger.warn(
      JSON.stringify({
        event: 'step_close',
        outcome,
        timeline: timelineId,
        ...(membershipId === undefined ? {} : { membershipId }),
        kind: error instanceof Error ? error.name : 'error',
      }),
    );
  }
}
