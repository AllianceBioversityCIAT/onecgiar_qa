// @akili-spec changes/move-ahead-early-step-two
import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConfigItem } from '../admin-config/field-config/field-config-diff.js';
import type { RomeMinute } from '../admin-config/rome-date.js';
import { CatalogService } from '../users/catalogs/catalog.service.js';
import {
  FakeFieldConfigEffective,
  InMemoryAssessmentWorld,
  InMemoryTimelineLoads,
  type FakeTimeline,
} from '../../test/support/in-memory-assessment.js';
import {
  InMemoryStepCloseStore,
  InMemoryStepCloseUnitOfWork,
} from '../../test/support/in-memory-step-close.js';
import {
  InMemoryStepTwoMoveStore,
  InMemoryStepTwoMoveTransactions,
} from '../../test/support/in-memory-step-two-move.js';
import type { EmailClient } from '../notifications/email.client.js';
import { StepCloseService } from './step-close.service.js';
import { StepTwoMoveService } from './step-two-move.service.js';
import { StepTwoMoveUnitOfWork } from './step-two-move.unit-of-work.js';

// MAS-R-2, MAS-R-5 and MAS-NFR-2 over the service and the unit of work, on the
// in-memory world (the fake has the same conditional end UPDATE and UNIQUE
// release as the database; its transaction puts every write back when the work
// throws). Every refusal is proved TWICE: the code, and that NOTHING was
// written: `written()` is the whole observable state of the world (ends,
// releases, audits, comment visibility, stamps, move rows, kept keys), and a
// refusal leaves it equal to what it was before. Step 1 runs 1 to 10 Dec 2026,
// step 2 (programs) 11 to 20 Dec.

const minute = (value: string) => value as RomeMinute;
const T = (value: string) => new Date(value);

const IN_STEP_1 = T('2026-12-05T10:00:00Z');
const FINISH = T('2026-12-04T10:00:00Z');
const BEFORE = T('2026-12-04T09:00:00Z');
const AFTER = T('2026-12-04T11:00:00Z');
/** 11 Dec 00:00 Rome: step 1 is closed. */
const CLOSED_AT = T('2026-12-11T00:00:07.700Z');
const FIELDS = ['f.a', 'f.b'];
const KP = 'knowledge_product';
const INNOVATION = 'innovation_development';
const SP02 = 2;
const SP03 = 3;
const ADMIN_ID = 77;

const steps = () => [
  {
    position: 1,
    name: 'Assessors',
    audience: 'assessors' as const,
    opensAt: minute('2026-12-01T09:00'),
    closesAt: minute('2026-12-10T17:00'),
  },
  {
    position: 2,
    name: 'Programs',
    audience: 'programs' as const,
    opensAt: minute('2026-12-11T09:00'),
    closesAt: minute('2026-12-20T17:00'),
  },
];

const items = (type: string): ConfigItem[] =>
  FIELDS.map((fieldKey) => ({
    resultTypeKey: type,
    fieldKey,
    visibility: 'assessed',
    isCore: false,
    isAiInput: false,
  }));

const idle = () =>
  Promise.resolve({ attempted: 0, sent: 0, refused: 0, stillPending: 0 });

