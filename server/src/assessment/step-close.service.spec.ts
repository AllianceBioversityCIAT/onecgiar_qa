// @akili-spec changes/round-one-shared-assessment
import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConfigItem } from '../admin-config/field-config/field-config-diff.js';
import { nowInRome, type RomeMinute } from '../admin-config/rome-date.js';
import { validateTimelineUpdate } from '../admin-config/timelines/timeline-rules.js';
import { viewTimeline } from '../admin-config/timelines/timeline-view.js';
import {
  FakeFieldConfigEffective,
  InMemoryAssessmentWorld,
  InMemoryTimelineLoads,
  defaultFakeSteps,
  type FakeAssessment,
  type FakeMembership,
} from '../../test/support/in-memory-assessment.js';
import {
  InMemoryStepCloseStore,
  InMemoryStepCloseUnitOfWork,
} from '../../test/support/in-memory-step-close.js';
import type { EmailClient } from '../notifications/email.client.js';
import type { ReleaseDispatcher } from './release.service.js';
import { StepCloseService } from './step-close.service.js';
import {
  CLOSE_PAGE_SIZE,
  type StepCloseUnitOfWork,
} from './step-close.store.js';

// The step-1 close on fakes (T-5; design 7.2, 7.3; DD-3, DD-4, DD-5; FR-6, FR-7,
// NFR-2, NFR-3, NFR-5). The world is the in-memory assessment world of the end
// core spec: its write store has the conditional `status = 'pending'` end and
// the UNIQUE release per assessment, and the fake store emulates the SQL of the
// due query and the keyset walk. Expected values come from the FR-6 table and
// scenarios, written out; the clock is the argument of `run`, so every test
// that depends on the Rome minute moves it explicitly.
//
// Step 1 of timeline 1 closes on 31 March 2026 at 23:59 Rome (CEST, UTC+2),
// so the step is open through 21:59:59Z and closed from 22:00:00Z.

const ASSESSED = ['f.a', 'f.b', 'f.c'];
const ITEMS: ConfigItem[] = [
  ...ASSESSED.map((fieldKey) => ({
    resultTypeKey: 'policy_change',
    fieldKey,
    visibility: 'assessed' as const,
    isCore: false,
    isAiInput: false,
  })),
  {
    resultTypeKey: 'policy_change',
    fieldKey: 'v.view',
    visibility: 'view_only' as const,
    isCore: false,
    isAiInput: false,
  },
];

/** 23:59 Rome on the closing day: step 1 is still open. */
const STILL_OPEN = new Date('2026-03-31T21:59:30Z');
/** 00:00 Rome the day after, with a fraction of a second: step 1 is closed. */
const CLOSED_AT = new Date('2026-03-31T22:00:07.700Z');
const CLOSED_WHOLE = new Date('2026-03-31T22:00:07.000Z');
const REQUEST_ID = `step-close-1-${CLOSED_AT.getTime()}`;

const idle = () =>
  Promise.resolve({ attempted: 0, sent: 0, refused: 0, stillPending: 0 });

function setup(
  options: {
    loads?: { withLoad: () => Promise<ReadonlySet<number>> };
    unitOfWork?: (inner: StepCloseUnitOfWork) => StepCloseUnitOfWork;
    dispatch?: ReleaseDispatcher['dispatch'];
  } = {},
) {
  const world = new InMemoryAssessmentWorld();
  world.timelines.push({
    id: 1,
    name: 'Official',
    kind: 'official',
    steps: defaultFakeSteps(),
  });
  world.fieldConfigItems['policy_change'] = ITEMS;
  world.versionItems[1] = { policy_change: ITEMS };
  const store = new InMemoryStepCloseStore(world);
  const inner = new InMemoryStepCloseUnitOfWork(world);
  const dispatch = vi.fn(options.dispatch ?? idle);
  const fieldConfig = new FakeFieldConfigEffective(world);
  const service = new StepCloseService(
    store,
    options.unitOfWork?.(inner) ?? inner,
    fieldConfig,
    options.loads ?? new InMemoryTimelineLoads(world),
    { dispatch },
    // The reminder (T-10) has its own spec; the close never sends.
    {
      send: vi.fn(() => Promise.resolve('disabled')),
    } as unknown as EmailClient,
    { appUrl: null },
  );

  const membership = (
    id: number,
    over: Partial<FakeMembership> = {},
  ): FakeMembership => {
    const created: FakeMembership = {
      id,
      timelineId: 1,
      resultCode: 5000 + id,
      title: null,
      programId: 1,
      resultTypeKey: 'policy_change',
      resultId: 9000 + id,
      phaseYear: 2026,
      ...over,
    };
    world.memberships.push(created);
    return created;
  };
  const assessment = (
    membershipId: number,
    over: Partial<FakeAssessment> = {},
  ): FakeAssessment => {
    const created: FakeAssessment = {
      id: 100 + membershipId,
      membershipId,
      stepPosition: 1,
      status: 'pending',
      fieldConfigVersion: 1,
      ...over,
    };
    world.assessments.push(created);
    return created;
  };
  const green = (assessmentId: number, ...keys: string[]) => {
    for (const fieldKey of keys) {
      world.validations.push({ assessmentId, fieldKey, validated: true });
    }
  };
  const grey = (assessmentId: number, ...keys: string[]) => {
    for (const fieldKey of keys) {
      world.validations.push({ assessmentId, fieldKey, validated: false });
    }
  };
  const comment = (
    assessmentId: number,
    fieldKey: string,
    over: Partial<(typeof world.comments)[number]> = {},
  ) => {
    world.comments.push({
      assessmentId,
      authorId: 10,
      state: 'open',
      fieldKey,
      ...over,
    });
  };
  return {
    world,
    store,
    fieldConfig,
    service,
    dispatch,
    membership,
    assessment,
    green,
    grey,
    comment,
    run: (now = CLOSED_AT) => service.run(now),
  };
}

