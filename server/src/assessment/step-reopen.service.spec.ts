// @akili-spec changes/reopen-step-one
import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CycleClosedError,
  TimelineNotFoundError,
  TimelineValidationError,
  TimelineVersionStaleError,
} from '../admin-config/admin-config.errors.js';
import type { AdminConfigContext } from '../admin-config/admin-config.context.js';
import { nowInRome, type RomeMinute } from '../admin-config/rome-date.js';
import { viewTimeline } from '../admin-config/timelines/timeline-view.js';
import {
  InMemoryAssessmentWorld,
  defaultFakeSteps,
  type FakeAssessment,
  type FakeMembership,
} from '../../test/support/in-memory-assessment.js';
import {
  InMemoryReopenState,
  InMemoryStepReopenStore,
  InMemoryStepReopenUnitOfWork,
  InMemoryStepReopenWriteStore,
} from '../../test/support/in-memory-step-reopen.js';
import {
  ReopenRefusedError,
  StepReopenService,
  type ReopenRequest,
} from './step-reopen.service.js';
import {
  REOPEN_BATCH_SIZE,
  type StepReopenRepositories,
  type StepReopenUnitOfWork,
} from './step-reopen.store.js';

// The step-1 reopen on fakes (T-4; design 5 *Rows written*, 7 *StepReopenService*,
// *Selection*, *Guarded un-end*, *Releases*; FR-2, FR-3, FR-4, FR-5, FR-7, FR-8,
// FR-9; NFR-1). The fake keeps the semantics of the Drizzle adapters: the
// candidate read is the SQL one, the un-end is conditional on the active key,
// and every write goes through the transaction's undo log, so a throw in the
// middle puts back what the transaction wrote. Expected values are the FR-2 and
// FR-3 numbers, written out.
//
// The timeline: step 1 closed on 20 March 2026 at 23:59 Rome (CET, UTC+1), so
// its closing minute ends at 22:59:59Z. "Now" is 21 March, 10:00 Rome. Step 2
// opens on 25 March, so a reopen to 23 March keeps the order.

const NOW = new Date('2026-03-21T09:00:00Z');
const OLD_CLOSE = '2026-03-20T23:59' as RomeMinute;
const NEW_CLOSE = '2026-03-23T23:59';
/** Rome 09:00 on 21 March: a later minute than the close. */
const AFTER_CLOSE = new Date('2026-03-21T08:00:00Z');
/** Rome 23:59:30 on 20 March: still inside the closing minute. */
const IN_CLOSING_MINUTE = new Date('2026-03-20T22:59:30Z');
const SAVED_AT = new Date('2026-03-21T09:00:00Z');
const ACTOR = 9;

function steps() {
  const base = defaultFakeSteps();
  return [
    {
      ...base[0]!,
      opensAt: '2026-03-01T00:00' as RomeMinute,
      closesAt: OLD_CLOSE,
    },
    {
      ...base[1]!,
      opensAt: '2026-03-25T00:00' as RomeMinute,
      closesAt: '2026-04-05T23:59' as RomeMinute,
    },
    {
      ...base[2]!,
      opensAt: '2026-04-06T00:00' as RomeMinute,
      closesAt: '2026-04-30T23:59' as RomeMinute,
    },
  ];
}

const ctx = (): AdminConfigContext => ({
  actorId: ACTOR,
  requestId: 'req-reopen-1',
  idempotency: {
    reservation: { actorId: ACTOR, key: 'key-1', ownerToken: 'owner-1' },
    outcome: 'none',
  },
});

const request = (over: Partial<ReopenRequest> = {}): ReopenRequest => ({
  version: 1,
  closesAt: NEW_CLOSE,
  ...over,
});

class Fixture {
  readonly world = new InMemoryAssessmentWorld();
  readonly state = new InMemoryReopenState();
  /** Memberships by result code, for the assertions. */
  readonly byCode = new Map<number, FakeMembership>();

  constructor() {
    this.world.timelines.push({
      id: 1,
      cycleId: 1,
      name: 'T1',
      kind: 'official',
      steps: steps(),
    });
    // The close marker and the reminder marker of step 1.
    this.state.jobs.push(
      { timelineId: 1, stepPosition: 1, job: 'close' },
      { timelineId: 1, stepPosition: 1, job: 'reminder' },
    );
  }

  /** One round-1 membership of timeline 1 with its optional assessment, release and a visible comment. */
  add(spec: {
    id: number;
    timelineId?: number;
    status?: FakeMembership['status'];
    ended?: 'returned' | 'released_qaed';
    marked?: boolean;
    /** Moved early to step 2 (`moved_to_step_two_at` set, P-24). */
    movedEarly?: boolean;
    assessment?: {
      status: FakeAssessment['status'];
      by: 'system' | 'admin' | 'person';
      finishedAt?: Date;
    };
    release?: {
      outcome: 'qaed' | 'not_qaed';
      status: 'pending' | 'sent' | 'refused';
    };
    comment?: boolean;
    resultCode?: number;
  }): FakeMembership {
    const code = spec.resultCode ?? spec.id;
    const membership: FakeMembership = {
      id: spec.id,
      timelineId: spec.timelineId ?? 1,
      resultCode: code,
      resultId: 50_000 + code,
      phaseYear: 2026,
      title: `Result ${code}`,
      programId: 3,
      resultTypeKey: 'policy_change',
      status: spec.status ?? 'pending',
      ended: spec.ended !== undefined,
      endReason: spec.ended ?? null,
      reportingState: spec.ended === 'returned' ? 'not_submitted' : null,
      roundOneUnfinishedAt: spec.marked
        ? new Date('2026-03-21T00:00:00Z')
        : null,
      roundOneUnreviewedKeys: spec.marked ? ['f.a', 'f.b'] : null,
      ...(spec.movedEarly === true
        ? { movedToStepTwoAt: new Date('2026-03-20T00:00:00Z') }
        : {}),
    };
    this.world.memberships.push(membership);
    if (!this.byCode.has(code)) this.byCode.set(code, membership);
    if (spec.assessment !== undefined) {
      const finishedAt =
        spec.assessment.finishedAt ?? new Date('2026-03-21T00:00:00Z');
      const assessment: FakeAssessment = {
        id: 1000 + spec.id,
        membershipId: spec.id,
        stepPosition: 1,
        status: spec.assessment.status,
        finishedAt: spec.assessment.status === 'pending' ? null : finishedAt,
        finishedBy:
          spec.assessment.status === 'pending' ||
          spec.assessment.by === 'system'
            ? null
            : 5,
        endedBySystem:
          spec.assessment.status !== 'pending' &&
          spec.assessment.by === 'system',
        finishedAsAdmin:
          spec.assessment.status !== 'pending' &&
          spec.assessment.by === 'admin',
        fieldConfigVersion: 1,
      };
      this.world.assessments.push(assessment);
      // A validation, a sign-off row and a body of work that a reopen must not touch.
      this.world.validations.push({
        assessmentId: assessment.id,
        fieldKey: 'f.a',
        validated: true,
      });
      this.world.reviewers.push({
        assessmentId: assessment.id,
        userId: 5,
        asAdmin: false,
        firstAt: new Date('2026-03-10T00:00:00Z'),
        lastAt: new Date('2026-03-11T00:00:00Z'),
        lastChangeAt: new Date('2026-03-11T00:00:00Z'),
        signedAt: new Date('2026-03-11T00:00:00Z'),
      });
      if (spec.release !== undefined) {
        this.world.releases.push({
          assessmentId: assessment.id,
          timelineResultId: spec.id,
          resultId: membership.resultId!,
          phaseYear: 2026,
          outcome: spec.release.outcome,
          at: new Date('2026-03-21T00:00:05Z'),
          status: spec.release.status,
        });
      }
      if (spec.comment !== false) {
        this.world.comments.push({
          assessmentId: assessment.id,
          authorId: 5,
          state: 'open',
          id: 7000 + spec.id,
          fieldKey: 'f.a',
          body: `Comment ${spec.id}`,
          visibleToProgramAt: new Date('2026-03-21T00:00:06Z'),
        });
      }
    }
    return membership;
  }

