import { EarlyReadinessCell } from '../../../core/api/loads.models';
import { StepTwoReadinessCell } from '../../../core/api/step-two-moves.models';
import {
  cellBack,
  cellKey,
  cellReady,
  cellWaiting,
  cellWouldNotFinish,
  groupReady,
  heldKeys,
  heroCount,
  programGroups,
  readyCounts,
  selectedCells,
  typeGroups,
} from './early-groups';

// @akili-spec changes/move-ahead-early-step-two (front contract § 1: the counts are disjoint, groups in the front; § 5)
type Counts = Partial<Pick<StepTwoReadinessCell, 'assessed' | 'notAssessed' | 'wouldNotFinish' | 'moved' | 'ready'>>;

/** A step-1 cell; `ready` as the server computes it unless given. */
const cell = (programId: number, resultTypeKey: string, counts: Counts = {}): StepTwoReadinessCell => {
  const c = { assessed: 0, notAssessed: 0, wouldNotFinish: 0, moved: 0, ...counts };
  return {
    programId,
    programCode: `SP0${programId}`,
    resultTypeKey,
    ...c,
    ready: counts.ready ?? (c.notAssessed === 0 && c.wouldNotFinish === 0 && c.assessed > 0),
  };
};

describe('early groups, step 1 → 2 (assessed / not assessed / would not finish)', () => {
  describe('reading a cell', () => {
    it('what a move takes now is `assessed`, never `assessed + wouldNotFinish` (the counts are disjoint)', () => {
      expect(cellBack(cell(3, 'kp', { assessed: 4, wouldNotFinish: 2, notAssessed: 1 }))).toBe(4);
    });

    it('what holds the cell is `notAssessed + wouldNotFinish`; "would not finish" keeps its own count', () => {
      const c = cell(3, 'kp', { assessed: 4, wouldNotFinish: 2, notAssessed: 1 });
      expect(cellWaiting(c)).toBe(3);
      expect(cellWouldNotFinish(c)).toBe(2);
    });

    it('the three counts sum to the open candidates; `moved` is never one of them', () => {
      const c = cell(3, 'kp', { assessed: 4, wouldNotFinish: 2, notAssessed: 1, moved: 9 });
      expect(cellBack(c) + cellWaiting(c)).toBe(7);
    });
  });

  describe('a cell is ready when notAssessed == 0, wouldNotFinish == 0 and assessed > 0', () => {
    it('every candidate assessed', () => {
      expect(cellReady(cell(3, 'kp', { assessed: 2 }))).toBe(true);
    });

    it('not while a result is not assessed', () => {
      expect(cellReady(cell(3, 'kp', { assessed: 1, notAssessed: 1 }))).toBe(false);
    });

    it('not while an assessed result would not finish at the step close', () => {
      expect(cellReady(cell(3, 'kp', { assessed: 3, wouldNotFinish: 1 }))).toBe(false);
    });

    it('with only moved results is not ready', () => {
      expect(cellReady(cell(3, 'kp', { moved: 4 }))).toBe(false);
    });

    it('trusts a server "not ready" even when the counts look ready', () => {
      expect(cellReady(cell(3, 'kp', { assessed: 2, ready: false }))).toBe(false);
    });

    it('never calls a cell ready that holds a result, whatever the server flag says', () => {
      expect(cellReady(cell(3, 'kp', { assessed: 2, wouldNotFinish: 1, ready: true }))).toBe(false);
      expect(cellReady(cell(3, 'kp', { assessed: 2, notAssessed: 1, ready: true }))).toBe(false);
    });
  });

  describe('a whole program or whole type (computed in the front)', () => {
    it('is ready when every cell with a candidate is ready and at least one cell is ready', () => {
      expect(groupReady([cell(3, 'a', { assessed: 1 }), cell(3, 'b', { assessed: 2 })])).toBe(true);
    });

    it('is not ready when one cell still has a result not assessed', () => {
      expect(groupReady([cell(3, 'a', { assessed: 2 }), cell(3, 'b', { assessed: 1, notAssessed: 1 })])).toBe(false);
    });

    it('is not ready when its only open candidate would not finish (a candidate: assessed + wouldNotFinish + notAssessed > 0)', () => {
      expect(groupReady([cell(3, 'a', { assessed: 2 }), cell(3, 'b', { wouldNotFinish: 1 })])).toBe(false);
    });

    it('ignores a cell with no candidate left (all moved) when the others are ready', () => {
      expect(groupReady([cell(3, 'a', { moved: 3 }), cell(3, 'b', { assessed: 1 })])).toBe(true);
    });

    it('whose cells are all moved is not ready', () => {
      expect(groupReady([cell(3, 'a', { moved: 3 }), cell(3, 'b', { moved: 1 })])).toBe(false);
    });
  });

  it('groups by program with assessed, held, would-not-finish and moved sums', () => {
    const cells = [
      cell(9, 'a', { assessed: 1 }),
      cell(3, 'a', { assessed: 2, notAssessed: 1 }),
      cell(3, 'b', { assessed: 4, wouldNotFinish: 2, moved: 5 }),
    ];
    expect(programGroups(cells).map((g) => [g.id, g.back, g.waiting, g.wouldNotFinish, g.moved, g.ready])).toEqual([
      ['3', 6, 3, 2, 5, false],
      ['9', 1, 0, 0, 0, true],
    ]);
  });

  it('counts the ready programs, types and program x type groups', () => {
    const cells = [cell(2, 'pc', { assessed: 1, notAssessed: 1 }), cell(3, 'pc', { assessed: 2 }), cell(3, 'kp', { assessed: 1 })];
    expect(readyCounts(cells)).toEqual({ programs: 1, types: 1, cells: 2 });
    expect(typeGroups(cells).map((g) => [g.id, g.ready])).toEqual([['pc', false], ['kp', true]]);
  });

  it('the hero is the sum of `assessed` over the chosen cells', () => {
    const cells = [cell(3, 'a', { assessed: 2 }), cell(9, 'a', { assessed: 4 }), cell(1, 'a', { assessed: 7, wouldNotFinish: 3 })];
    expect(heroCount(cells, new Set(['3|a', '9|a']))).toBe(6);
    expect(heroCount(cells, new Set())).toBe(0);
  });

  it('sends only chosen cells that are still ready, in matrix order', () => {
    const cells = [cell(3, 'a', { assessed: 1 }), cell(2, 'a', { assessed: 1, wouldNotFinish: 1 }), cell(9, 'b', { assessed: 1 })];
    expect(selectedCells(cells, new Set(['9|b', '2|a', '3|a', '7|zz']))).toEqual([
      { programId: 3, resultTypeKey: 'a' },
      { programId: 9, resultTypeKey: 'b' },
    ]);
  });
});

