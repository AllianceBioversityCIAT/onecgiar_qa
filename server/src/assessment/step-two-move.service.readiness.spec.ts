// @akili-spec changes/move-ahead-early-step-two
import { describe, expect, it } from 'vitest';
import type { ConfigItem } from '../admin-config/field-config/field-config-diff.js';
import type { RomeMinute } from '../admin-config/rome-date.js';
import { CatalogService } from '../users/catalogs/catalog.service.js';
import {
  FakeFieldConfigEffective,
  InMemoryAssessmentWorld,
  type FakeMembership,
  type FakeTimeline,
} from '../../test/support/in-memory-assessment.js';
import { InMemoryStepTwoMoveStore } from '../../test/support/in-memory-step-two-move.js';
import type { StepTwoMoveUnitOfWork } from './step-two-move.unit-of-work.js';
import { StepTwoMoveService } from './step-two-move.service.js';

// MAS-R-1 over the service: the in-memory world stands in for the store and the
// field configuration, the clock is moved by each test. Expected counts are the
// requirement's scenarios, written out. The cells are read for EVERY time
// reason (the matrix is returned also when no move is possible).

const minute = (value: string) => value as RomeMinute;
const T = (value: string) => new Date(value);

const IN_STEP_1 = T('2026-12-05T10:00:00Z');
const FINISH = T('2026-12-04T10:00:00Z');
const BEFORE = T('2026-12-04T09:00:00Z');
const AFTER = T('2026-12-04T11:00:00Z');
const FIELDS = ['f.a', 'f.b'];
const KP = 'knowledge_product';
const INNOVATION = 'innovation_development';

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