  assessmentOf(code: number) {
    return this.world.assessments.find(
      (a) => a.membershipId === this.byCode.get(code)!.id,
    )!;
  }

  releaseOf(code: number) {
    return this.world.releases.find(
      (r) => r.assessmentId === this.assessmentOf(code).id,
    )!;
  }

  commentOf(code: number) {
    return this.world.comments.find(
      (c) => c.assessmentId === this.assessmentOf(code).id,
    )!;
  }

  /** 120 results go back: 80 sent `not_qaed`, 30 with a release that was not sent, 10 not finished. Plus the five that stay. */
  buildTheCloseOfTimelineOne(): void {
    // 80 `returned`, release sent `not_qaed`: the membership ended `returned`.
    for (let id = 1; id <= 80; id++) {
      this.add({
        id,
        ended: 'returned',
        assessment: { status: 'returned', by: 'system' },
        release: { outcome: 'not_qaed', status: 'sent' },
      });
    }
    // 30 whose release was not sent: 20 `not_qaed` pending, 6 `qaed` pending, 3 refused, 1 Admin end after the close.
    for (let id = 101; id <= 120; id++) {
      this.add({
        id,
        assessment: { status: 'returned', by: 'system' },
        release: { outcome: 'not_qaed', status: 'pending' },
      });
    }
    for (let id = 121; id <= 126; id++) {
      this.add({
        id,
        assessment: { status: 'quality_assessed', by: 'system' },
        release: { outcome: 'qaed', status: 'pending' },
      });
    }
    for (let id = 127; id <= 129; id++) {
      this.add({
        id,
        assessment: { status: 'returned', by: 'system' },
        release: { outcome: 'not_qaed', status: 'refused' },
      });
    }
    this.add({
      id: 130,
      assessment: { status: 'returned', by: 'admin', finishedAt: AFTER_CLOSE },
      release: { outcome: 'not_qaed', status: 'pending' },
    });
    // 10 not finished: six opened (a pending assessment), four never opened.
    for (let id = 201; id <= 206; id++) {
      this.add({
        id,
        marked: true,
        assessment: { status: 'pending', by: 'system' },
      });
    }
    for (let id = 207; id <= 210; id++) this.add({ id, marked: true });
    // Stay as they are.
    // 301: Quality Assessed, its `qaed` release sent.
    this.add({
      id: 301,
      ended: 'released_qaed',
      assessment: { status: 'quality_assessed', by: 'system' },
      release: { outcome: 'qaed', status: 'sent' },
    });
    // 302: returned and released, but active in another timeline of the cycle (membership 900, timeline 2).
    this.add({
      id: 302,
      ended: 'returned',
      assessment: { status: 'returned', by: 'system' },
      release: { outcome: 'not_qaed', status: 'sent' },
    });
    // 303: a KP released at load (no assessment, not in QA).
    this.add({ id: 303, status: 'not_in_qa', ended: 'released_qaed' });
    // 304: an Admin end inside the closing minute; 305: a person's first Finish (not Admin).
    this.add({
      id: 304,
      assessment: {
        status: 'returned',
        by: 'admin',
        finishedAt: IN_CLOSING_MINUTE,
      },
    });
    this.add({
      id: 305,
      assessment: {
        status: 'returned',
        by: 'person',
        finishedAt: IN_CLOSING_MINUTE,
      },
    });
    // Timeline 2 of the same cycle: 900 holds result 302 active; 950 is a closed result of its own with visible comments.
    this.world.timelines.push({
      id: 2,
      cycleId: 1,
      name: 'T2',
      kind: 'additional',
      steps: steps(),
    });
    this.add({ id: 900, timelineId: 2, resultCode: 302 });
    this.add({
      id: 950,
      timelineId: 2,
      assessment: { status: 'returned', by: 'system' },
      release: { outcome: 'not_qaed', status: 'pending' },
    });
  }

  /** Everything the reopen may write, deep-copied, to compare before and after. */
  snapshot() {
    const copy = <T>(value: T): T => structuredClone(value);
    return {
      memberships: copy(this.world.memberships),
      assessments: copy(this.world.assessments),
      comments: copy(this.world.comments),
      validations: copy(this.world.validations),
      reviewers: copy(this.world.reviewers),
      releases: copy(this.world.releases),
      audits: copy(this.world.audits),
      marks: copy(this.world.marks),
      timelines: copy(this.world.timelines),
      versions: [...this.state.versions],
      jobs: copy(this.state.jobs),
      reopens: copy(this.state.reopens),
      relocks: copy(this.state.relocks),
      timelineAudits: copy(this.state.timelineAudits),
    };
  }

  service(unitOfWork?: StepReopenUnitOfWork): StepReopenService {
    return new StepReopenService(
      new InMemoryStepReopenStore(this.world, this.state),
      unitOfWork ?? new InMemoryStepReopenUnitOfWork(this.world, this.state),
      () => NOW,
    );
  }
}

