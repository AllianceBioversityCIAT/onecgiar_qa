import { EarlyReadinessCell } from '../../../core/api/loads.models';
import {
  cellKey,
  cellReady,
  earlyStripLabel,
  earlyStripWhole,
  groupReady,
  heroCount,
  programGroups,
  readyCounts,
  selectedCells,
  typeGroups,
} from './early-groups';

// @akili-spec changes/move-ahead-early (front contract § 1, Q1)
const cell = (programId: number, resultTypeKey: string, counts: Partial<EarlyReadinessCell> = {}): EarlyReadinessCell => {
  const c = { resubmitted: 0, carried: 0, waiting: 0, moved: 0, ...counts };
  return {
    programId,
    programCode: `SP0${programId}`,
    resultTypeKey,
    ...c,
    ready: counts.ready ?? (c.waiting === 0 && c.resubmitted + c.carried > 0),
  };
};

/** The contract's "December testing batch" example: SP02 has a waiting result, SP03 is all back. */
const DECEMBER = [
  cell(2, 'policy_change', { resubmitted: 1, waiting: 1 }),
  cell(3, 'policy_change', { resubmitted: 2 }),
];

describe('early groups (Q1)', () => {
  describe('a cell', () => {
    it('is ready with every candidate back and at least one back', () => {
      expect(cellReady(cell(3, 'policy_change', { resubmitted: 2 }))).toBe(true);
      expect(cellReady(cell(3, 'policy_change', { carried: 1 }))).toBe(true);
    });

    it('is not ready while a result is still waiting', () => {
      expect(cellReady(cell(2, 'policy_change', { resubmitted: 1, waiting: 1 }))).toBe(false);
    });

    it('with only moved results is not ready', () => {
      expect(cellReady(cell(3, 'policy_change', { moved: 4 }))).toBe(false);
    });

    it('trusts a server "not ready" even when the counts look ready', () => {
      expect(cellReady(cell(3, 'policy_change', { resubmitted: 2, ready: false }))).toBe(false);
    });

    it('never calls a cell ready that has a waiting result, whatever the server flag says', () => {
      expect(cellReady(cell(3, 'policy_change', { resubmitted: 2, waiting: 1, ready: true }))).toBe(false);
    });
  });

  describe('a group', () => {
    it('is ready when every cell with a candidate is ready and at least one cell is ready', () => {
      expect(groupReady([cell(3, 'a', { resubmitted: 1 }), cell(3, 'b', { carried: 2 })])).toBe(true);
    });

    it('is not ready when one cell with a candidate still waits', () => {
      expect(groupReady([cell(1, 'a', { resubmitted: 2 }), cell(1, 'b', { resubmitted: 1, waiting: 1 })])).toBe(false);
    });

    it('ignores a cell with no candidate left (all moved) when the others are ready', () => {
      expect(groupReady([cell(3, 'a', { moved: 3 }), cell(3, 'b', { resubmitted: 1 })])).toBe(true);
    });

    it('whose cells are all moved is not ready', () => {
      expect(groupReady([cell(3, 'a', { moved: 3 }), cell(3, 'b', { moved: 1 })])).toBe(false);
    });

    it('with no cells is not ready', () => {
      expect(groupReady([])).toBe(false);
    });
  });

  it('groups by program, with their counts, in program order', () => {
    const cells = [cell(9, 'a', { resubmitted: 1 }), cell(3, 'a', { resubmitted: 2 }), cell(3, 'b', { carried: 1, moved: 2 })];
    const groups = programGroups(cells);
    expect(groups.map((g) => [g.id, g.programCode, g.back, g.waiting, g.moved, g.ready])).toEqual([
      ['3', 'SP03', 3, 0, 2, true],
      ['9', 'SP09', 1, 0, 0, true],
    ]);
    expect(groups[0].movable.map(cellKey)).toEqual(['3|a', '3|b']);
  });

  it('groups by result type; a type not ready has no movable cells', () => {
    const groups = typeGroups(DECEMBER);
    expect(groups.map((g) => [g.id, g.back, g.waiting, g.ready])).toEqual([['policy_change', 3, 1, false]]);
    expect(groups[0].movable).toEqual([]);
  });

  it('a ready group moves only its ready cells (never a moved-only cell)', () => {
    const [g] = programGroups([cell(3, 'a', { moved: 2 }), cell(3, 'b', { resubmitted: 1 })]);
    expect(g.movable.map(cellKey)).toEqual(['3|b']);
  });

  it('counts the ready programs, types and cells', () => {
    expect(readyCounts(DECEMBER)).toEqual({ programs: 1, types: 0, cells: 1 });
    expect(readyCounts([])).toEqual({ programs: 0, types: 0, cells: 0 });
  });

  // Santi, 14-dic: the figure counts groups = program x type (what moves), so a result falls in one group only and is
  // never counted twice (a ready cell that is a whole program AND a whole type read "2 groups").
  it('labels the strip by program x type groups, never programs + types', () => {
    expect(earlyStripLabel({ programs: 1, types: 1, cells: 1 })).toBe('1 group ready');
    expect(earlyStripLabel({ programs: 2, types: 1, cells: 9 })).toBe('9 groups ready');
    expect(earlyStripLabel({ programs: 0, types: 0, cells: 2 })).toBe('2 groups ready');
    expect(earlyStripLabel({ programs: 0, types: 0, cells: 0 })).toBeNull();
  });

  it('gives the whole programs and result types ready as secondary information', () => {
    expect(earlyStripWhole({ programs: 1, types: 0, cells: 1 })).toBe('1 whole program');
    expect(earlyStripWhole({ programs: 2, types: 1, cells: 9 })).toBe('2 whole programs · 1 whole result type');
    expect(earlyStripWhole({ programs: 0, types: 3, cells: 4 })).toBe('3 whole result types');
    expect(earlyStripWhole({ programs: 0, types: 0, cells: 2 })).toBeNull();
  });

  it('sums resubmitted + carried of the chosen cells for the hero', () => {
    const cells = [cell(3, 'a', { resubmitted: 2, carried: 1 }), cell(9, 'a', { resubmitted: 4 }), cell(1, 'a', { resubmitted: 7, waiting: 1 })];
    expect(heroCount(cells, new Set(['3|a', '9|a']))).toBe(7);
    expect(heroCount(cells, new Set())).toBe(0);
  });

  it('sends only chosen cells that are still ready, in matrix order', () => {
    const cells = [cell(3, 'a', { resubmitted: 1 }), cell(2, 'a', { resubmitted: 1, waiting: 1 }), cell(9, 'b', { carried: 1 })];
    expect(selectedCells(cells, new Set(['9|b', '2|a', '3|a', '7|zz']))).toEqual([
      { programId: 3, resultTypeKey: 'a' },
      { programId: 9, resultTypeKey: 'b' },
    ]);
  });
});