function captureLogs() {
  const lines: Array<Record<string, unknown>> = [];
  const take = (line: unknown) => {
    lines.push(JSON.parse(String(line)) as Record<string, unknown>);
  };
  vi.spyOn(Logger.prototype, 'log').mockImplementation(take);
  vi.spyOn(Logger.prototype, 'warn').mockImplementation(take);
  return lines;
}

beforeEach(() => {
  // The close logs a line per timeline; the tests that read them capture them again.
  for (const level of ['log', 'warn', 'error'] as const) {
    vi.spyOn(Logger.prototype, level).mockImplementation(() => undefined);
  }
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('FR-6 row 1: live comments, no unreviewed field', () => {
  it('ends the result returned: ONE not_qaed release, every comment visible, recorded as done by the system', async () => {
    const { world, run, membership, assessment, green, comment, dispatch } =
      setup();
    membership(1);
    assessment(1);
    // A and B each commented one field; the third is green: nothing is unreviewed.
    comment(101, 'f.a', { authorId: 10 });
    comment(101, 'f.b', { authorId: 11 });
    green(101, 'f.c');

    const result = await run();

    expect(result.timelines).toEqual([
      {
        timelineId: 1,
        counts: {
          returned: 1,
          quality_assessed: 0,
          not_finished: 0,
          skipped: 0,
          failed: 0,
        },
        marker: 'recorded',
      },
    ]);
    const ended = world.assessments[0]!;
    expect(ended.status).toBe('returned');
    expect(ended.finishedBy).toBeNull();
    expect(ended.endedBySystem).toBe(true);
    expect(ended.finishedAt).toEqual(CLOSED_WHOLE);
    expect(world.releases).toEqual([
      {
        assessmentId: 101,
        timelineResultId: 1,
        resultId: 9001,
        phaseYear: 2026,
        outcome: 'not_qaed',
        at: CLOSED_WHOLE,
        status: 'pending',
      },
    ]);
    expect(world.comments.map((c) => c.visibleToProgramAt ?? null)).toEqual([
      CLOSED_WHOLE,
      CLOSED_WHOLE,
    ]);
    expect(world.audits).toEqual([
      {
        assessmentId: 101,
        actorId: null,
        action: 'close_returned',
        fieldKeys: null,
        commentId: null,
        requestId: REQUEST_ID,
        at: CLOSED_AT,
      },
    ]);
    // The result had nothing unreviewed: the kept list is empty (FR-12), and the membership stays active until the release ack.
    expect(world.memberships[0]!.roundOneUnreviewedKeys).toEqual([]);
    expect(world.memberships[0]!.ended).not.toBe(true);
    expect(world.memberships[0]!.roundOneUnfinishedAt ?? null).toBeNull();
    expect(dispatch).toHaveBeenCalledTimes(1);
  });

  it('takes the locks in the order of the module guide: timeline share, assessment, membership, then the children', async () => {
    const { world, run, membership, assessment, comment, green } = setup();
    membership(1);
    assessment(1);
    comment(101, 'f.a');
    green(101, 'f.b', 'f.c');

    await run();

    expect(world.writeLog).toEqual([
      'lockTimelineShared',
      'lockAssessment',
      'lockMembership',
      'findValidations',
      'findLiveCommentedFieldKeys',
      'keepUnreviewedKeys',
      'endAssessment',
      'insertRelease',
      'markCommentsVisible',
      'insertAudit',
    ]);
  });
});

describe('FR-6 row 2: live comments and unreviewed fields', () => {
  it('returns the result and keeps the fields nobody reviewed for the Lead (FR-12), in configuration order', async () => {
    const { world, run, membership, assessment, comment, green, grey } =
      setup();
    membership(1);
    assessment(1);
    comment(101, 'f.b');
    grey(101, 'f.b', 'f.c');
    green(101, 'f.a');

    const { timelines } = await run();

    expect(timelines[0]!.counts.returned).toBe(1);
    expect(world.assessments[0]!.status).toBe('returned');
    // f.b has a comment, f.a is green; f.c is grey with no comment.
    expect(world.memberships[0]!.roundOneUnreviewedKeys).toEqual(['f.c']);
    expect(world.releases.map((r) => r.outcome)).toEqual(['not_qaed']);
  });

  it('a comment that is withdrawn or deleted is not live: the result is judged as if it had none', async () => {
    const { world, run, membership, assessment, comment, green } = setup();
    membership(1);
    assessment(1);
    comment(101, 'f.a', { state: 'withdrawn' });
    comment(101, 'f.b', { deletedAt: CLOSED_AT, deletedBy: 20 });
    green(101, 'f.a', 'f.b', 'f.c');

    await run();

    expect(world.assessments[0]!.status).toBe('quality_assessed');
    expect(world.releases.map((r) => r.outcome)).toEqual(['qaed']);
    // Neither withdrawn nor deleted comments become visible to the program.
    expect(world.comments.map((c) => c.visibleToProgramAt ?? null)).toEqual([
      null,
      null,
    ]);
  });
});

describe('FR-6 row 3: no comment, every field reviewed', () => {
  it('ends the result Quality Assessed with ONE qaed release', async () => {
    const { world, run, membership, assessment, green } = setup();
    membership(1);
    assessment(1);
    green(101, ...ASSESSED);

    await run();

    expect(world.assessments[0]!.status).toBe('quality_assessed');
    expect(world.assessments[0]!.endedBySystem).toBe(true);
    expect(world.assessments[0]!.finishedBy).toBeNull();
    expect(world.releases).toHaveLength(1);
    expect(world.releases[0]).toMatchObject({
      assessmentId: 101,
      outcome: 'qaed',
      status: 'pending',
    });
    expect(world.audits.map((a) => [a.action, a.actorId])).toEqual([
      ['close_quality_assessed', null],
    ]);
    expect(world.memberships[0]!.roundOneUnreviewedKeys).toEqual([]);
  });
});

describe('FR-6 row 4: no comment, unreviewed fields, or never opened', () => {
  it('two grey fields with no comment: reads Not finished, and is NOT Quality Assessed and queues NO release', async () => {
    const { world, run, membership, assessment, green, grey, dispatch } =
      setup();
    membership(1);
    assessment(1);
    green(101, 'f.a');
    grey(101, 'f.b');

    const { timelines } = await run();

    expect(timelines[0]!.counts.not_finished).toBe(1);
    expect(world.memberships[0]!.roundOneUnfinishedAt).toEqual(CLOSED_WHOLE);
    expect(world.memberships[0]!.roundOneUnreviewedKeys).toEqual([
      'f.b',
      'f.c',
    ]);
    // The assessment stays pending; nothing is ended, released, made visible or audited.
    expect(world.assessments[0]!.status).toBe('pending');
    expect(world.assessments[0]!.finishedAt ?? null).toBeNull();
    expect(world.assessments[0]!.endedBySystem).toBeUndefined();
    expect(world.releases).toEqual([]);
    expect(world.audits).toEqual([]);
    expect(world.endUpdatesMatched).toBe(0);
    // Nothing was ended, so there is nothing to send.
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('a result nobody opened: Not finished with every Assessed field unreviewed, and no assessment row is created', async () => {
    const { world, run, membership } = setup();
    membership(1);

    const { timelines } = await run();

    expect(timelines[0]!.counts.not_finished).toBe(1);
    expect(world.assessments).toEqual([]);
    expect(world.memberships[0]!.roundOneUnfinishedAt).toEqual(CLOSED_WHOLE);
    expect(world.memberships[0]!.roundOneUnreviewedKeys).toEqual(ASSESSED);
    expect(world.releases).toEqual([]);
  });

  it('a result nobody opened in a timeline with no field configuration is still Not finished, with nothing to list', async () => {
    const { world, run, membership } = setup();
    membership(1);
    world.noFieldConfigVersion = true;

    const { timelines } = await run();

    expect(timelines[0]!.counts).toMatchObject({
      not_finished: 1,
      failed: 0,
    });
    expect(world.memberships[0]!.roundOneUnreviewedKeys).toEqual([]);
    expect(world.releases).toEqual([]);
  });

  it('judges a pinned assessment by ITS version, not the cycle latest', async () => {
    const { world, run, membership, assessment, green } = setup();
    // Version 2 pins a configuration with ONE Assessed field; the cycle's latest (version 1) has three.
    world.versionItems[2] = {
      policy_change: ITEMS.filter(
        (item) => item.fieldKey === 'f.a' || item.fieldKey === 'v.view',
      ),
    };
    membership(1);
    assessment(1, { fieldConfigVersion: 2 });
    green(101, 'f.a');

    await run();

    expect(world.assessments[0]!.status).toBe('quality_assessed');
  });
});

describe('what the close never touches', () => {
  it('leaves an auto_validated, a not_in_qa, a round-2 and an ended membership alone, whatever the page says', async () => {
    const { world, run, membership } = setup();
    membership(1, { status: 'auto_validated' });
    membership(2, { status: 'not_in_qa' });
    membership(3, { round: 2 });
    membership(4, { ended: true, endReason: 'released_qaed' });
    // The one open membership of the timeline, so the timeline is due.
    membership(5);

    const { timelines } = await run();

    expect(timelines[0]!.counts.not_finished).toBe(1);
    expect(
      world.memberships.map((m) => [m.id, m.roundOneUnfinishedAt ?? null]),
    ).toEqual([
      [1, null],
      [2, null],
      [3, null],
      [4, null],
      [5, CLOSED_WHOLE],
    ]);
    expect(world.assessments).toEqual([]);
  });

  it('judges a membership again under its lock: a page that lists an auto_validated or not_in_qa one still leaves it alone', async () => {
    const { world, store, service, membership, assessment, green, comment } =
      setup();
    // Each has an OPEN assessment, so only the membership's own status keeps the close off it.
    membership(1, { status: 'auto_validated' });
    assessment(1);
    green(101, ...ASSESSED);
    membership(2, { status: 'not_in_qa' });
    assessment(2);
    comment(102, 'f.a');
    // A page that ignores the status filter (a stale read, or a wrong WHERE).
    vi.spyOn(store, 'findOpenMemberships').mockImplementation(() =>
      Promise.resolve(
        world.memberships.map((m) => ({
          membershipId: m.id,
          resultCode: m.resultCode,
          resultId: m.resultId ?? m.resultCode,
          phaseYear: 2026,
          resultTypeKey: m.resultTypeKey,
          cycleId: 1,
          assessment: {
            id: 100 + m.id,
            fieldConfigVersion: 1,
            fieldConfigVersionId: 1,
          },
        })),
      ),
    );
    vi.spyOn(store, 'findDueTimelines').mockResolvedValue([
      { timelineId: 1, cycleId: 1 },
    ]);

    const { timelines } = await service.run(CLOSED_AT);

    expect(timelines[0]!.counts).toMatchObject({
      skipped: 2,
      quality_assessed: 0,
      returned: 0,
      not_finished: 0,
    });
    expect(world.assessments.map((a) => a.status)).toEqual([
      'pending',
      'pending',
    ]);
    expect(world.releases).toEqual([]);
    expect(world.endUpdatesMatched).toBe(0);
  });

  it('an already-ended assessment is skipped: another instance ended it between the page and the lock', async () => {
    const { world, run, membership, assessment, green } = setup();
    membership(1);
    const other = assessment(1);
    green(101, ...ASSESSED);
    // The other instance commits its end right before this transaction reads the row.
    world.beforeLockAssessment = () => {
      other.status = 'quality_assessed';
      other.finishedBy = null;
      other.finishedAt = CLOSED_WHOLE;
      other.endedBySystem = true;
      world.releases.push({
        assessmentId: 101,
        timelineResultId: 1,
        resultId: 9001,
        phaseYear: 2026,
        outcome: 'qaed',
        at: CLOSED_WHOLE,
        status: 'pending',
      });
      world.beforeLockAssessment = null;
    };

    const { timelines } = await run();

    expect(timelines[0]!.counts).toMatchObject({
      quality_assessed: 0,
      skipped: 1,
      failed: 0,
    });
    // One end, one release: the second instance wrote nothing.
    expect(world.releases).toHaveLength(1);
    expect(world.audits).toEqual([]);
    expect(world.endUpdatesMatched).toBe(0);
  });
});

describe('FR-6 "Complementary batch": a timeline closes at its own step-1 date', () => {
  it('ends the results of each timeline at its own close, by the same table', async () => {
    const { world, run, membership, assessment, green } = setup();
    // Timeline 2 is a complementary batch whose step 1 closes two weeks later.
    world.timelines.push({
      id: 2,
      name: 'Complementary',
      kind: 'additional',
      steps: defaultFakeSteps().map((step) =>
        step.position === 1
          ? { ...step, closesAt: '2026-04-14T23:59' as RomeMinute }
          : step,
      ),
    });
    membership(1);
    assessment(1);
    green(101, ...ASSESSED);
    membership(2, { timelineId: 2 });
    assessment(2);
    green(102, ...ASSESSED);

    // 1 April: only the main batch has closed.
    const first = await run(CLOSED_AT);
    expect(first.timelines.map((t) => t.timelineId)).toEqual([1]);
    expect(world.assessments.map((a) => [a.id, a.status])).toEqual([
      [101, 'quality_assessed'],
      [102, 'pending'],
    ]);

    // 15 April, 00:00 Rome: the complementary batch closes; the main one is not touched again.
    const second = await run(new Date('2026-04-14T22:00:00Z'));
    expect(second.timelines.map((t) => t.timelineId)).toEqual([2]);
    expect(second.timelines[0]!.counts.quality_assessed).toBe(1);
    expect(world.assessments.map((a) => [a.id, a.status])).toEqual([
      [101, 'quality_assessed'],
      [102, 'quality_assessed'],
    ]);
    expect(world.releases.map((r) => r.assessmentId)).toEqual([101, 102]);
    expect(world.endUpdatesMatched).toBe(2);
  });
});

describe('the Rome minute decides when step 1 is closed (NFR-3)', () => {
  it('does nothing through the :59 of the closing minute, and closes at the next minute', async () => {
    const { world, run, membership } = setup();
    membership(1);

    // 23:59:30 Rome on 31 March: the step is still open through its closing minute.
    const early = await run(STILL_OPEN);
    expect(early.timelines).toEqual([]);
    expect(world.memberships[0]!.roundOneUnfinishedAt ?? null).toBeNull();

    // One minute later (00:00 Rome): closed.
    const late = await run(new Date('2026-03-31T22:00:00Z'));
    expect(late.timelines).toHaveLength(1);
    expect(world.memberships[0]!.roundOneUnfinishedAt).toEqual(
      new Date('2026-03-31T22:00:00Z'),
    );
  });

  it('ignores a timeline of a cycle that is not active', async () => {
    const { world, run, membership } = setup();
    world.timelines[0]!.cycleStatus = 'closed';
    membership(1);

    expect((await run()).timelines).toEqual([]);
  });

  it('skips a timeline on hold (no load): nothing is read, locked, ended or recorded for it', async () => {
    const { world, store, run, membership, assessment, green, dispatch } =
      setup({ loads: { withLoad: () => Promise.resolve(new Set<number>()) } });
    membership(1);
    assessment(1);
    green(101, ...ASSESSED);

    const { timelines } = await run();

    expect(timelines).toEqual([]);
    expect(store.pages).toEqual([]);
    expect(world.transactions).toBe(0);
    expect(world.assessments[0]!.status).toBe('pending');
    expect(store.markers).toEqual([]);
    expect(dispatch).not.toHaveBeenCalled();
  });
});

describe('FR-7 "Interrupted close": resume without ending a result twice', () => {
  /** Eight results, each with one comment: each ends `returned`. */
  function eight() {
    const kit = setup();
    for (let id = 1; id <= 8; id++) {
      kit.membership(id);
      kit.assessment(id);
      kit.comment(100 + id, 'f.a');
      kit.green(100 + id, 'f.b', 'f.c');
    }
    return kit;
  }

  it('a restart after 3 of 8: the next run ends the other 5 and none of the 3 again, with 8 releases in all', async () => {
    const { world, store, service } = eight();

    // The process stops after the third result (the shutdown signal, as a restart does).
    const first = await service.run(CLOSED_AT, {
      stop: () => world.transactions >= 3,
    });
    expect(first.timelines[0]!.counts.returned).toBe(3);
    expect(first.timelines[0]!.marker).toBe('not_reached');
    expect(store.markers).toEqual([]);
    expect(world.releases).toHaveLength(3);

    const second = await service.run(CLOSED_AT);

    expect(second.timelines[0]!.counts).toMatchObject({
      returned: 5,
      skipped: 0,
      failed: 0,
    });
    expect(second.timelines[0]!.marker).toBe('recorded');
    expect(world.endUpdatesMatched).toBe(8);
    expect(world.releases.map((r) => r.assessmentId)).toEqual([
      101, 102, 103, 104, 105, 106, 107, 108,
    ]);
    expect(world.audits).toHaveLength(8);
  });

  it('a crash inside a result leaves it untouched, and the next run ends it once', async () => {
    let transaction = 0;
    const { world, service } = (() => {
      const kit = setup({
        // The third transaction dies after its writes, before the commit.
        unitOfWork: (inner) => ({
          run: (work) =>
            inner.run(async (repositories) => {
              const done = await work(repositories);
              transaction += 1;
              if (transaction === 3) throw new Error('killed before commit');
              return done;
            }),
        }),
      });
      for (let id = 1; id <= 4; id++) {
        kit.membership(id);
        kit.assessment(id);
        kit.comment(100 + id, 'f.a');
        kit.green(100 + id, 'f.b', 'f.c');
      }
      return kit;
    })();

    const first = await service.run(CLOSED_AT);
    expect(first.timelines[0]!.counts).toMatchObject({
      returned: 3,
      failed: 1,
    });
    // The rolled-back result has no end, no release, no audit row, no kept keys and no visible comment.
    const crashed = world.assessments.find((a) => a.id === 103)!;
    expect(crashed.status).toBe('pending');
    expect(world.releases.map((r) => r.assessmentId)).toEqual([101, 102, 104]);
    expect(world.audits.map((a) => a.assessmentId)).toEqual([101, 102, 104]);
    expect(
      world.memberships.find((m) => m.id === 3)!.roundOneUnreviewedKeys,
    ).toBe(undefined);
    expect(
      world.comments.find((c) => c.assessmentId === 103)!.visibleToProgramAt ??
        null,
    ).toBeNull();

    const second = await service.run(CLOSED_AT);

    expect(second.timelines[0]!.counts.returned).toBe(1);
    // Five UPDATEs matched a row (the counter is never undone): the four that committed and the one whose transaction rolled back.
    expect(world.endUpdatesMatched).toBe(5);
    expect(world.assessments.every((a) => a.status === 'returned')).toBe(true);
    expect(world.releases.map((r) => r.assessmentId)).toEqual([
      101, 102, 104, 103,
    ]);
  });

  it('a second run over a fully closed timeline ends nothing again and queues no second release', async () => {
    const { world, service } = eight();
    await service.run(CLOSED_AT);
    const releases = world.releases.map((r) => ({ ...r }));

    const again = await service.run(new Date('2026-03-31T22:05:00Z'));

    expect(again.timelines).toEqual([]);
    expect(world.endUpdatesMatched).toBe(8);
    expect(world.releases).toEqual(releases);
    expect(world.audits).toHaveLength(8);
  });

  it('two runs at the same time end each result once (the conditional UPDATE decides)', async () => {
    const { world, service } = eight();

    const [one, other] = await Promise.all([
      service.run(CLOSED_AT),
      service.run(CLOSED_AT),
    ]);

    // However the two walks interleaved, each assessment ended once and queued one release.
    expect(world.endUpdatesMatched).toBe(8);
    expect(new Set(world.releases.map((r) => r.assessmentId)).size).toBe(8);
    expect(world.releases).toHaveLength(8);
    const returned = [one, other].reduce(
      (sum, run) =>
        sum + run.timelines.reduce((n, t) => n + t.counts.returned, 0),
      0,
    );
    expect(returned).toBe(8);
  });
});

describe('FR-7 "Results ended before this change"', () => {
  it('keeps their outcome and release: a result a person ended is not walked, ended again or released again', async () => {
    const { world, run, membership, assessment } = setup();
    membership(1);
    // Ended by its first Finish before the deploy: a person, a release already queued.
    assessment(1, {
      status: 'returned',
      finishedBy: 10,
      finishedAt: new Date('2026-03-20T10:00:00Z'),
    });
    world.releases.push({
      assessmentId: 101,
      timelineResultId: 1,
      resultId: 9001,
      phaseYear: 2026,
      outcome: 'not_qaed',
      at: new Date('2026-03-20T10:00:00Z'),
      status: 'pending',
    });
    // The timeline's one other result is open, so the timeline is due.
    membership(2);

    await run();

    expect(world.assessments[0]).toMatchObject({
      status: 'returned',
      finishedBy: 10,
    });
    expect(world.assessments[0]!.endedBySystem).toBeUndefined();
    expect(world.releases).toHaveLength(1);
    expect(world.releases[0]).toMatchObject({
      assessmentId: 101,
      outcome: 'not_qaed',
    });
    expect(world.endUpdatesMatched).toBe(0);
    expect(world.audits).toEqual([]);
  });
});

describe('FR-7 "Dates of a closed step": the close is recorded and the dates stay locked', () => {
  it('records the close for step 1 of the timeline once the walk reaches its end', async () => {
    const { world, store, run, membership, assessment, green } = setup();
    membership(1);
    assessment(1);
    green(101, ...ASSESSED);

    await run();

    expect(store.markers).toEqual([
      {
        timelineId: 1,
        stepPosition: 1,
        counts: {
          returned: 0,
          quality_assessed: 1,
          not_finished: 0,
          skipped: 0,
          failed: 0,
        },
        at: CLOSED_WHOLE,
      },
    ]);

    // An Admin who then tries to move step 1's dates is refused by the rules as today: the step is closed (P-7).
    const timeline = world.timelines[0]!;
    const now = nowInRome(CLOSED_AT);
    expect(
      viewTimeline({
        steps: timeline.steps,
        assignedRoles: [],
        now,
        hasLoad: true,
      }).stepStates[1],
    ).toBe('closed');
    expect(
      validateTimelineUpdate(
        {
          name: timeline.name,
          allPrograms: true,
          programIds: [],
          allResultTypes: true,
          resultTypeKeys: [],
          steps: timeline.steps,
        },
        { steps: [{ position: 1, closesOn: '2026-03-30' }] },
        {
          now,
          hasLoad: true,
          knownProgramIds: new Set<number>(),
          knownResultTypeKeys: new Set<string>(),
        },
      ),
    ).toEqual([{ field: 'steps[0].closesOn', code: 'LOCKED' }]);
  });

  it('writes the marker ONCE, with the counts of the first full close; a later sweep only logs', async () => {
    const { world, store, run, membership, assessment, green } = setup();
    membership(1);
    assessment(1);
    green(101, ...ASSESSED);
    membership(2);
    await run();
    const first = structuredClone(store.markers);
    expect(first).toHaveLength(1);

    // A later sweep closes a membership the first one never saw: the marker stays as it was.
    membership(3);
    const later = await run(new Date('2026-04-01T08:00:00Z'));

    expect(later.timelines[0]!.marker).toBe('existing');
    expect(store.markers).toEqual(first);
    expect(
      world.memberships.find((m) => m.id === 3)!.roundOneUnfinishedAt,
    ).toEqual(new Date('2026-04-01T08:00:00Z'));
  });

  it('a membership that arrives AFTER the marker (a load during step 2) is still closed: the marker is not a filter', async () => {
    const { world, store, run, membership, assessment, green } = setup();
    membership(1);
    assessment(1);
    green(101, ...ASSESSED);
    await run();
    expect(store.markers).toHaveLength(1);

    // Step 2 is still round 1 (P-17): a load adds a round-1 membership after the close ran.
    membership(2);
    assessment(2);
    green(102, ...ASSESSED);
    const later = await run(new Date('2026-04-02T09:00:00Z'));

    expect(later.timelines[0]!.counts.quality_assessed).toBe(1);
    expect(world.assessments.map((a) => [a.id, a.status])).toEqual([
      [101, 'quality_assessed'],
      [102, 'quality_assessed'],
    ]);
    expect(world.releases.map((r) => r.assessmentId)).toEqual([101, 102]);
    expect(store.markers).toHaveLength(1);
  });
});

describe('the walk (design 7.3 step 2): keyset, and a failing row never stalls it', () => {
  it('walks 205 memberships in pages of 200 by id, counts the row that throws and ends the others', async () => {
    const { world, store, run, membership, assessment } = setup();
    store.maxPageCalls = 10;
    for (let id = 1; id <= 205; id++) membership(id);
    // Membership 3 pins a version with no row: its transaction cannot even start, and it throws.
    assessment(3, { fieldConfigVersionId: null });

    const { timelines } = await run();

    // The walk ends (the fake store throws if it is asked for more than 10 pages).
    expect(timelines.map((t) => t.timelineId)).toEqual([1]);
    expect(timelines[0]!.counts).toEqual({
      returned: 0,
      quality_assessed: 0,
      not_finished: 204,
      skipped: 0,
      failed: 1,
    });
    // The cursor moved past membership 3 and past every id of the first page: two pages, not an endless re-read.
    expect(store.pages).toEqual([
      { timelineId: 1, afterId: 0, limit: CLOSE_PAGE_SIZE },
      { timelineId: 1, afterId: 200, limit: CLOSE_PAGE_SIZE },
    ]);
    expect(
      world.memberships.filter((m) => m.roundOneUnfinishedAt !== undefined)
        .length,
    ).toBe(204);
    expect(
      world.memberships.find((m) => m.id === 3)!.roundOneUnfinishedAt,
    ).toBe(undefined);
    // The first full close is still recorded, with the failure in its counts; the failed row is the next sweep's.
    expect(timelines[0]!.marker).toBe('recorded');
    expect(store.markers[0]!.counts.failed).toBe(1);
  });

  it('logs a failed row with its id and the error class, never the message', async () => {
    const lines = captureLogs();
    const { run, membership, assessment } = setup();
    membership(1);
    assessment(1, { fieldConfigVersionId: null });

    await run();

    expect(lines.filter((l) => l.outcome === 'row_failed')).toEqual([
      {
        event: 'step_close',
        outcome: 'row_failed',
        timeline: 1,
        membershipId: 1,
        kind: 'Error',
      },
    ]);
    expect(JSON.stringify(lines)).not.toContain('field_config_version_missing');
  });

  it('reads each field configuration once per walk, not once per row', async () => {
    const { run, fieldConfig, membership, assessment } = setup();
    const pinned = vi.spyOn(fieldConfig, 'versionItems');
    const latest = vi.spyOn(fieldConfig, 'currentFor');
    // Four pinned to version 1 and three nobody opened, all of one type.
    for (let id = 1; id <= 4; id++) {
      membership(id);
      assessment(id);
    }
    for (let id = 5; id <= 7; id++) membership(id);

    await run();

    expect(pinned).toHaveBeenCalledTimes(1);
    expect(pinned).toHaveBeenCalledWith(1, 'policy_change');
    expect(latest).toHaveBeenCalledTimes(1);
  });
});

describe('the release dispatch (design 7.3, judgment S-4, NFR-3)', () => {
  it('is called ONCE per sweep after every timeline is processed, and is not awaited', async () => {
    // A dispatch that never answers: a `run` that awaited it would hang.
    const never = new Promise<never>(() => undefined);
    const { world, service, membership, assessment, green, dispatch } = setup({
      dispatch: () => never,
    });
    world.timelines.push({
      id: 2,
      name: 'Complementary',
      kind: 'additional',
      steps: defaultFakeSteps(),
    });
    membership(1);
    assessment(1);
    green(101, ...ASSESSED);
    membership(2, { timelineId: 2 });
    assessment(2);
    green(102, ...ASSESSED);

    const { timelines } = await service.run(CLOSED_AT);

    expect(timelines.map((t) => t.timelineId)).toEqual([1, 2]);
    expect(dispatch).toHaveBeenCalledTimes(1);
    // Both timelines were ended before the one call.
    expect(world.releases).toHaveLength(2);
  });

  it('logs ONE step_close_releases line with the dispatch counts, refused included, once the dispatch settles', async () => {
    const lines: string[] = [];
    vi.spyOn(Logger.prototype, 'log').mockImplementation((line: unknown) => {
      lines.push(String(line));
    });
    let settle!: () => void;
    const settled = new Promise<void>((resolve) => {
      settle = resolve;
    });
    const { run, membership, assessment, green } = setup({
      dispatch: async () => {
        await settled;
        return { attempted: 3, sent: 2, refused: 1, stillPending: 0 };
      },
    });
    membership(1);
    assessment(1);
    green(101, ...ASSESSED);

    // The sweep returns while the dispatch is still open: it was not awaited.
    await run();
    expect(lines.filter((l) => l.startsWith('step_close_releases'))).toEqual(
      [],
    );

    settle();
    await vi.waitFor(() =>
      expect(lines.filter((l) => l.startsWith('step_close_releases'))).toEqual([
        'step_close_releases attempted=3 sent=2 refused=1 stillPending=0',
      ]),
    );
  });

  it('a failing dispatch is logged and never fails the close', async () => {
    const errors: string[] = [];
    vi.spyOn(Logger.prototype, 'error').mockImplementation((line: unknown) => {
      errors.push(String(line));
    });
    const { run, membership, assessment, green } = setup({
      dispatch: () => Promise.reject(new TypeError('secret detail')),
    });
    membership(1);
    assessment(1);
    green(101, ...ASSESSED);

    const { timelines } = await run();
    await Promise.resolve();

    expect(timelines[0]!.counts.quality_assessed).toBe(1);
    expect(errors).toEqual(['assessment_release_dispatch_failed TypeError']);
  });

  it('is not called when nothing was ended', async () => {
    const { run, membership, dispatch } = setup();
    membership(1);

    await run();

    expect(dispatch).not.toHaveBeenCalled();
  });
});

describe('one log line per timeline and sweep (NFR-5)', () => {
  it('carries the counts per outcome, the marker and the duration, and never a title or a field value', async () => {
    const lines = captureLogs();
    const { run, membership, assessment, green, grey, comment } = setup();
    membership(1, { title: 'SECRET TITLE of result 1' });
    assessment(1);
    green(101, ...ASSESSED);
    membership(2, { title: 'SECRET TITLE of result 2' });
    assessment(2);
    comment(102, 'f.a', { body: 'SECRET COMMENT' });
    grey(102, 'f.a');
    membership(3, { title: 'SECRET TITLE of result 3' });

    await run();

    const closeLines = lines.filter((l) => l.event === 'step_close');
    expect(closeLines).toHaveLength(1);
    expect(closeLines[0]).toEqual({
      event: 'step_close',
      timeline: 1,
      returned: 1,
      quality_assessed: 1,
      not_finished: 1,
      skipped: 0,
      failed: 0,
      marker: 'recorded',
      duration_ms: expect.any(Number),
    });
    expect(JSON.stringify(lines)).not.toMatch(/SECRET/);
  });

  it('a later sweep logs its own line, with marker existing', async () => {
    const lines = captureLogs();
    const { run, membership } = setup();
    membership(1);
    await run();
    membership(2);
    await run(new Date('2026-04-01T08:00:00Z'));

    expect(
      lines.filter((l) => l.event === 'step_close').map((l) => l.marker),
    ).toEqual(['recorded', 'existing']);
  });
});

// @akili-spec changes/reopen-step-one
// The close walk against a reopen (T-7; design 7 "Close walk re-check", DD-13;
// FR-7, FR-9; judgment N-3). The fake timeline lock reads the steps at EACH call
// (`beforeLockTimeline` runs inside it), so a reopen that commits while the walk
// is running is visible to the next membership and not to the one before it.
describe('reopen-step-one: the close walk against a reopen', () => {
  const NEW_CLOSE = '2026-04-10T23:59' as RomeMinute;
  /** 23:59:30 Rome on the new closing day: step 1 is still open. */
  const NEW_STILL_OPEN = new Date('2026-04-10T21:59:30Z');
  /** 00:00:07 Rome the day after the new close: step 1 is closed. */
  const NEW_CLOSED_AT = new Date('2026-04-10T22:00:07.700Z');
  const SECOND_CLOSE = '2026-04-20T23:59' as RomeMinute;
  const SECOND_CLOSED_AT = new Date('2026-04-20T22:00:07.700Z');

  const moveStepOne = (s: ReturnType<typeof setup>, closesAt: RomeMinute) => {
    s.world.timelines[0]!.steps.find((x) => x.position === 1)!.closesAt =
      closesAt;
  };

  /** A reopen as the QA side sees it: step 1 moves out, the marker goes, results come back, their live releases are cancelled. */
  function reopener(s: ReturnType<typeof setup>) {
    return (newClose: RomeMinute) => {
      moveStepOne(s, newClose);
      s.store.markers.length = 0;
      // The in-memory release table keeps its pre-reopen UNIQUE per assessment, so a cancelled row is taken out of the live table.
      for (const row of s.world.releases) row.status = 'cancelled';
      s.world.releases = [];
      for (const row of s.world.assessments) {
        row.status = 'pending';
        row.finishedBy = null;
        row.finishedAt = null;
        row.endedBySystem = undefined;
      }
      for (const row of s.world.memberships) {
        row.roundOneUnfinishedAt = null;
        row.roundOneUnreviewedKeys = [];
      }
    };
  }

  it('FR-9 "Close and reopen at the same time": a reopen that commits mid-walk stops it at the next membership, ends nothing more, records no marker and does not count the stop', async () => {
    const s = setup();
    for (const id of [1, 2, 3]) {
      s.membership(id);
      s.assessment(id);
      s.green(100 + id, ...ASSESSED);
    }
    // The reopen commits after the first membership's transaction: the 2nd timeline lock reads step 1 as closing later.
    let locks = 0;
    s.world.beforeLockTimeline = () => {
      locks += 1;
      if (locks === 2) moveStepOne(s, NEW_CLOSE);
    };

    const { timelines } = await s.run();

    // One result ended, two left exactly as they were.
    expect(s.world.assessments.map((a) => a.status)).toEqual([
      'quality_assessed',
      'pending',
      'pending',
    ]);
    expect(s.world.releases.map((r) => r.timelineResultId)).toEqual([1]);
    expect(s.world.audits.map((a) => a.assessmentId)).toEqual([101]);
    // The walk stopped: no marker, the stop is not a `skipped`, and `step_open` is never a count.
    expect(timelines).toHaveLength(1);
    expect(timelines[0]!.marker).toBe('not_reached');
    expect(timelines[0]!.counts).toEqual({
      returned: 0,
      quality_assessed: 1,
      not_finished: 0,
      skipped: 0,
      failed: 0,
    });
    expect(Object.keys(timelines[0]!.counts)).not.toContain('step_open');
    expect(s.store.markers).toEqual([]);
    // The walk did not go on to the third row once the second said the step was open.
    expect(locks).toBe(2);
  });

  it('FR-7 "Second close": after a reopen nothing runs before the new closing moment, then every result is ended once and no cancelled release comes back', async () => {
    const s = setup();
    const reopen = reopener(s);
    s.membership(1);
    s.assessment(1);
    s.comment(101, 'f.a');
    s.green(101, 'f.b', 'f.c');
    s.membership(2);
    s.assessment(2);
    s.green(102, ...ASSESSED);
    await s.run();
    const firstReleases = [...s.world.releases];
    expect(firstReleases.map((r) => r.outcome)).toEqual(['not_qaed', 'qaed']);
    reopen(NEW_CLOSE);

    // Before the new moment: the due list is empty, nothing is ended, no marker.
    const early = await s.run(NEW_STILL_OPEN);
    expect(early.timelines).toEqual([]);
    expect(s.world.assessments.map((a) => a.status)).toEqual([
      'pending',
      'pending',
    ]);
    expect(s.store.markers).toEqual([]);

    // After it: each result is ended once, with ONE new live release each.
    const second = await s.run(NEW_CLOSED_AT);
    expect(second.timelines).toMatchObject([
      { marker: 'recorded', counts: { returned: 1, quality_assessed: 1 } },
    ]);
    expect(s.world.assessments.map((a) => a.status)).toEqual([
      'returned',
      'quality_assessed',
    ]);
    expect(
      s.world.audits.filter((a) => a.action.startsWith('close_')),
    ).toHaveLength(4);
    expect(s.world.releases).toHaveLength(2);
    expect(s.world.releases.every((r) => r.status === 'pending')).toBe(true);
    // The rows the reopen cancelled are not among the live ones, and stay cancelled.
    expect(s.world.releases.some((r) => firstReleases.includes(r))).toBe(false);
    expect(firstReleases.map((r) => r.status)).toEqual([
      'cancelled',
      'cancelled',
    ]);
    expect(s.store.markers).toHaveLength(1);
  });

  it('FR-7 "Reopened twice": reopen, close, reopen, close applies each reopen and each close once, with the same rules', async () => {
    const s = setup();
    const reopen = reopener(s);
    s.membership(1);
    s.assessment(1);
    s.comment(101, 'f.a');
    s.green(101, 'f.b', 'f.c');
    s.membership(2);
    s.assessment(2);
    s.green(102, ...ASSESSED);
    s.membership(3);
    s.assessment(3);
    s.grey(103, 'f.a', 'f.b', 'f.c');

    const closeOnce = async (at: Date) => {
      const { timelines } = await s.run(at);
      expect(timelines).toMatchObject([
        {
          marker: 'recorded',
          counts: {
            returned: 1,
            quality_assessed: 1,
            not_finished: 1,
            skipped: 0,
            failed: 0,
          },
        },
      ]);
      // The same outcomes by the same rules, and one marker per close.
      expect(s.world.assessments.map((a) => a.status)).toEqual([
        'returned',
        'quality_assessed',
        'pending',
      ]);
      expect(
        s.world.memberships.map((m) => (m.roundOneUnfinishedAt ?? null) !== null),
      ).toEqual([false, false, true]);
      expect(s.store.markers).toHaveLength(1);
      expect(
        s.world.releases.map((r) => [r.timelineResultId, r.outcome]),
      ).toEqual([
        [1, 'not_qaed'],
        [2, 'qaed'],
      ]);
    };

    await closeOnce(CLOSED_AT);
    reopen(NEW_CLOSE);
    await closeOnce(NEW_CLOSED_AT);
    reopen(SECOND_CLOSE);
    await closeOnce(SECOND_CLOSED_AT);

    // Three closes, two results ended each time: six close audit rows, never a double end inside one close.
    expect(
      s.world.audits.filter((a) => a.action.startsWith('close_')),
    ).toHaveLength(6);
  });

  it('DD-13: the marker is written only while step 1 is closed: a reopen that commits after the last membership and before the marker leaves none', async () => {
    const s = setup();
    s.membership(1);
    s.assessment(1);
    s.green(101, ...ASSESSED);
    const record = s.store.recordClose.bind(s.store);
    s.store.recordClose = (marker) => {
      moveStepOne(s, NEW_CLOSE);
      return record(marker);
    };

    const { timelines } = await s.run();

    expect(s.world.assessments[0]!.status).toBe('quality_assessed');
    expect(timelines[0]!.marker).not.toBe('recorded');
    expect(s.store.markers).toEqual([]);
  });
});