describe('the reopen of a timeline closed with 120 results (FR-3, FR-4, FR-5, FR-7, FR-8)', () => {
  let fixture: Fixture;
  let before: ReturnType<Fixture['snapshot']>;
  let outcome: Awaited<ReturnType<StepReopenService['reopen']>>;
  let logged: string[];

  beforeEach(async () => {
    logged = [];
    vi.spyOn(Logger.prototype, 'log').mockImplementation((message: unknown) => {
      logged.push(String(message));
    });
    fixture = new Fixture();
    fixture.buildTheCloseOfTimelineOne();
    before = fixture.snapshot();
    outcome = await fixture.service().reopen(ctx(), 1, request());
  });

  afterEach(() => vi.restoreAllMocks());

  it('answers the counts of save time: 120 back, 10 not finished, 30 cancelled, 80 re-locks, 1 kept Quality Assessed, 1 active elsewhere', () => {
    expect(outcome.counts).toEqual({
      back: 120,
      notFinished: 10,
      cancelled: 30,
      relockQueued: 80,
      keptQaed: 1,
      activeElsewhere: 1,
    });
    expect(outcome.version).toBe(2);
  });

  it('Returned result: a sent not_qaed result is un-ended, its assessment is pending with every column of the CHECK reset', () => {
    const membership = fixture.byCode.get(1)!;
    expect(membership.ended).toBe(false);
    expect(membership.endReason).toBeNull();
    expect(membership.reportingState).toBeNull();
    expect(membership.roundOneUnfinishedAt).toBeNull();
    expect(fixture.assessmentOf(1)).toMatchObject({
      status: 'pending',
      finishedAt: null,
      finishedBy: null,
      endedBySystem: false,
      finishedAsAdmin: false,
    });
  });

  it('Returned result: its comments are hidden from the program, and nothing else about them or the validations changed', () => {
    const comment = fixture.commentOf(1);
    expect(comment.visibleToProgramAt).toBeNull();
    const untouched = before.comments.find((c) => c.id === comment.id)!;
    expect({ ...comment, visibleToProgramAt: null }).toEqual({
      ...untouched,
      visibleToProgramAt: null,
    });
    // Every comment of a result that went back is hidden: the 116 that have an assessment.
    const hidden = fixture.world.comments.filter(
      (c) => c.visibleToProgramAt === null,
    );
    expect(hidden).toHaveLength(116);
    // The five that stay (kept Quality Assessed, active elsewhere, the closing-minute Admin end, the person's first Finish, the second timeline's) stay visible.
    expect(
      fixture.world.comments
        .filter((c) => c.visibleToProgramAt !== null)
        .map((c) => c.assessmentId)
        .sort((x, y) => x - y),
    ).toEqual([1301, 1302, 1304, 1305, 1950]);
    // No validation and no sign-off was touched (Q-4).
    expect(fixture.world.validations).toEqual(before.validations);
    expect(fixture.world.reviewers).toEqual(before.reviewers);
  });

  it('FR-5, FR-7: a sent not_qaed release gets superseded_at and the reopen id, and one pending re-lock row is queued for it', () => {
    const release = fixture.releaseOf(1);
    expect(release.status).toBe('sent');
    expect(release.supersededAt).toEqual(SAVED_AT);
    expect(release.reopenId).toBe(outcome.reopenId);
    expect(fixture.state.relocks).toHaveLength(80);
    expect(fixture.state.relocks[0]).toEqual({
      reopenId: outcome.reopenId,
      timelineResultId: 1,
      resultId: 50_001,
      phaseYear: 2026,
      at: SAVED_AT,
      status: 'pending',
    });
    expect(
      fixture.state.relocks
        .map((r) => r.timelineResultId)
        .sort((x, y) => x - y),
    ).toEqual(Array.from({ length: 80 }, (_, i) => i + 1));
  });

  it('FR-4: a pending or refused release is cancelled with the reopen id, its membership was never ended, and no re-lock is queued', () => {
    for (const code of [101, 121, 127]) {
      const release = fixture.releaseOf(code);
      expect(release.status).toBe('cancelled');
      expect(release.reopenId).toBe(outcome.reopenId);
      expect(release.supersededAt ?? null).toBeNull();
      expect(fixture.assessmentOf(code).status).toBe('pending');
      expect(fixture.byCode.get(code)!.ended).toBe(false);
      expect(
        fixture.state.relocks.some((r) => r.timelineResultId === code),
      ).toBe(false);
    }
    // 30 in all; the pending release of the second timeline is not one of them.
    expect(
      fixture.world.releases.filter((r) => r.status === 'cancelled'),
    ).toHaveLength(30);
    expect(fixture.releaseOf(950).status).toBe('pending');
  });

  it('Admin ended after the close: the Admin end goes back like the others, finished_as_admin reset', () => {
    expect(fixture.assessmentOf(130)).toMatchObject({
      status: 'pending',
      finishedAsAdmin: false,
      finishedBy: null,
      finishedAt: null,
    });
    expect(fixture.releaseOf(130).status).toBe('cancelled');
  });

  it('Not finished: the mark and the unreviewed keys are cleared, the opened ones stay pending, and no release or re-lock is written', () => {
    for (let code = 201; code <= 210; code++) {
      const membership = fixture.byCode.get(code)!;
      expect(membership.roundOneUnfinishedAt).toBeNull();
      expect(membership.roundOneUnreviewedKeys).toBeNull();
      expect(membership.ended).toBe(false);
      expect(
        fixture.state.relocks.some((r) => r.timelineResultId === code),
      ).toBe(false);
    }
    expect(fixture.assessmentOf(201).status).toBe('pending');
    expect(
      fixture.world.releases.filter(
        (r) => r.assessmentId >= 1201 && r.assessmentId <= 1210,
      ),
    ).toEqual([]);
  });

  it('Quality Assessed already in Reporting: a quality_assessed end whose qaed release was sent stays ended, with its release, comment and assessment untouched', () => {
    expect(fixture.byCode.get(301)).toEqual(
      before.memberships.find((m) => m.id === 301),
    );
    expect(fixture.assessmentOf(301)).toEqual(
      before.assessments.find((a) => a.membershipId === 301),
    );
    expect(fixture.releaseOf(301)).toEqual(
      before.releases.find((r) => r.assessmentId === 1301),
    );
    expect(fixture.commentOf(301).visibleToProgramAt).not.toBeNull();
  });

  it('Active in another timeline: the result stays ended and released in both timelines, is counted, and the reopen did not fail', () => {
    expect(fixture.byCode.get(302)).toEqual(
      before.memberships.find((m) => m.id === 302),
    );
    expect(fixture.assessmentOf(302).status).toBe('returned');
    expect(fixture.releaseOf(302).supersededAt ?? null).toBeNull();
    expect(fixture.commentOf(302).visibleToProgramAt).not.toBeNull();
    expect(fixture.state.relocks.some((r) => r.timelineResultId === 302)).toBe(
      false,
    );
    expect(fixture.world.audits.some((a) => a.assessmentId === 1302)).toBe(
      false,
    );
    expect(fixture.world.memberships.find((m) => m.id === 900)).toEqual(
      before.memberships.find((m) => m.id === 900),
    );
  });

  it('Not step-1 ends: a KP, an Admin end in the closing minute and a person first-Finish keep their state and queue no intake', () => {
    for (const code of [303, 304, 305]) {
      expect(fixture.byCode.get(code)).toEqual(
        before.memberships.find((m) => m.id === code),
      );
      expect(
        fixture.state.relocks.some((r) => r.timelineResultId === code),
      ).toBe(false);
    }
    expect(fixture.assessmentOf(304).status).toBe('returned');
    expect(fixture.assessmentOf(305).status).toBe('returned');
    expect(fixture.commentOf(304).visibleToProgramAt).not.toBeNull();
    expect(fixture.commentOf(305).visibleToProgramAt).not.toBeNull();
    expect(fixture.releaseOf(302)).toBeDefined();
  });

  it('hides only the comments of the results that went back: the second timeline keeps its comment visible', () => {
    expect(fixture.commentOf(950).visibleToProgramAt).not.toBeNull();
    expect(fixture.releaseOf(950)).toEqual(
      before.releases.find((r) => r.assessmentId === 1950),
    );
    expect(fixture.assessmentOf(950)).toEqual(
      before.assessments.find((a) => a.membershipId === 950),
    );
  });

  it('FR-7: the close marker is deleted, the reminder marker stays', () => {
    expect(fixture.state.jobs).toEqual([
      { timelineId: 1, stepPosition: 1, job: 'reminder' },
    ]);
  });

  it('writes the new close and the version, and leaves step 2 as it was', () => {
    const [one, two, three] = fixture.world.timelines[0]!.steps;
    expect(one!.closesAt).toBe(NEW_CLOSE);
    expect(one!.opensAt).toBe('2026-03-01T00:00');
    expect(two).toEqual(before.timelines[0]!.steps[1]);
    expect(three).toEqual(before.timelines[0]!.steps[2]);
    expect(fixture.state.versionOf(1)).toBe(2);
    // The second timeline was not touched.
    expect(fixture.world.timelines[1]).toEqual(before.timelines[1]);
  });

  it('FR-8: records the reopen with the old and new dates, the counts and the actor, one timeline audit row and one assessment audit row per result moved back', () => {
    expect(fixture.state.reopens).toHaveLength(1);
    expect(fixture.state.reopens[0]).toMatchObject({
      id: outcome.reopenId,
      timelineId: 1,
      actorId: ACTOR,
      oldClosesAt: OLD_CLOSE,
      newClosesAt: NEW_CLOSE,
      oldStep2OpensAt: '2026-03-25T00:00',
      newStep2OpensAt: '2026-03-25T00:00',
      counts: outcome.counts,
      requestId: 'req-reopen-1',
    });
    expect(fixture.state.timelineAudits).toHaveLength(1);
    expect(fixture.state.timelineAudits[0]).toMatchObject({
      timelineId: 1,
      actorId: ACTOR,
      requestId: 'req-reopen-1',
      changes: {
        'steps[0].closesAt': { before: OLD_CLOSE, after: NEW_CLOSE },
        counts: { before: null, after: outcome.counts },
      },
    });
    const audits = fixture.world.audits.filter((a) => a.action === 'reopen');
    // 80 + 30 moved back with an assessment, plus 6 not-finished that were opened; the four never opened have none.
    expect(audits).toHaveLength(116);
    expect(audits[0]).toEqual({
      assessmentId: 1001,
      actorId: ACTOR,
      action: 'reopen',
      fieldKeys: null,
      commentId: null,
      requestId: 'req-reopen-1',
      at: SAVED_AT,
    });
  });

  it('marks the idempotency key executed inside the transaction, against the reopen id', () => {
    expect(fixture.world.marks).toEqual([
      { key: 'key-1', targetId: outcome.reopenId },
    ]);
  });

  it('logs one line with ids and counts only (NFR-5)', () => {
    const line = JSON.parse(
      logged.find((entry) => entry.includes('step_reopen'))!,
    ) as Record<string, unknown>;
    expect(line).toMatchObject({
      event: 'step_reopen',
      timeline: 1,
      back: 120,
      relockQueued: 80,
    });
    expect(Object.keys(line).sort()).toEqual(
      [
        'event',
        'timeline',
        'back',
        'notFinished',
        'cancelled',
        'relockQueued',
        'keptQaed',
        'activeElsewhere',
        'duration_ms',
      ].sort(),
    );
  });

  it('takes the locks in the order of the close and the ack: cycle, timeline, dates, reopen row, assessments, then the writes', () => {
    const log = fixture.world.writeLog
      .filter((entry) => entry.startsWith('reopen:'))
      .filter((entry) => !entry.includes(':lockAssessments:'));
    const first = (name: string) => log.indexOf(`reopen:${name}`);
    expect(log.slice(0, 5)).toEqual([
      'reopen:lockCycleShared',
      'reopen:lockTimeline',
      'reopen:updateDates',
      'reopen:insertReopen',
      'reopen:lockAssessments',
    ]);
    expect(first('lockAssessments')).toBeLessThan(first('unendMembership'));
    expect(log.at(-1)).toBe('reopen:deleteCloseMarker');
    expect(first('insertTimelineAudit')).toBeLessThan(
      first('deleteCloseMarker'),
    );
  });
});