function setup(options: { now?: Date; timeline?: Partial<FakeTimeline> } = {}) {
  const world = new InMemoryAssessmentWorld();
  world.users.push({ id: ADMIN_ID, nickname: 'admin-one' });
  world.timelines.push({
    id: 1,
    name: 'Official',
    kind: 'official',
    steps: steps(),
    ...options.timeline,
  });
  world.versionItems[1] = { [KP]: items(KP), [INNOVATION]: items(INNOVATION) };
  world.fieldConfigItems[KP] = items(KP);
  world.fieldConfigItems[INNOVATION] = items(INNOVATION);
  const store = new InMemoryStepTwoMoveStore(world);
  const transactions = new InMemoryStepTwoMoveTransactions(world);
  const dispatch = vi.fn(idle);
  const fieldConfig = new FakeFieldConfigEffective(world);
  const service = new StepTwoMoveService(
    store,
    fieldConfig,
    () => options.now ?? IN_STEP_1,
    {
      listSciencePrograms: () => Promise.resolve([]),
    } as unknown as CatalogService,
    new StepTwoMoveUnitOfWork(transactions),
    { dispatch },
  );
  const close = new StepCloseService(
    new InMemoryStepCloseStore(world),
    new InMemoryStepCloseUnitOfWork(world),
    fieldConfig,
    new InMemoryTimelineLoads(world),
    { dispatch: vi.fn(idle) },
    {
      send: vi.fn(() => Promise.resolve('disabled')),
    } as unknown as EmailClient,
    { appUrl: null },
  );

  let nextId = 1;
  /**
   * One round-1 membership with its step-1 assessment. By default one reviewer
   * signed after the last change, and both Assessed fields are validated: the
   * close would end it quality assessed. `comment` makes it returned (one
   * live comment and the other field validated or not, by `green`).
   */
  const add = (
    opts: {
      programId?: number;
      type?: string;
      reviewers?: Array<{
        signedAt: Date | null;
        lastChangeAt: Date | null;
      }>;
      green?: string[];
      comment?: string;
      opened?: boolean;
    } = {},
  ) => {
    const {
      programId = SP02,
      type = KP,
      reviewers = [{ signedAt: FINISH, lastChangeAt: BEFORE }],
      green = FIELDS,
      comment,
      opened = true,
    } = opts;
    const id = nextId++;
    world.memberships.push({
      id,
      timelineId: 1,
      resultCode: 6000 + id,
      title: null,
      programId,
      resultTypeKey: type,
      resultId: 9000 + id,
    });
    if (opened) {
      world.assessments.push({
        id: 100 + id,
        membershipId: id,
        stepPosition: 1,
        status: 'pending',
        fieldConfigVersion: 1,
      });
      reviewers.forEach((r, i) =>
        world.reviewers.push({
          assessmentId: 100 + id,
          userId: 10 + i,
          asAdmin: false,
          firstAt: BEFORE,
          lastAt: FINISH,
          lastChangeAt: r.lastChangeAt,
          signedAt: r.signedAt,
        }),
      );
      for (const fieldKey of green) {
        world.validations.push({
          assessmentId: 100 + id,
          fieldKey,
          validated: true,
        });
      }
      if (comment !== undefined) {
        world.comments.push({
          assessmentId: 100 + id,
          authorId: 10,
          state: 'open',
          fieldKey: comment,
        });
      }
    }
    return id;
  };

  /** Everything a move or a close can change, as plain data. */
  const written = () =>
    JSON.parse(
      JSON.stringify({
        assessments: world.assessments,
        releases: world.releases,
        audits: world.audits,
        comments: world.comments.map((c) => c.visibleToProgramAt ?? null),
        memberships: world.memberships.map((m) => ({
          id: m.id,
          moved: m.movedToStepTwoAt ?? null,
          move: m.stepTwoMoveId ?? null,
          keys: m.roundOneUnreviewedKeys ?? null,
          unfinished: m.roundOneUnfinishedAt ?? null,
        })),
        moves: world.stepTwoMoves,
        endUpdates: world.endUpdatesMatched,
      }),
    ) as unknown;

  const ctx = { actorId: ADMIN_ID, requestId: 'req-1' };
  const move = (cells: Array<[number, string]>) =>
    service.move(
      ctx,
      1,
      cells.map(([programId, resultTypeKey]) => ({ programId, resultTypeKey })),
    );
  return {
    world,
    store,
    transactions,
    service,
    close,
    dispatch,
    add,
    written,
    move,
  };
}

/** The refusal an HTTP exception carries: status, catalog code and `cells`. */
async function refusal(promise: Promise<unknown>) {
  const error = (await promise.then(
    () => {
      throw new Error('expected a refusal');
    },
    (caught: unknown) => caught,
  )) as {
    getStatus: () => number;
    getResponse: () => { code?: string; cells?: unknown };
  };
  return {
    status: error.getStatus(),
    code: error.getResponse().code,
    cells: error.getResponse().cells,
  };
}