function setup(
  now: Date = IN_STEP_1,
  timeline: Partial<FakeTimeline> = {},
  catalog: CatalogService = {
    listSciencePrograms: () =>
      Promise.resolve([
        { id: 2, code: 'SP02', name: 'Program 2' },
        { id: 3, code: 'SP03', name: 'Program 3' },
      ]),
  } as unknown as CatalogService,
) {
  const world = new InMemoryAssessmentWorld();
  world.timelines.push({
    id: 1,
    name: 'Official',
    kind: 'official',
    steps: steps(),
    ...timeline,
  });
  world.versionItems[1] = { [KP]: items(KP), [INNOVATION]: items(INNOVATION) };
  const store = new InMemoryStepTwoMoveStore(world);
  const service = new StepTwoMoveService(
    store,
    new FakeFieldConfigEffective(world),
    () => now,
    catalog,
    // The readiness never moves: the write collaborators are not reached.
    {} as StepTwoMoveUnitOfWork,
    { dispatch: () => Promise.reject(new Error('never dispatched')) },
  );
  let nextId = 1;
  /**
   * One round-1 membership with its step-1 assessment. `reviewers` are the rows
   * of the assessment; `green` lists the validated fields (both by default, so
   * the close would end it quality assessed).
   */
  const add = (
    options: {
      programId?: number;
      type?: string;
      reviewers?: Array<{
        signedAt: Date | null;
        lastChangeAt: Date | null;
        asAdmin?: boolean;
      }>;
      green?: string[];
      comment?: string;
      opened?: boolean;
    } & Partial<FakeMembership> = {},
  ) => {
    const {
      programId = 3,
      type = KP,
      reviewers = [{ signedAt: FINISH, lastChangeAt: BEFORE }],
      green = FIELDS,
      comment,
      opened = true,
      ...membership
    } = options;
    const id = nextId++;
    world.memberships.push({
      id,
      timelineId: 1,
      resultCode: 6000 + id,
      title: null,
      programId,
      resultTypeKey: type,
      resultId: 9000 + id,
      ...membership,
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
          asAdmin: r.asAdmin ?? false,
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
  return { world, store, service, add };
}

describe('StepTwoMoveService.readiness (MAS-R-1)', () => {
  it('Knowledge products all Assessed: SP02 and SP03 cells ready, SP03 Innovation development not, with one not Assessed; a move is possible', async () => {
    const { service, add } = setup();
    add({ programId: 2 });
    add({ programId: 2 });
    add({ programId: 3 });
    add({ programId: 3, type: INNOVATION });
    add({
      programId: 3,
      type: INNOVATION,
      reviewers: [{ signedAt: null, lastChangeAt: BEFORE }],
    });

    const view = await service.readiness(1);

    expect(view).toEqual({
      available: true,
      target: { round: 1, stepPosition: 2, stepName: 'Programs' },
      cells: [
        {
          programId: 2,
          programCode: 'SP02',
          resultTypeKey: KP,
          assessed: 2,
          notAssessed: 0,
          wouldNotFinish: 0,
          moved: 0,
          ready: true,
        },
        {
          programId: 3,
          programCode: 'SP03',
          resultTypeKey: INNOVATION,
          assessed: 1,
          notAssessed: 1,
          wouldNotFinish: 0,
          moved: 0,
          ready: false,
        },
        {
          programId: 3,
          programCode: 'SP03',
          resultTypeKey: KP,
          assessed: 1,
          notAssessed: 0,
          wouldNotFinish: 0,
          moved: 0,
          ready: true,
        },
      ],
      totals: { assessed: 4, notAssessed: 1, wouldNotFinish: 0, moved: 0 },
    });
  });

  it('a result worked on by one assessor who gave Finish counts as Assessed (two is never required)', async () => {
    const { service, add } = setup();
    add({ reviewers: [{ signedAt: FINISH, lastChangeAt: BEFORE }] });
    expect((await service.readiness(1)).cells[0]).toMatchObject({
      assessed: 1,
      ready: true,
    });
  });

  it('an auto-validated, a not-in-QA, an ended and a not-finished result are not candidates', async () => {
    const { service, add } = setup();
    add({ programId: 3, status: 'auto_validated' });
    add({ programId: 3, status: 'not_in_qa' });
    add({ programId: 3, ended: true });
    add({ programId: 3, roundOneUnfinishedAt: FINISH });
    add({ programId: 3, round: 2 });
    expect((await service.readiness(1)).cells).toEqual([]);
  });

  it('shared assessment half done: one of two writers gave Finish, or one changed it after their Finish: not Assessed, cell not ready', async () => {
    const { service, add } = setup();
    add({
      programId: 2,
      reviewers: [
        { signedAt: FINISH, lastChangeAt: BEFORE },
        { signedAt: null, lastChangeAt: BEFORE },
      ],
    });
    add({
      programId: 3,
      reviewers: [{ signedAt: FINISH, lastChangeAt: AFTER }],
    });
    const { cells } = await service.readiness(1);
    expect(cells).toEqual([
      expect.objectContaining({ programId: 2, notAssessed: 1, ready: false }),
      expect.objectContaining({ programId: 3, notAssessed: 1, ready: false }),
    ]);
  });

  it('an Admin who acted as an Assessor and never gave Finish still blocks: the Admin row is a reviewer row like any other (DD-3)', async () => {
    const { service, add } = setup();
    add({
      reviewers: [
        { signedAt: FINISH, lastChangeAt: BEFORE },
        { signedAt: null, lastChangeAt: BEFORE, asAdmin: true },
      ],
    });
    expect((await service.readiness(1)).cells[0]).toMatchObject({
      assessed: 0,
      notAssessed: 1,
      ready: false,
    });
  });

  it('a result nobody opened is not Assessed', async () => {
    const { service, add } = setup();
    add({ opened: false });
    expect((await service.readiness(1)).cells[0]).toMatchObject({
      assessed: 0,
      notAssessed: 1,
      ready: false,
    });
  });

  it('would not finish: unreviewed fields and no live comment: the cell is not ready and the count shows it', async () => {
    const { service, add } = setup();
    add({ green: ['f.a'] });
    const view = await service.readiness(1);
    expect(view.cells[0]).toMatchObject({
      assessed: 0,
      wouldNotFinish: 1,
      notAssessed: 0,
      ready: false,
    });
    expect(view.totals.wouldNotFinish).toBe(1);
  });

  it('an Assessed result with a live comment would be returned: it counts as Assessed', async () => {
    const { service, add } = setup();
    add({ green: [], comment: 'f.a' });
    expect((await service.readiness(1)).cells[0]).toMatchObject({
      assessed: 1,
      wouldNotFinish: 0,
      ready: true,
    });
  });

  it('counts the results an earlier move already ended', async () => {
    const { service, add, world } = setup();
    add({ programId: 3 });
    const id = add({ programId: 3, ended: true, movedToStepTwoAt: FINISH });
    world.assessments.find((a) => a.membershipId === id)!.status = 'returned';
    const view = await service.readiness(1);
    expect(view.cells[0]).toMatchObject({ assessed: 1, moved: 1, ready: true });
    expect(view.totals.moved).toBe(1);
  });

  describe('Not in step 1: the matrix is returned and the answer says why, never an error', () => {
    const seeded = (now: Date, timeline: Partial<FakeTimeline> = {}) => {
      const s = setup(now, timeline);
      s.add({ programId: 3 });
      return s;
    };

    it('step 1 not started: STEP_NOT_ASSESSORS', async () => {
      const view = await seeded(T('2026-11-30T10:00:00Z')).service.readiness(1);
      expect(view).toMatchObject({
        available: false,
        reason: 'STEP_NOT_ASSESSORS',
      });
      expect(view.cells).toHaveLength(1);
    });

    it('step 1 closed (step 2 in force): STEP_NOT_ASSESSORS', async () => {
      const view = await seeded(T('2026-12-12T10:00:00Z')).service.readiness(1);
      expect(view).toMatchObject({
        available: false,
        reason: 'STEP_NOT_ASSESSORS',
      });
      expect(view.cells).toHaveLength(1);
    });

    it('no programs step: NO_PROGRAMS_STEP, target null', async () => {
      const view = await seeded(IN_STEP_1, {
        steps: [steps()[0]!],
      }).service.readiness(1);
      expect(view).toMatchObject({
        available: false,
        reason: 'NO_PROGRAMS_STEP',
        target: null,
      });
      expect(view.cells).toHaveLength(1);
    });

    it('after the last step: WINDOW_CLOSED', async () => {
      const view = await seeded(T('2026-12-21T10:00:00Z')).service.readiness(1);
      expect(view).toMatchObject({
        available: false,
        reason: 'WINDOW_CLOSED',
      });
      expect(view.cells).toHaveLength(1);
    });

    it('a closed cycle: CYCLE_CLOSED', async () => {
      const view = await seeded(IN_STEP_1, {
        cycleStatus: 'closed',
      }).service.readiness(1);
      expect(view).toMatchObject({
        available: false,
        reason: 'CYCLE_CLOSED',
      });
      expect(view.cells).toHaveLength(1);
    });

    it('leaves `reason` out when a move is possible', async () => {
      const view = await seeded(IN_STEP_1).service.readiness(1);
      expect(view.available).toBe(true);
      expect('reason' in view).toBe(false);
    });
  });

  it('an unknown timeline is a 404 (TIMELINES_NOT_FOUND)', async () => {
    const { service } = setup();
    await expect(service.readiness(99)).rejects.toMatchObject({ status: 404 });
  });

  it('names a program from the catalog, null when it is not there, and survives a catalog outage', async () => {
    const down = setup(IN_STEP_1, {}, {
      listSciencePrograms: () => Promise.reject(new Error('down')),
    } as unknown as CatalogService);
    down.add({ programId: 7 });
    expect((await down.service.readiness(1)).cells[0]).toMatchObject({
      programId: 7,
      programCode: null,
    });
  });

  it('MAS-NFR-4: a fixed number of statements per timeline, whatever the number of results, and no Reporting read', async () => {
    const few = setup();
    few.add();
    await few.service.readiness(1);
    const many = setup();
    for (let i = 0; i < 60; i++) many.add({ programId: 2 + (i % 2) });
    await many.service.readiness(1);
    // The service has no feed, snapshot or Reporting port at all: its only reads are the store's.
    expect(many.store.statements).toBe(few.store.statements);
    expect(many.world.statements).toBeLessThanOrEqual(few.world.statements + 1);
  });
});