describe('the preview and the numbers that changed (FR-2)', () => {
  it('the preview says what the reopen then saves, and writes nothing', async () => {
    const fixture = new Fixture();
    fixture.buildTheCloseOfTimelineOne();
    const before = fixture.snapshot();
    const service = fixture.service();

    const preview = await service.preview(1);

    expect(preview).toEqual({
      eligible: true,
      counts: {
        back: 120,
        notFinished: 10,
        cancelled: 30,
        relockQueued: 80,
        keptQaed: 1,
        activeElsewhere: 1,
      },
      timelineVersion: 1,
    });
    expect(fixture.snapshot()).toEqual(before);
    expect(fixture.world.transactions).toBe(0);
  });

  // @akili-spec changes/reopen-step-one P-24
  it('P-24: results moved early to step 2 fall in no bucket that moves back, and the reopen leaves them as they are', async () => {
    const fixture = new Fixture();
    fixture.add({
      id: 1,
      movedEarly: true,
      ended: 'returned',
      assessment: { status: 'returned', by: 'system' },
      release: { outcome: 'not_qaed', status: 'sent' },
    });
    fixture.add({
      id: 2,
      movedEarly: true,
      assessment: { status: 'quality_assessed', by: 'system' },
      release: { outcome: 'qaed', status: 'pending' },
    });
    fixture.add({
      id: 3,
      assessment: { status: 'returned', by: 'system' },
      release: { outcome: 'not_qaed', status: 'pending' },
    });
    const before = fixture.snapshot();
    const service = fixture.service();

    const preview = await service.preview(1);

    expect(preview).toEqual({
      eligible: true,
      counts: {
        back: 1,
        notFinished: 0,
        cancelled: 1,
        relockQueued: 0,
        keptQaed: 0,
        activeElsewhere: 0,
      },
      timelineVersion: 1,
    });
    expect(fixture.snapshot()).toEqual(before);

    await service.reopen(ctx(), 1, request());

    for (const code of [1, 2]) {
      expect(fixture.byCode.get(code)).toEqual(
        before.memberships.find((m) => m.id === code),
      );
      expect(fixture.assessmentOf(code)).toEqual(
        before.assessments.find((a) => a.membershipId === code),
      );
    }
    // The moved result's pending `qaed` release is not cancelled either.
    expect(fixture.releaseOf(2).status).toBe('pending');
  });

  it('Numbers changed: 5 releases sent after the preview are 85 re-locks and 25 cancelled at save time', async () => {
    const fixture = new Fixture();
    fixture.buildTheCloseOfTimelineOne();
    const service = fixture.service();
    const preview = await service.preview(1);
    expect(preview.eligible && preview.counts.cancelled).toBe(30);

    // Five `not_qaed` releases are acknowledged before the Admin confirms: the release is sent and the membership ends `returned`.
    for (const code of [101, 102, 103, 104, 105]) {
      fixture.releaseOf(code).status = 'sent';
      const membership = fixture.byCode.get(code)!;
      membership.ended = true;
      membership.endReason = 'returned';
    }

    const outcome = await service.reopen(ctx(), 1, request());

    expect(outcome.counts).toMatchObject({
      back: 120,
      cancelled: 25,
      relockQueued: 85,
    });
    expect(fixture.state.relocks).toHaveLength(85);
    expect(fixture.state.reopens[0]!.counts).toEqual(outcome.counts);
  });

  it('a timeline with no step 1 reads as not closed, with zero counts', async () => {
    const fixture = new Fixture();
    fixture.world.timelines[0]!.steps = [];
    await expect(fixture.service().preview(1)).resolves.toMatchObject({
      eligible: false,
      reason: 'REOPEN_NOT_CLOSED',
      counts: { back: 0 },
    });
  });

  it('an unknown timeline is a TimelineNotFoundError', async () => {
    const fixture = new Fixture();
    await expect(fixture.service().preview(99)).rejects.toBeInstanceOf(
      TimelineNotFoundError,
    );
    await expect(
      fixture.service().reopen(ctx(), 99, request()),
    ).rejects.toBeInstanceOf(TimelineNotFoundError);
  });
});