// Front contract § 5: step 2 → 3 while step 1 is in force (the by-move window). Only cells in step 2 by a move go on.
describe('early groups, step 2 → 3 in the by-move window (inStepTwo)', () => {
  const s3 = (programId: number, resultTypeKey: string, over: Partial<EarlyReadinessCell> = {}): EarlyReadinessCell => ({
    programId,
    programCode: `SP0${programId}`,
    resultTypeKey,
    resubmitted: 0,
    carried: 0,
    waiting: 0,
    moved: 0,
    ready: (over.waiting ?? 0) === 0 && (over.resubmitted ?? 0) + (over.carried ?? 0) > 0,
    ...over,
  });
  /** SP03 was moved to step 2 early and its results came back; SP02 ended at the step-1 close: it waits for step 2. */
  const WINDOW = [s3(2, 'pc', { resubmitted: 1 }), s3(3, 'pc', { resubmitted: 2, inStepTwo: true })];

  it('a ready cell without inStepTwo is held; the one that carries it is not', () => {
    expect([...heldKeys(WINDOW)]).toEqual(['2|pc']);
  });

  it('outside the window (no cell carries inStepTwo) nothing is held: it answers as before', () => {
    expect(heldKeys([s3(2, 'pc', { resubmitted: 1 }), s3(3, 'pc', { resubmitted: 2 })]).size).toBe(0);
    expect(readyCounts([s3(2, 'pc', { resubmitted: 1 }), s3(3, 'pc', { resubmitted: 2 })]).cells).toBe(2);
  });

  it('only cells in step 2 count as ready groups and can be sent', () => {
    expect(readyCounts(WINDOW)).toEqual({ programs: 1, types: 0, cells: 1 });
    expect(selectedCells(WINDOW, new Set(WINDOW.map(cellKey)))).toEqual([{ programId: 3, resultTypeKey: 'pc' }]);
  });

  it('a held cell makes its whole group not ready and marks it held (it is not "waiting for a result")', () => {
    const [type] = typeGroups(WINDOW);
    expect([type.ready, type.held, type.waiting]).toEqual([false, true, 0]);
    expect(programGroups(WINDOW).map((g) => [g.id, g.ready, g.held])).toEqual([
      ['2', false, true],
      ['3', true, false],
    ]);
  });

  it('a cell in step 2 that still waits for a result is not ready, and not held either', () => {
    const cells = [s3(3, 'pc', { resubmitted: 1, waiting: 1, inStepTwo: true }), s3(3, 'kp', { resubmitted: 1, inStepTwo: true })];
    expect(heldKeys(cells).size).toBe(0);
    expect(readyCounts(cells).cells).toBe(1);
  });
});