// @akili-spec changes/round-two-move-existing-only (RTM-R-6)
describe('early groups in the round-2 catch-up (allowWaiting)', () => {
  /** SP03: policy change 2 resubmitted + 1 waiting, innovation development 0 resubmitted + 1 waiting (server says ready on both). */
  const SP03 = [
    cell(3, 'policy_change', { resubmitted: 2, waiting: 1, ready: true }),
    cell(3, 'innovation_development', { waiting: 1, ready: true }),
  ];

  it('a cell with 2 resubmitted, 1 waiting and server ready is movable', () => {
    expect(cellReady(SP03[0], true)).toBe(true);
  });

  it('a cell with only waiting results is not movable, even when the server says ready', () => {
    expect(cellReady(SP03[1], true)).toBe(false);
  });

  it('a whole program with a waiting-only type is ready and sends only the cell with results back', () => {
    const program = programGroups(SP03, true).find((g) => g.id === '3');
    expect(program?.ready).toBe(true);
    expect(program?.movable.map((c) => c.resultTypeKey)).toEqual(['policy_change']);
    const keys = new Set(SP03.map(cellKey));
    const sent = selectedCells(SP03, keys, true);
    expect(sent).toEqual([{ programId: 3, resultTypeKey: 'policy_change' }]);
    expect(heroCount(SP03, new Set(sent.map(cellKey)))).toBe(2);
  });

  it('a whole result type is ready with one movable cell and the counts follow', () => {
    const cells = [...SP03, cell(2, 'policy_change', { waiting: 2, ready: true })];
    expect(typeGroups(cells, true).find((g) => g.id === 'policy_change')?.ready).toBe(true);
    expect(readyCounts(cells, true)).toEqual({ programs: 1, types: 1, cells: 1 });
  });

  it("without the flag the same cells keep today's answers: cell not movable, group not ready, nothing sent", () => {
    expect(cellReady(SP03[0])).toBe(false);
    expect(programGroups(SP03).find((g) => g.id === '3')?.ready).toBe(false);
    expect(readyCounts(SP03)).toEqual({ programs: 0, types: 0, cells: 0 });
    expect(selectedCells(SP03, new Set(SP03.map(cellKey)))).toEqual([]);
  });

  it('groupReady takes the flag too', () => {
    expect(groupReady(SP03, undefined, true)).toBe(true);
    expect(groupReady(SP03)).toBe(false);
  });
});