describe('Close a minute ago (FR-4)', () => {
  it('cancels 30 unsent releases, queues no intake, and the results never left In QA', async () => {
    const fixture = new Fixture();
    for (let id = 1; id <= 30; id++) {
      fixture.add({
        id,
        assessment: { status: 'returned', by: 'system' },
        release: { outcome: 'not_qaed', status: 'pending' },
      });
    }

    const outcome = await fixture.service().reopen(ctx(), 1, request());

    expect(outcome.counts).toEqual({
      back: 30,
      notFinished: 0,
      cancelled: 30,
      relockQueued: 0,
      keptQaed: 0,
      activeElsewhere: 0,
    });
    expect(fixture.world.releases.map((r) => r.status)).toEqual(
      Array.from({ length: 30 }, () => 'cancelled'),
    );
    expect(fixture.state.relocks).toEqual([]);
  });
});

describe('A late ack that never landed (design 7, option A-prime)', () => {
  it('queues a pending re-lock for every cancelled release that was already attempted, none for a refused or a never-attempted one', async () => {
    const fixture = new Fixture();
    const kinds: Array<
      [number, 'qaed' | 'not_qaed', 'pending' | 'refused', number]
    > = [
      [1, 'not_qaed', 'pending', 2],
      [2, 'qaed', 'pending', 1],
      [3, 'not_qaed', 'pending', 0],
      [4, 'not_qaed', 'refused', 3],
    ];
    for (const [id, outcome, status, attempts] of kinds) {
      fixture.add({
        id,
        assessment: {
          status: outcome === 'qaed' ? 'quality_assessed' : 'returned',
          by: 'system',
        },
        release: { outcome, status },
      });
      fixture.world.metaOf(fixture.releaseOf(id)).attempts = attempts;
    }

    const outcome = await fixture.service().reopen(ctx(), 1, request());

    expect(outcome.counts).toMatchObject({ cancelled: 4, relockQueued: 2 });
    expect(fixture.world.releases.map((r) => r.status)).toEqual([
      'cancelled',
      'cancelled',
      'cancelled',
      'cancelled',
    ]);
    expect(
      fixture.state.relocks.map((r) => [
        r.reopenId,
        r.timelineResultId,
        r.status,
      ]),
    ).toEqual([
      [outcome.reopenId, 1, 'pending'],
      [outcome.reopenId, 2, 'pending'],
    ]);
  });
});

/** A unit of work where `commit` lands right after the transaction's candidate read: the release claim takes no timeline or assessment lock, so it can commit there. */
function withCommitAfterCandidateRead(
  fixture: Fixture,
  commit: () => void,
): StepReopenUnitOfWork {
  const inner = new InMemoryStepReopenUnitOfWork(fixture.world, fixture.state);
  return {
    run: (work) =>
      inner.run((repositories) => {
        const tx = repositories.reopen;
        const read = tx.findCandidates.bind(tx);
        tx.findCandidates = async (timelineId) => {
          const rows = await read(timelineId);
          commit();
          return rows;
        };
        return work(repositories);
      }),
  };
}

describe('The release is decided under its lock (design 7, option A-prime; FR-4 Release in flight)', () => {
  it.each([
    ['a claim commits (attempts 0 to 1)', false],
    // MySQL cannot do this one (the ack waits on the timeline lock the reopen holds); the decision is still taken from the locked row.
    ['a claim and its ack commit (pending to sent)', true],
  ])(
    '%s between the candidate read and the cancel: the result still gets its re-lock and no release stays live',
    async (_name, acked) => {
      const fixture = new Fixture();
      fixture.add({
        id: 1,
        assessment: { status: 'returned', by: 'system' },
        release: { outcome: 'not_qaed', status: 'pending' },
      });
      const release = fixture.releaseOf(1);
      const commit = () => {
        fixture.world.metaOf(release).attempts = 1;
        if (acked) release.status = 'sent';
      };

      const outcome = await fixture
        .service(withCommitAfterCandidateRead(fixture, commit))
        .reopen(ctx(), 1, request());

      expect(outcome.counts).toMatchObject({ back: 1, relockQueued: 1 });
      expect(
        fixture.state.relocks.map((r) => [
          r.reopenId,
          r.timelineResultId,
          r.status,
        ]),
      ).toEqual([[outcome.reopenId, 1, 'pending']]);
      expect(
        fixture.world.releases.filter(
          (r) => r.status !== 'cancelled' && (r.supersededAt ?? null) === null,
        ),
      ).toEqual([]);
    },
  );
});