beforeEach(() => {
  for (const level of ['log', 'warn', 'error'] as const) {
    vi.spyOn(Logger.prototype, level).mockImplementation(() => undefined);
  }
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('MAS-R-2 Move SP02 Knowledge products: only the chosen cell ends', () => {
  function mixed() {
    const s = setup();
    // SP02 KP: one returned (a live comment, the other field validated), two quality assessed.
    const returned = s.add({ comment: 'f.a', green: ['f.b'] });
    const qaed1 = s.add();
    const qaed2 = s.add();
    // Ready but NOT chosen: another program, another type.
    const otherProgram = s.add({ programId: SP03 });
    const otherType = s.add({ type: INNOVATION });
    // Not ready and not chosen.
    const notSigned = s.add({
      programId: SP03,
      type: INNOVATION,
      reviewers: [{ signedAt: null, lastChangeAt: BEFORE }],
    });
    return { ...s, returned, qaed1, qaed2, otherProgram, otherType, notSigned };
  }

  it('ends each candidate returned or quality assessed, with the counts, the move id and who/when/cells recorded', async () => {
    const m = mixed();

    const result = await m.move([[SP02, KP]]);

    expect(result).toEqual({
      id: 1,
      counts: { returned: 1, qualityAssessed: 2 },
      cells: [{ programId: SP02, resultTypeKey: KP }],
    });
    const status = (membershipId: number) =>
      m.world.assessments.find((a) => a.membershipId === membershipId)!.status;
    expect(status(m.returned)).toBe('returned');
    expect(status(m.qaed1)).toBe('quality_assessed');
    expect(status(m.qaed2)).toBe('quality_assessed');
    // The move row: who, when, the cells and the counts (MAS-NFR-3, MAS-R-7).
    expect(m.world.stepTwoMoves).toEqual([
      {
        id: 1,
        timelineId: 1,
        cells: [{ programId: SP02, resultTypeKey: KP }],
        counts: { returned: 1, qualityAssessed: 2 },
        movedBy: ADMIN_ID,
        movedAt: IN_STEP_1,
        requestId: 'req-1',
      },
    ]);
    // Each ended membership carries the time and the move id.
    for (const id of [m.returned, m.qaed1, m.qaed2]) {
      const row = m.world.memberships.find((x) => x.id === id)!;
      expect(row.movedToStepTwoAt).toEqual(IN_STEP_1);
      expect(row.stepTwoMoveId).toBe(1);
    }
  });

  it('ends them exactly as the close does: system actor, close_* audit, one release each, comments visible to the program', async () => {
    const m = mixed();

    await m.move([[SP02, KP]]);

    const requestId = `step-two-move-1-${IN_STEP_1.getTime()}`;
    const ended = m.world.assessments.filter((a) => a.status !== 'pending');
    expect(ended).toHaveLength(3);
    for (const a of ended) {
      expect(a.finishedBy).toBeNull();
      expect(a.endedBySystem).toBe(true);
      expect(a.finishedAt).toEqual(IN_STEP_1);
    }
    expect(
      m.world.audits.map((a) => [a.assessmentId, a.actorId, a.action]),
    ).toEqual([
      [101, null, 'close_returned'],
      [102, null, 'close_quality_assessed'],
      [103, null, 'close_quality_assessed'],
    ]);
    expect(m.world.audits.every((a) => a.requestId === requestId)).toBe(true);
    expect(
      m.world.releases.map((r) => [r.assessmentId, r.outcome, r.status]),
    ).toEqual([
      [101, 'not_qaed', 'pending'],
      [102, 'qaed', 'pending'],
      [103, 'qaed', 'pending'],
    ]);
    expect(m.world.comments[0]!.visibleToProgramAt).toEqual(IN_STEP_1);
    // The kept unreviewed list is empty for each: a comment or a green field covers both fields.
    expect(
      [m.returned, m.qaed1, m.qaed2].map(
        (id) =>
          m.world.memberships.find((x) => x.id === id)!.roundOneUnreviewedKeys,
      ),
    ).toEqual([[], [], []]);
    // The Reporting release is told after the commit, once.
    expect(m.dispatch).toHaveBeenCalledTimes(1);
  });

  it('keeps the fields nobody reviewed with the end, as the close does (FR-12)', async () => {
    const s = setup();
    const id = s.add({ comment: 'f.a', green: [] });

    await s.move([[SP02, KP]]);

    expect(
      s.world.memberships.find((m) => m.id === id)!.roundOneUnreviewedKeys,
    ).toEqual(['f.b']);
  });

  it('MUST NOT end, release or change any result of a cell that was not chosen: nothing of them is written, no release row', async () => {
    const m = mixed();
    const untouched = (id: number) =>
      JSON.stringify([
        m.world.assessments.find((a) => a.membershipId === id),
        m.world.memberships.find((x) => x.id === id),
        m.world.comments.filter((c) => c.assessmentId === 100 + id),
        m.world.validations.filter((v) => v.assessmentId === 100 + id),
        m.world.reviewers.filter((r) => r.assessmentId === 100 + id),
      ]);
    const before = [m.otherProgram, m.otherType, m.notSigned].map(untouched);

    await m.move([[SP02, KP]]);

    expect([m.otherProgram, m.otherType, m.notSigned].map(untouched)).toEqual(
      before,
    );
    for (const id of [m.otherProgram, m.otherType, m.notSigned]) {
      expect(
        m.world.assessments.find((a) => a.membershipId === id)!.status,
      ).toBe('pending');
      expect(m.world.releases.some((r) => r.timelineResultId === id)).toBe(
        false,
      );
      expect(m.world.audits.some((a) => a.assessmentId === 100 + id)).toBe(
        false,
      );
      expect(
        m.world.memberships.find((x) => x.id === id)!.movedToStepTwoAt ?? null,
      ).toBeNull();
    }
    // Three releases, one per moved result, and no other.
    expect(m.world.releases).toHaveLength(3);
  });

  it('never ends a candidate of an unchosen cell even when the read hands one over: the unit of work keeps the cell filter itself', async () => {
    const m = mixed();
    // The unit of work called directly, with every candidate Assessed-judged beforehand and a read that ignores the cells.
    const everyCell: Array<{ programId: number; resultTypeKey: string }> = [
      { programId: SP02, resultTypeKey: KP },
      { programId: SP03, resultTypeKey: KP },
      { programId: SP02, resultTypeKey: INNOVATION },
      { programId: SP03, resultTypeKey: INNOVATION },
    ];
    const unfiltered = new InMemoryStepTwoMoveTransactions(m.world);
    const run = unfiltered.run.bind(unfiltered);
    unfiltered.run = (work) =>
      run((repositories) =>
        work({
          ...repositories,
          moves: {
            lockTimeline: (id) => repositories.moves.lockTimeline(id),
            insertMove: (move) => repositories.moves.insertMove(move),
            stampMoved: (ids, id, at) =>
              repositories.moves.stampMoved(ids, id, at),
            findCandidatesOfCells: (timelineId) =>
              repositories.moves.findCandidatesOfCells(timelineId, everyCell),
          },
        }),
      );
    const keys = new Map(
      m.world.memberships.map((row) => [
        row.id,
        { assessmentId: 100 + row.id, fieldConfigVersion: 1, keys: FIELDS },
      ]),
    );

    await new StepTwoMoveUnitOfWork(unfiltered).move({
      timelineId: 1,
      actorId: ADMIN_ID,
      requestId: null,
      now: IN_STEP_1,
      cells: [{ programId: SP02, resultTypeKey: KP }],
      assessedKeys: keys,
    });

    expect(
      m.world.assessments
        .filter((a) => a.status !== 'pending')
        .map((a) => a.membershipId),
    ).toEqual([m.returned, m.qaed1, m.qaed2]);
    expect(m.world.releases).toHaveLength(3);
    for (const id of [m.otherProgram, m.otherType]) {
      expect(
        m.world.memberships.find((x) => x.id === id)!.movedToStepTwoAt ?? null,
      ).toBeNull();
    }
  });

  it('moves several chosen cells in one move and records them all', async () => {
    const m = mixed();

    const result = await m.move([
      [SP03, KP],
      [SP02, KP],
    ]);

    expect(result.counts).toEqual({ returned: 1, qualityAssessed: 3 });
    expect(m.world.stepTwoMoves[0]!.cells).toEqual([
      { programId: SP03, resultTypeKey: KP },
      { programId: SP02, resultTypeKey: KP },
    ]);
  });
});

describe('MAS-R-2 parity: a move ends a result exactly as the step-1 close would', () => {
  it('leaves the same ends, releases, audit rows, visibility and kept keys as the close does on the same results', async () => {
    const seed = (s: ReturnType<typeof setup>) => {
      s.add({ comment: 'f.a', green: [] });
      s.add({ comment: 'f.a', green: ['f.b'] });
      s.add();
    };
    const moved = setup();
    seed(moved);
    const closed = setup();
    seed(closed);

    await moved.move([[SP02, KP]]);
    const run = await closed.close.run(CLOSED_AT);
    expect(run.timelines[0]!.counts).toMatchObject({
      returned: 2,
      quality_assessed: 1,
    });

    const shape = (w: InMemoryAssessmentWorld) => ({
      assessments: w.assessments.map((a) => ({
        id: a.id,
        status: a.status,
        by: a.finishedBy ?? null,
        system: a.endedBySystem ?? false,
      })),
      releases: w.releases,
      audits: w.audits.map((a) => ({
        assessmentId: a.assessmentId,
        actorId: a.actorId,
        action: a.action,
      })),
      visible: w.comments.map((c) => (c.visibleToProgramAt ?? null) !== null),
      keys: w.memberships.map((m) => m.roundOneUnreviewedKeys),
    });
    // The instants differ (the move ran at step 1, the close at its end): compare shapes, not instants.
    const strip = (releases: Array<{ at: Date }>) =>
      releases.map(({ at: _at, ...rest }) => rest);
    const a = shape(moved.world);
    const b = shape(closed.world);
    expect({ ...a, releases: strip(a.releases) }).toEqual({
      ...b,
      releases: strip(b.releases),
    });
  });
});

describe('MAS-R-2 A cell stopped being ready (D3): readiness is judged again under the lock', () => {
  it('409 naming the cell and NOTHING written for any cell when an assessor edited a result after the matrix was read', async () => {
    const s = setup();
    const target = s.add({ programId: SP02 });
    s.add({ programId: SP02 });
    s.add({ programId: SP03 });
    const before = s.written();
    // Between the read and the lock an assessor changes a field after their Finish.
    s.transactions.beforeLock = () => {
      s.world.reviewers.find(
        (r) => r.assessmentId === 100 + target,
      )!.lastChangeAt = AFTER;
    };

    const refused = await refusal(
      s.move([
        [SP03, KP],
        [SP02, KP],
      ]),
    );

    expect(refused).toEqual({
      status: 409,
      code: 'EARLY_CELLS_NOT_READY',
      cells: [{ programId: SP02, resultTypeKey: KP }],
    });
    // The other chosen cell was ready and is NOT moved either: no end, release, audit, stamp or move row.
    expect(s.written()).toEqual(before);
    expect(s.world.releases).toEqual([]);
    expect(s.world.stepTwoMoves).toEqual([]);
    expect(s.dispatch).not.toHaveBeenCalled();
  });

  it('409 and nothing written when a result is added to the cell between the read and the move (nobody opened it)', async () => {
    const s = setup();
    s.add();
    const before = s.written();
    s.transactions.beforeLock = () => {
      s.add({ opened: false });
    };

    const refused = await refusal(s.move([[SP02, KP]]));

    expect(refused).toMatchObject({
      status: 409,
      code: 'EARLY_CELLS_NOT_READY',
      cells: [{ programId: SP02, resultTypeKey: KP }],
    });
    expect(
      (s.written() as { assessments: unknown; releases: unknown }).releases,
    ).toEqual([]);
    expect(s.written()).toEqual({
      ...(before as object),
      memberships: [
        ...(before as { memberships: unknown[] }).memberships,
        { id: 2, moved: null, move: null, keys: null, unfinished: null },
      ],
    });
  });

  it('409 and nothing written when a result is ended by another path after the candidates were read and before its lock', async () => {
    const s = setup();
    s.add();
    const second = s.add();
    const before = s.written();
    let armed = true;
    s.world.beforeLockAssessment = () => {
      // The second assessment is ended (and its release queued elsewhere) just before this transaction locks it.
      if (!armed || s.world.assessments.every((a) => a.status !== 'pending'))
        return;
      armed = false;
      s.world.assessments.find((a) => a.membershipId === second)!.status =
        'returned';
    };

    const refused = await refusal(s.move([[SP02, KP]]));

    expect(refused).toMatchObject({
      status: 409,
      code: 'EARLY_CELLS_NOT_READY',
      cells: [{ programId: SP02, resultTypeKey: KP }],
    });
    expect(s.world.releases).toEqual([]);
    expect(s.world.stepTwoMoves).toEqual([]);
    expect(
      s.world.memberships.every((m) => (m.movedToStepTwoAt ?? null) === null),
    ).toBe(true);
    // Only the other path's own change (the assessment status) stays; the move wrote nothing else.
    expect({ ...(s.written() as object), assessments: null }).toEqual({
      ...(before as object),
      assessments: null,
    });
  });

  it('ends only the candidates left when another path ended one of the cell before the read: the cell is judged on what is open under the lock', async () => {
    const s = setup();
    const gone = s.add();
    const left = s.add();
    s.transactions.beforeLock = () => {
      s.world.assessments.find((a) => a.membershipId === gone)!.status =
        'returned';
    };

    const result = await s.move([[SP02, KP]]);

    expect(result.counts).toEqual({ returned: 0, qualityAssessed: 1 });
    expect(s.world.releases.map((r) => r.timelineResultId)).toEqual([left]);
  });
});

describe('MAS-R-2 Not ready, unknown or out of scope', () => {
  it('409 naming each such cell (in the order sent) and nothing written, even for the ready cell chosen with them', async () => {
    const s = setup();
    s.add({ programId: SP02 });
    // Not Assessed: one reviewer never signed.
    s.add({
      programId: SP03,
      reviewers: [
        { signedAt: FINISH, lastChangeAt: BEFORE },
        { signedAt: null, lastChangeAt: BEFORE },
      ],
    });
    // Would not finish: Assessed, but unreviewed fields and no live comment.
    s.add({ programId: SP03, type: INNOVATION, green: ['f.a'] });
    // Never opened.
    s.add({ programId: 4, opened: false });
    const before = s.written();

    const refused = await refusal(
      s.move([
        [SP03, INNOVATION],
        [SP02, KP],
        [99, KP], // unknown or out of the timeline's scope: no candidate
        [SP03, KP],
        [4, KP],
      ]),
    );

    expect(refused).toEqual({
      status: 409,
      code: 'EARLY_CELLS_NOT_READY',
      cells: [
        { programId: SP03, resultTypeKey: INNOVATION },
        { programId: 99, resultTypeKey: KP },
        { programId: SP03, resultTypeKey: KP },
        { programId: 4, resultTypeKey: KP },
      ],
    });
    expect(s.written()).toEqual(before);
    expect(s.dispatch).not.toHaveBeenCalled();
  });
});

describe('MAS-R-2 Wrong moment', () => {
  const moments: Array<[string, Date, string]> = [
    [
      'step 1 has not opened yet',
      T('2026-11-30T10:00:00Z'),
      'EARLY_STEP_NOT_ASSESSORS',
    ],
    [
      'step 1 closed and step 2 is upcoming or in progress',
      T('2026-12-12T10:00:00Z'),
      'EARLY_STEP_NOT_ASSESSORS',
    ],
    ['the timeline closed', T('2026-12-21T10:00:00Z'), 'LOADS_WINDOW_CLOSED'],
  ];
  for (const [name, now, code] of moments) {
    it(`409 ${code} when ${name}, and nothing written, not even a transaction`, async () => {
      const s = setup({ now });
      s.add();
      const before = s.written();

      const refused = await refusal(s.move([[SP02, KP]]));

      expect(refused).toMatchObject({ status: 409, code });
      expect(s.written()).toEqual(before);
      expect(s.world.transactions).toBe(0);
      expect(s.dispatch).not.toHaveBeenCalled();
    });
  }

  it('409 CYCLES_CLOSED when the cycle is closed', async () => {
    const s = setup({ timeline: { cycleStatus: 'closed' } });
    s.add();
    const before = s.written();

    const refused = await refusal(s.move([[SP02, KP]]));

    expect(refused).toMatchObject({ status: 409, code: 'CYCLES_CLOSED' });
    expect(s.written()).toEqual(before);
  });

  it('409 EARLY_NO_PROGRAMS_STEP when the timeline has no programs step, and nothing written', async () => {
    const s = setup({ timeline: { steps: [steps()[0]!] } });
    s.add();
    const before = s.written();

    const refused = await refusal(s.move([[SP02, KP]]));

    expect(refused).toMatchObject({
      status: 409,
      code: 'EARLY_NO_PROGRAMS_STEP',
    });
    expect(s.written()).toEqual(before);
    expect(s.world.transactions).toBe(0);
  });

  it('404 when the timeline does not exist, and nothing written', async () => {
    const s = setup();
    s.add();
    const before = s.written();

    const refused = await refusal(
      s.service.move({ actorId: ADMIN_ID, requestId: 'req-1' }, 99, [
        { programId: SP02, resultTypeKey: KP },
      ]),
    );

    expect(refused.status).toBe(404);
    expect(s.written()).toEqual(before);
  });

  it('judges the gate again under the lock: step 1 closing between the read and the lock refuses with nothing written', async () => {
    const s = setup();
    s.add();
    const before = s.written();
    let calls = 0;
    // The timeline is edited after the service read it (a timeline edit takes the row first, so the lock sees it): step 1 now ended at 10:30 Rome, 30 minutes before the move.
    s.transactions.beforeLock = () => {
      s.world.timelines[0]!.steps = [
        { ...steps()[0]!, closesAt: minute('2026-12-05T10:30') },
        { ...steps()[1]!, opensAt: minute('2026-12-05T10:31') },
      ];
      calls += 1;
    };

    const refused = await refusal(s.move([[SP02, KP]]));

    expect(calls).toBe(1);
    expect(refused).toMatchObject({
      status: 409,
      code: 'EARLY_STEP_NOT_ASSESSORS',
    });
    expect(s.written()).toEqual(before);
  });
});

describe('MAS-R-2 A second move on the same cell', () => {
  it('409 with the cell, no second release and no second audit row', async () => {
    const s = setup();
    s.add();
    s.add({ comment: 'f.a', green: ['f.b'] });
    await s.move([[SP02, KP]]);
    const after = s.written();

    const refused = await refusal(s.move([[SP02, KP]]));

    expect(refused).toEqual({
      status: 409,
      code: 'EARLY_CELLS_NOT_READY',
      cells: [{ programId: SP02, resultTypeKey: KP }],
    });
    expect(s.written()).toEqual(after);
    expect(s.world.releases).toHaveLength(2);
    expect(s.world.audits).toHaveLength(2);
    expect(s.world.stepTwoMoves).toHaveLength(1);
  });
});

describe('MAS-R-2 Two admins at once / MAS-NFR-2: a result ends once', () => {
  it('two moves of the same cell that both read the assessment pending: one ends it, the other rolls back whole (a 0-row end is never swallowed)', async () => {
    const s = setup();
    s.add();
    // Both transactions read `pending` together, as without a row lock: only the conditional end UPDATE decides.
    s.world.holdLockUntil = 2;

    const outcomes = await Promise.allSettled([
      s.move([[SP02, KP]]),
      s.move([[SP02, KP]]),
    ]);

    expect(outcomes.filter((o) => o.status === 'fulfilled')).toHaveLength(1);
    const lost = outcomes.find(
      (o) => o.status === 'rejected',
    ) as PromiseRejectedResult;
    expect((lost.reason as { getStatus: () => number }).getStatus()).toBe(409);
    expect(s.world.releases).toHaveLength(1);
    expect(s.world.audits).toHaveLength(1);
    expect(s.world.stepTwoMoves).toHaveLength(1);
    expect(s.world.memberships[0]!.stepTwoMoveId).toBe(1);
  });

  it('a move and the step-1 close of the same result at the same time: it ends once, one release, one audit row', async () => {
    const s = setup();
    s.add();
    s.world.holdLockUntil = 2;

    const [moved, closed] = await Promise.allSettled([
      s.move([[SP02, KP]]),
      s.close.run(CLOSED_AT),
    ]);

    // The close never throws on a lost race: it counts the row skipped. The move that loses rolls back whole.
    expect(closed.status).toBe('fulfilled');
    expect(s.world.releases).toHaveLength(1);
    expect(s.world.audits).toHaveLength(1);
    expect(
      s.world.assessments.filter((a) => a.status !== 'pending'),
    ).toHaveLength(1);
    if (moved.status === 'fulfilled') {
      expect(s.world.stepTwoMoves).toHaveLength(1);
    } else {
      expect(s.world.stepTwoMoves).toEqual([]);
      expect(s.world.memberships[0]!.movedToStepTwoAt ?? null).toBeNull();
    }
  });
});

describe('MAS-R-2 a deadlock is retried', () => {
  it('runs the whole move again, once, after a deadlock victim rolled back', async () => {
    const s = setup();
    s.add();
    s.transactions.deadlocks = 1;

    const result = await s.move([[SP02, KP]]);

    expect(result.counts).toEqual({ returned: 0, qualityAssessed: 1 });
    expect(s.world.releases).toHaveLength(1);
    expect(s.world.stepTwoMoves).toHaveLength(1);
  });
});

describe('MAS-R-5 the step-1 close skips what a move already ended', () => {
  it('ends the cells left in step 1 as today and never ends or releases a moved result twice', async () => {
    const s = setup();
    const movedKp = s.add();
    const movedKp2 = s.add({ comment: 'f.a', green: ['f.b'] });
    const left = s.add({ programId: SP03 });
    const leftComment = s.add({
      programId: SP03,
      comment: 'f.a',
      green: ['f.b'],
    });
    await s.move([[SP02, KP]]);
    const afterMove = s.world.assessments.filter(
      (a) => a.status !== 'pending',
    ).length;
    expect(afterMove).toBe(2);

    const run = await s.close.run(CLOSED_AT);

    // The close walked only the two left results.
    expect(run.timelines[0]!.counts).toMatchObject({
      returned: 1,
      quality_assessed: 1,
      not_finished: 0,
      failed: 0,
    });
    const releaseOf = (id: number) =>
      s.world.releases.filter((r) => r.timelineResultId === id);
    expect(releaseOf(movedKp)).toHaveLength(1);
    expect(releaseOf(movedKp2)).toHaveLength(1);
    expect(releaseOf(left)).toHaveLength(1);
    expect(releaseOf(leftComment)).toHaveLength(1);
    expect(s.world.releases).toHaveLength(4);
    // Audit rows: one per result, the moved ones still stamped at the move's instant.
    expect(
      s.world.audits
        .map((a) => a.assessmentId)
        .sort((x, y) => (x ?? 0) - (y ?? 0)),
    ).toEqual([101, 102, 103, 104]);
    expect(
      s.world.assessments.find((a) => a.membershipId === movedKp)!.finishedAt,
    ).toEqual(IN_STEP_1);
    expect(
      s.world.assessments.find((a) => a.membershipId === left)!.finishedAt,
    ).toEqual(new Date('2026-12-11T00:00:07.000Z'));
    // The moved results keep their stamp; the left ones never get one.
    expect(s.world.memberships.map((m) => m.stepTwoMoveId ?? null)).toEqual([
      1,
      1,
      null,
      null,
    ]);
  });
});

describe('MAS-R-7 the history', () => {
  it('lists the moves newest first with who, when, the cells and the counts', async () => {
    const s = setup();
    s.add();
    s.add({ programId: SP03 });
    await s.move([[SP02, KP]]);
    await s.move([[SP03, KP]]);

    const history = await s.service.history(1);

    expect(history.map((m) => m.id)).toEqual([2, 1]);
    expect(history[1]).toEqual({
      id: 1,
      movedAt: IN_STEP_1,
      movedBy: { id: ADMIN_ID, nickname: 'admin-one' },
      cells: [{ programId: SP02, resultTypeKey: KP }],
      counts: { returned: 0, qualityAssessed: 1 },
    });
  });

  it('404 for a timeline that does not exist', async () => {
    const s = setup();
    expect((await refusal(s.service.history(99))).status).toBe(404);
  });
});
