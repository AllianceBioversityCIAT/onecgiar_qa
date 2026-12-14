import { EarlyCellRef, EarlyReadinessCell } from '../../../core/api/loads.models';

/**
 * @akili-spec changes/move-ahead-early (front contract § 1, Q1)
 * Groups of the early move, computed in the front from the readiness cells (the server sends no group fields).
 * A cell is one science program x one result type. A group is a whole program or a whole result type.
 */

export interface EarlyGroup {
  readonly kind: 'program' | 'type';
  /** CLARISA program id (as text) or result type key. */
  readonly id: string;
  /** Program code of a program group (`null` when the server does not know it, or on a type group). */
  readonly programCode: string | null;
  readonly cells: readonly EarlyReadinessCell[];
  /** `resubmitted + carried`: what moving the group takes now. */
  readonly back: number;
  /** Shown as "N not resubmitted". */
  readonly waiting: number;
  readonly moved: number;
  readonly ready: boolean;
  /** The cells a move of this group sends: its ready cells, only when the whole group is ready. */
  readonly movable: readonly EarlyReadinessCell[];
}

export interface EarlyReadyCounts {
  readonly programs: number;
  readonly types: number;
  /** Ready program x type cells (they can move one by one even when no whole group is ready). */
  readonly cells: number;
}

/** One key per cell: program id + result type key. */
export const cellKey = (c: EarlyCellRef): string => `${c.programId}|${c.resultTypeKey}`;

const back = (c: EarlyReadinessCell): number => c.resubmitted + c.carried;
/** Candidate = a result the move could take now or later (`moved` ones are no longer candidates). */
const hasCandidate = (c: EarlyReadinessCell): boolean => back(c) + c.waiting > 0;

/**
 * Ready = the server says so AND the counts agree (`waiting == 0`, `resubmitted + carried > 0`). A cell with only
 * `moved` results is not ready.
 */
export function cellReady(c: EarlyReadinessCell): boolean {
  return c.ready === true && c.waiting === 0 && back(c) > 0;
}

/**
 * Q1: a group is ready when every cell of it that has a candidate is ready AND at least one cell is ready. A group
 * whose cells are all `moved` is not ready.
 */
export function groupReady(cells: readonly EarlyReadinessCell[]): boolean {
  return cells.filter(hasCandidate).every(cellReady) && cells.some(cellReady);
}

function group(kind: EarlyGroup['kind'], id: string, cells: readonly EarlyReadinessCell[]): EarlyGroup {
  const ready = groupReady(cells);
  return {
    kind,
    id,
    programCode: kind === 'program' ? (cells.find((c) => c.programCode)?.programCode ?? null) : null,
    cells,
    back: cells.reduce((n, c) => n + back(c), 0),
    waiting: cells.reduce((n, c) => n + c.waiting, 0),
    moved: cells.reduce((n, c) => n + c.moved, 0),
    ready,
    movable: ready ? cells.filter(cellReady) : [],
  };
}

function groupBy(cells: readonly EarlyReadinessCell[], key: (c: EarlyReadinessCell) => string): Map<string, EarlyReadinessCell[]> {
  const out = new Map<string, EarlyReadinessCell[]>();
  for (const c of cells) {
    const k = key(c);
    const list = out.get(k);
    if (list) list.push(c);
    else out.set(k, [c]);
  }
  return out;
}

/** One group per program, in program-code order (then CLARISA id). */
export function programGroups(cells: readonly EarlyReadinessCell[]): EarlyGroup[] {
  return [...groupBy(cells, (c) => String(c.programId))]
    .map(([id, list]) => group('program', id, list))
    .sort((a, b) => (a.programCode ?? '~').localeCompare(b.programCode ?? '~') || Number(a.id) - Number(b.id));
}

/** One group per result type, in the order the matrix first lists them. */
export function typeGroups(cells: readonly EarlyReadinessCell[]): EarlyGroup[] {
  return [...groupBy(cells, (c) => c.resultTypeKey)].map(([id, list]) => group('type', id, list));
}

export function readyCounts(cells: readonly EarlyReadinessCell[]): EarlyReadyCounts {
  return {
    programs: programGroups(cells).filter((g) => g.ready).length,
    types: typeGroups(cells).filter((g) => g.ready).length,
    cells: cells.filter(cellReady).length,
  };
}

/**
 * The step-2 strip: "N groups ready", a group being one program x one result type (what a move sends). A result
 * falls in one group only, so it is never counted twice (Santi, 14-dic; it used to add whole programs + whole types).
 */
export function earlyStripLabel(c: EarlyReadyCounts): string | null {
  return c.cells > 0 ? `${c.cells} ${c.cells === 1 ? 'group' : 'groups'} ready` : null;
}

/** Secondary line of the strip: the whole programs and whole result types among the ready groups, if any. */
export function earlyStripWhole(c: EarlyReadyCounts): string | null {
  const parts = [
    c.programs ? `${c.programs} whole ${c.programs === 1 ? 'program' : 'programs'}` : '',
    c.types ? `${c.types} whole ${c.types === 1 ? 'result type' : 'result types'}` : '',
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : null;
}

/** Hero figure of the drawer: `resubmitted + carried` over the chosen cells. */
export function heroCount(cells: readonly EarlyReadinessCell[], keys: ReadonlySet<string>): number {
  return cells.reduce((n, c) => (keys.has(cellKey(c)) ? n + back(c) : n), 0);
}

/** The body of the move: the chosen cells that are still ready (a re-read may have changed them), in matrix order. */
export function selectedCells(cells: readonly EarlyReadinessCell[], keys: ReadonlySet<string>): EarlyCellRef[] {
  return cells
    .filter((c) => keys.has(cellKey(c)) && cellReady(c))
    .map((c) => ({ programId: c.programId, resultTypeKey: c.resultTypeKey }));
}