describe('batches of 200', () => {
  it('writes 450 results in three batches, locking the assessments in id order', async () => {
    const fixture = new Fixture();
    for (let id = 1; id <= 450; id++) {
      fixture.add({
        id,
        assessment: { status: 'returned', by: 'system' },
        release: { outcome: 'not_qaed', status: 'pending' },
      });
    }

    const outcome = await fixture.service().reopen(ctx(), 1, request());

    expect(REOPEN_BATCH_SIZE).toBe(200);
    expect(outcome.counts.back).toBe(450);
    const calls = (name: string) =>
      fixture.world.writeLog.filter((e) => e === `reopen:${name}`).length;
    expect(calls('lockAssessments')).toBe(3);
    expect(calls('cancelReleases')).toBe(3);
    expect(calls('resetAssessments')).toBe(3);
    expect(calls('hideComments')).toBe(3);
    expect(calls('insertAudits')).toBe(3);
    expect(
      fixture.world.writeLog.filter((e) =>
        e.startsWith('reopen:lockAssessments:'),
      ),
    ).toEqual([
      'reopen:lockAssessments:200',
      'reopen:lockAssessments:200',
      'reopen:lockAssessments:50',
    ]);
  });
});

describe('the dates, the lock and the refusals (FR-1 as the reopen sees it)', () => {
  const unchanged = async (
    fixture: Fixture,
    work: () => Promise<unknown>,
    error: new (...args: never[]) => Error,
  ) => {
    const before = fixture.snapshot();
    await expect(work()).rejects.toBeInstanceOf(error);
    expect(fixture.snapshot()).toEqual(before);
  };

  it('moves step 2 as well when the request names its opening, and records both', async () => {
    const fixture = new Fixture();
    fixture.add({
      id: 1,
      assessment: { status: 'returned', by: 'system' },
      release: { outcome: 'not_qaed', status: 'pending' },
    });
    await fixture
      .service()
      .reopen(ctx(), 1, request({ step2OpensAt: '2026-03-26T00:00' }));
    const [one, two] = fixture.world.timelines[0]!.steps;
    expect(one!.closesAt).toBe(NEW_CLOSE);
    expect(two!.opensAt).toBe('2026-03-26T00:00');
    expect(fixture.state.reopens[0]).toMatchObject({
      oldStep2OpensAt: '2026-03-25T00:00',
      newStep2OpensAt: '2026-03-26T00:00',
    });
    expect(
      fixture.state.timelineAudits[0]!.changes['steps[1].opensAt'],
    ).toEqual({ before: '2026-03-25T00:00', after: '2026-03-26T00:00' });
  });

  it('refuses a stale version, writing nothing', async () => {
    const fixture = new Fixture();
    fixture.buildTheCloseOfTimelineOne();
    await unchanged(
      fixture,
      () => fixture.service().reopen(ctx(), 1, request({ version: 7 })),
      TimelineVersionStaleError,
    );
  });

  it('refuses a closed cycle, writing nothing', async () => {
    const fixture = new Fixture();
    fixture.buildTheCloseOfTimelineOne();
    fixture.world.timelines[0]!.cycleStatus = 'closed';
    await unchanged(
      fixture,
      () => fixture.service().reopen(ctx(), 1, request()),
      CycleClosedError,
    );
  });

  it('refuses a new close before now, to the minute, with the field issue (BEFORE_TODAY), writing nothing', async () => {
    const fixture = new Fixture();
    fixture.buildTheCloseOfTimelineOne();
    const before = fixture.snapshot();
    const error = await fixture
      .service()
      .reopen(ctx(), 1, request({ closesAt: '2026-03-21T09:59' }))
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TimelineValidationError);
    expect((error as TimelineValidationError).issues).toEqual([
      { field: 'steps[0].closesAt', code: 'BEFORE_TODAY' },
    ]);
    expect(fixture.snapshot()).toEqual(before);
  });

  it('refuses when step 1 is not closed (it is still in progress), writing nothing', async () => {
    const fixture = new Fixture();
    fixture.buildTheCloseOfTimelineOne();
    const steps = fixture.world.timelines[0]!.steps;
    steps[0]!.closesAt = '2026-03-30T23:59' as RomeMinute;
    steps[1]!.opensAt = '2026-04-01T00:00' as RomeMinute;
    const before = fixture.snapshot();
    const error = await fixture
      .service()
      .reopen(ctx(), 1, request())
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ReopenRefusedError);
    expect((error as ReopenRefusedError).code).toBe('REOPEN_NOT_CLOSED');
    expect(fixture.snapshot()).toEqual(before);
  });

  it('refuses when step 2 has closed, naming REOPEN_STEP_TWO_STARTED, writing nothing', async () => {
    const fixture = new Fixture();
    fixture.buildTheCloseOfTimelineOne();
    // T-12: step 2 ran 2 to 15 March 23:59 Rome and has closed (an in-progress step 2 no longer refuses).
    const stepTwo = fixture.world.timelines[0]!.steps[1]!;
    stepTwo.opensAt = '2026-03-02T00:00' as RomeMinute;
    stepTwo.closesAt = '2026-03-15T23:59' as RomeMinute;
    const before = fixture.snapshot();
    const error = await fixture
      .service()
      .reopen(ctx(), 1, request())
      .catch((e: unknown) => e);
    expect((error as ReopenRefusedError).code).toBe('REOPEN_STEP_TWO_STARTED');
    expect(fixture.snapshot()).toEqual(before);
  });

  it('refuses once round 2 started, whether by a round-2 load or by a membership carried to round 2', async () => {
    const byLoad = new Fixture();
    byLoad.buildTheCloseOfTimelineOne();
    byLoad.state.roundTwoLoads.add(1);
    const loadError = await byLoad
      .service()
      .reopen(ctx(), 1, request())
      .catch((e: unknown) => e);
    expect((loadError as ReopenRefusedError).code).toBe(
      'REOPEN_ROUND_TWO_STARTED',
    );

    const byCarry = new Fixture();
    byCarry.buildTheCloseOfTimelineOne();
    byCarry.byCode.get(207)!.ended = true;
    byCarry.byCode.get(207)!.endReason = 'not_finished';
    const before = byCarry.snapshot();
    const carryError = await byCarry
      .service()
      .reopen(ctx(), 1, request())
      .catch((e: unknown) => e);
    expect((carryError as ReopenRefusedError).code).toBe(
      'REOPEN_ROUND_TWO_STARTED',
    );
    expect(byCarry.snapshot()).toEqual(before);
  });

  it('a membership entered in round 2 refuses it too', async () => {
    const fixture = new Fixture();
    fixture.buildTheCloseOfTimelineOne();
    fixture.add({ id: 600, resultCode: 600 }).round = 2;
    const error = await fixture
      .service()
      .reopen(ctx(), 1, request())
      .catch((e: unknown) => e);
    expect((error as ReopenRefusedError).code).toBe('REOPEN_ROUND_TWO_STARTED');
  });
});

// T-12 (Santi, option A, 2026-12-15): step 2 in progress is allowed while no
// science program has responded on the timeline. "Now" is 21 March 10:00 Rome;
// step 2 opened at 00:00 that day, so it is in progress by its real dates.
describe('Step 2 in progress (FR-1, T-12)', () => {
  const NEW_STEP_TWO_OPENING = '2026-03-25T00:00';

  /** Step 2 opened today at 00:00; a result goes back, and one stays Quality Assessed. */
  function stepTwoInProgress(): Fixture {
    const fixture = new Fixture();
    fixture.world.timelines[0]!.steps[1]!.opensAt =
      '2026-03-21T00:00' as RomeMinute;
    fixture.add({
      id: 1,
      ended: 'returned',
      assessment: { status: 'returned', by: 'system' },
      release: { outcome: 'not_qaed', status: 'sent' },
    });
    fixture.add({
      id: 301,
      ended: 'released_qaed',
      assessment: { status: 'quality_assessed', by: 'system' },
      release: { outcome: 'qaed', status: 'sent' },
    });
    return fixture;
  }

  /** A science program answered one comment: an `sp_comment_responses` row. */
  function respond(fixture: Fixture, commentId: number): void {
    fixture.world.spResponses.push({
      id: 3000 + fixture.world.spResponses.length,
      commentId,
      kind: 'accept',
      body: null,
      responderName: 'A Program',
      responderEmail: 'program@example.org',
      programId: 3,
      createdAt: new Date('2026-03-21T08:30:00Z'),
    });
  }

  const stepStates = (fixture: Fixture) =>
    viewTimeline({
      steps: fixture.world.timelines[0]!.steps,
      assignedRoles: [],
      now: nowInRome(NOW),
      hasLoad: true,
    }).stepStates;

  it('is real dates: step 2 reads in_progress before the reopen', () => {
    expect(stepStates(stepTwoInProgress())).toMatchObject({
      1: 'closed',
      2: 'in_progress',
    });
  });

  it('with no program response and a new step-2 opening after the new close: saved, step 2 reads upcoming, the moved-back comments are hidden', async () => {
    const fixture = stepTwoInProgress();
    expect((await fixture.service().preview(1)).eligible).toBe(true);

    const outcome = await fixture
      .service()
      .reopen(ctx(), 1, request({ step2OpensAt: NEW_STEP_TWO_OPENING }));

    expect(outcome.counts).toMatchObject({ back: 1, keptQaed: 1 });
    const [one, two] = fixture.world.timelines[0]!.steps;
    expect(one!.closesAt).toBe(NEW_CLOSE);
    expect(two!.opensAt).toBe(NEW_STEP_TWO_OPENING);
    expect(stepStates(fixture)).toMatchObject({
      1: 'in_progress',
      2: 'upcoming',
    });
    // FR-3 (DD-10): the comment of the result that went back is hidden; the kept one is not.
    expect(fixture.commentOf(1).visibleToProgramAt).toBeNull();
    expect(fixture.commentOf(301).visibleToProgramAt).not.toBeNull();
  });

  it('without step2OpensAt the existing overlap rule refuses: OVERLAPS_PREVIOUS_STEP on steps[1].opensAt, nothing written', async () => {
    const fixture = stepTwoInProgress();
    const before = fixture.snapshot();

    const error = await fixture
      .service()
      .reopen(ctx(), 1, request())
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(TimelineValidationError);
    expect((error as TimelineValidationError).issues).toEqual([
      { field: 'steps[1].opensAt', code: 'OVERLAPS_PREVIOUS_STEP' },
    ]);
    expect(fixture.snapshot()).toEqual(before);
  });

  it('a program response refuses the reopen with REOPEN_PROGRAMS_RESPONDED and writes nothing; the preview says the same', async () => {
    const fixture = stepTwoInProgress();
    respond(fixture, 7001);
    const before = fixture.snapshot();

    const error = await fixture
      .service()
      .reopen(ctx(), 1, request({ step2OpensAt: NEW_STEP_TWO_OPENING }))
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ReopenRefusedError);
    expect((error as ReopenRefusedError).code).toBe(
      'REOPEN_PROGRAMS_RESPONDED',
    );
    expect(fixture.snapshot()).toEqual(before);
    await expect(fixture.service().preview(1)).resolves.toMatchObject({
      eligible: false,
      reason: 'REOPEN_PROGRAMS_RESPONDED',
      counts: { back: 0 },
    });
  });

  it('judges a response whatever step 2 reads: step 2 still upcoming, a response refuses too', async () => {
    const fixture = stepTwoInProgress();
    fixture.world.timelines[0]!.steps[1]!.opensAt =
      '2026-03-25T00:00' as RomeMinute;
    respond(fixture, 7001);
    await expect(fixture.service().preview(1)).resolves.toMatchObject({
      reason: 'REOPEN_PROGRAMS_RESPONDED',
    });
    const error = await fixture
      .service()
      .reopen(ctx(), 1, request())
      .catch((e: unknown) => e);
    expect((error as ReopenRefusedError).code).toBe(
      'REOPEN_PROGRAMS_RESPONDED',
    );
  });

  it('counts a response on a deleted comment, and on a comment of a step-2 assessment', async () => {
    const deleted = stepTwoInProgress();
    deleted.commentOf(1).deletedAt = new Date('2026-03-21T08:45:00Z');
    deleted.commentOf(1).deletedBy = 5;
    respond(deleted, 7001);
    await expect(deleted.service().preview(1)).resolves.toMatchObject({
      reason: 'REOPEN_PROGRAMS_RESPONDED',
    });

    const stepTwoComment = stepTwoInProgress();
    stepTwoComment.assessmentOf(1).stepPosition = 2;
    respond(stepTwoComment, 7001);
    await expect(stepTwoComment.service().preview(1)).resolves.toMatchObject({
      reason: 'REOPEN_PROGRAMS_RESPONDED',
    });
  });

  it('only a response of THIS timeline counts: one on a comment of another timeline of the cycle does not refuse', async () => {
    const fixture = stepTwoInProgress();
    fixture.world.timelines.push({
      id: 2,
      cycleId: 1,
      name: 'T2',
      kind: 'additional',
      steps: steps(),
    });
    fixture.add({
      id: 900,
      timelineId: 2,
      resultCode: 900,
      assessment: { status: 'returned', by: 'system' },
    });
    respond(fixture, 7900);

    await expect(fixture.service().preview(1)).resolves.toMatchObject({
      eligible: true,
    });
    await expect(
      fixture
        .service()
        .reopen(ctx(), 1, request({ step2OpensAt: NEW_STEP_TWO_OPENING })),
    ).resolves.toMatchObject({ counts: { back: 1 } });
  });

  it('a response saved after the preview and before the lock: the preview said eligible, the reopen refuses and writes nothing', async () => {
    const fixture = stepTwoInProgress();
    const service = fixture.service();
    // At preview time there is no response (the disqualifier: the row must be absent here).
    expect(fixture.world.spResponses).toEqual([]);
    expect((await service.preview(1)).eligible).toBe(true);
    const before = fixture.snapshot();

    // The program's response commits while the reopen waits for the timeline lock.
    fixture.state.onLockTimeline = () => respond(fixture, 7001);
    const error = await service
      .reopen(ctx(), 1, request({ step2OpensAt: NEW_STEP_TWO_OPENING }))
      .catch((e: unknown) => e);

    expect(fixture.world.spResponses).toHaveLength(1);
    expect(error).toBeInstanceOf(ReopenRefusedError);
    expect((error as ReopenRefusedError).code).toBe(
      'REOPEN_PROGRAMS_RESPONDED',
    );
    expect(fixture.snapshot()).toEqual(before);
    expect(fixture.world.writeLog).not.toContain('reopen:updateDates');
  });
});

describe('Failure in the middle (FR-9)', () => {
  it('nothing of the reopen is kept when the database fails after 50 results: the date, the ends, the releases, the comments and the marker are as before', async () => {
    const fixture = new Fixture();
    fixture.buildTheCloseOfTimelineOne();
    fixture.state.failAfterUnends = 50;
    const before = fixture.snapshot();

    await expect(fixture.service().reopen(ctx(), 1, request())).rejects.toThrow(
      'the database failed in the middle',
    );

    // The transaction really got that far: 50 results were un-ended, the dates and the reopen row written.
    const calls = (name: string) =>
      fixture.world.writeLog.filter((e) => e === `reopen:${name}`).length;
    expect(calls('unendMembership')).toBe(51);
    expect(calls('updateDates')).toBe(1);
    expect(calls('insertReopen')).toBe(1);
    expect(fixture.world.transactions).toBe(1);
    // ...and then all of it was put back by the transaction's rollback.
    expect(fixture.snapshot()).toEqual(before);
    expect(fixture.state.reopens).toEqual([]);
    expect(fixture.state.relocks).toEqual([]);
    expect(fixture.state.jobs).toHaveLength(2);
    expect(fixture.state.versionOf(1)).toBe(1);
    expect(fixture.world.timelines[0]!.steps[0]!.closesAt).toBe(OLD_CLOSE);
  });

  it('control: the same failure leaves writes behind when the unit of work does not roll back, so the equality above has teeth', async () => {
    const fixture = new Fixture();
    fixture.buildTheCloseOfTimelineOne();
    fixture.state.failAfterUnends = 50;
    const before = fixture.snapshot();
    const { world, state } = fixture;
    // The same fakes and the same failure, with an undo log nobody runs.
    const noRollback: StepReopenUnitOfWork = {
      run: async <T>(work: (r: StepReopenRepositories) => Promise<T>) =>
        await work({
          reopen: new InMemoryStepReopenWriteStore(world, state, []),
          idempotency: { markExecuted: () => Promise.resolve() },
        }),
    };

    await expect(
      fixture.service(noRollback).reopen(ctx(), 1, request()),
    ).rejects.toThrow('the database failed in the middle');

    expect(fixture.snapshot()).not.toEqual(before);
    expect(fixture.state.versionOf(1)).toBe(2);
    expect(fixture.byCode.get(1)!.ended).toBe(false);
  });

  it('a failure after the last batch (the key mark) also keeps nothing', async () => {
    const fixture = new Fixture();
    fixture.buildTheCloseOfTimelineOne();
    const before = fixture.snapshot();
    const failing: StepReopenUnitOfWork = {
      run: (work) =>
        new InMemoryStepReopenUnitOfWork(fixture.world, fixture.state).run(
          (repositories) =>
            work({
              ...repositories,
              idempotency: {
                markExecuted: () => Promise.reject(new Error('fence lost')),
              },
            }),
        ),
    };
    await expect(
      fixture.service(failing).reopen(ctx(), 1, request()),
    ).rejects.toThrow('fence lost');
    expect(fixture.snapshot()).toEqual(before);
  });
});

describe('a second reopen (FR-7 Reopened twice)', () => {
  it('a result that went back, ended again by a second close and released again is moved back once more, with the first reopen kept in history', async () => {
    const fixture = new Fixture();
    fixture.add({
      id: 1,
      assessment: { status: 'returned', by: 'system' },
      release: { outcome: 'not_qaed', status: 'pending' },
    });
    const service = fixture.service();
    const first = await service.reopen(ctx(), 1, request());
    expect(fixture.releaseOf(1).status).toBe('cancelled');

    // The second close: step 1 closes again, the result is ended again with a new, live release.
    fixture.world.timelines[0]!.steps[0]!.closesAt =
      '2026-03-23T23:59' as RomeMinute;
    const assessment = fixture.assessmentOf(1);
    Object.assign(assessment, {
      status: 'returned',
      finishedAt: new Date('2026-03-24T00:00:00Z'),
      endedBySystem: true,
    });
    fixture.world.releases.push({
      assessmentId: assessment.id,
      timelineResultId: 1,
      resultId: 50_001,
      phaseYear: 2026,
      outcome: 'not_qaed',
      at: new Date('2026-03-24T00:00:05Z'),
      status: 'pending',
    });
    fixture.state.jobs.push({ timelineId: 1, stepPosition: 1, job: 'close' });
    const later = new Date('2026-03-24T09:00:00Z');
    const second = await new StepReopenService(
      new InMemoryStepReopenStore(fixture.world, fixture.state),
      new InMemoryStepReopenUnitOfWork(fixture.world, fixture.state),
      () => later,
    ).reopen(ctx(), 1, request({ version: 2, closesAt: '2026-03-24T23:59' }));

    expect(second.reopenId).not.toBe(first.reopenId);
    expect(second.counts).toMatchObject({ back: 1, cancelled: 1 });
    // The first release stays cancelled by the first reopen; the second one is cancelled by the second.
    expect(fixture.world.releases.map((r) => [r.status, r.reopenId])).toEqual([
      ['cancelled', first.reopenId],
      ['cancelled', second.reopenId],
    ]);
    expect(fixture.state.reopens).toHaveLength(2);
  });
});
