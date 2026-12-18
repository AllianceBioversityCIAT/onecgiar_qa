import { EarlyCellRef, EarlyReadinessCell } from '../../../core/api/loads.models';
import { StepTwoReadinessCell } from '../../../core/api/step-two-moves.models';

/**
 * @akili-spec changes/move-ahead-early (front contract § 1, Q1)
 * @akili-spec changes/move-ahead-early-step-two (front contract § 1, § 5)
 * Groups of an early move, computed in the front from the readiness cells (the server sends no group fields).
 * A cell is one science program x one result type. A group is a whole program or a whole result type.
 * The same rules serve both moves: step 2 → 3 (`EarlyReadinessCell`: resubmitted / carried / waiting) and
 * step 1 → 2 (`StepTwoReadinessCell`: assessed / notAssessed / wouldNotFinish).
 */

/** A readiness cell of either early move. */
export type MoveCell = EarlyReadinessCell | StepTwoReadinessCell;

const isStepTwo = (c: MoveCell): c is StepTwoReadinessCell => 'assessed' in c;

/**
 * Results a move of the cell takes now. Step 2 → 3: `resubmitted + carried`. Step 1 → 2: `assessed` alone (its counts
 * are disjoint: `wouldNotFinish` is never added on top).
 */
export function cellBack(c: MoveCell): number {
  return isStepTwo(c) ? c.assessed : c.resubmitted + c.carried;
}

/** Candidates a move would NOT take now: they hold the cell. Step 2 → 3: `waiting`. Step 1 → 2: `notAssessed + wouldNotFinish`. */
export function cellWaiting(c: MoveCell): number {
  return isStepTwo(c) ? c.notAssessed + c.wouldNotFinish : c.waiting;
}

/** Step 1 → 2 only: assessed results the step close would mark not finished (part of `cellWaiting`, shown as its own count). */
export function cellWouldNotFinish(c: MoveCell): number {
  return isStepTwo(c) ? c.wouldNotFinish : 0;
}

export interface EarlyGroup {
  readonly kind: 'program' | 'type';
  /** CLARISA program id (as text) or result type key. */
  readonly id: string;
  /** Program code of a program group (`null` when the server does not know it, or on a type group). */
  readonly programCode: string | null;
  readonly cells: readonly MoveCell[];
  /** What moving the group takes now (`cellBack` summed). */
  readonly back: number;
  /** What holds the group (`cellWaiting` summed): "N not resubmitted" / "N not assessed" (and "N would not finish"). */
  readonly waiting: number;
  /** The part of `waiting` that would not finish at the step close (step 1 → 2; always 0 on step 2 → 3). */
  readonly wouldNotFinish: number;
  readonly moved: number;
  readonly ready: boolean;
  /** By-move window: a cell with candidates is not in step 2 yet, so the group waits for step 2 to open by date. */
  readonly held: boolean;
  /** The cells a move of this group sends: its ready cells, only when the whole group is ready. */
  readonly movable: readonly MoveCell[];
}

export interface EarlyReadyCounts {
  readonly programs: number;
  readonly types: number;
  /** Ready program x type cells (they can move one by one even when no whole group is ready). */
  readonly cells: number;
}

/** One key per cell: program id + result type key. */
export const cellKey = (c: EarlyCellRef): string => `${c.programId}|${c.resultTypeKey}`;

/** Candidate = a result the move could take now or later (`moved` ones are no longer candidates). */
const hasCandidate = (c: MoveCell): boolean => cellBack(c) + cellWaiting(c) > 0;

/**
 * Ready = the server says so AND the counts agree: nothing holds the cell and there is something to take
 * (step 2 → 3: `waiting == 0`, `resubmitted + carried > 0`; step 1 → 2: `notAssessed == 0`, `wouldNotFinish == 0`,
 * `assessed > 0`). A cell with only `moved` results is not ready.
 * `allowWaiting` (the round-2 catch-up only, RTM-R-6): results still waiting do not hold the cell, so it is ready with
 * the server's `ready` and something back.
 */
export function cellReady(c: MoveCell, allowWaiting = false): boolean {
  return c.ready === true && (allowWaiting || cellWaiting(c) === 0) && cellBack(c) > 0;
}

const inStepTwo = (c: MoveCell): boolean => !isStepTwo(c) && c.inStepTwo === true;

/**
 * Step 2 → 3 while step 1 is in force (the by-move window, step-two front contract § 5): the matrix then marks the
 * cells already in step 2 by an early move with `inStepTwo`, and only those can go on. Every other cell is held until
 * step 2 opens by date, whatever its counts say. Outside the window no cell carries the mark and nothing is held.
 */
export function heldKeys(cells: readonly MoveCell[]): ReadonlySet<string> {
  if (!cells.some(inStepTwo)) return new Set();
  return new Set(cells.filter((c) => !inStepTwo(c)).map(cellKey));
}

/** The cells a move can send now: ready and not held. */
export function movableKeys(cells: readonly MoveCell[], allowWaiting = false): ReadonlySet<string> {
  const held = heldKeys(cells);
  return new Set(cells.filter((c) => cellReady(c, allowWaiting) && !held.has(cellKey(c))).map(cellKey));
}

/**
 * Q1: a group is ready when every cell of it that has a candidate is ready AND at least one cell is ready. A group
 * whose cells are all `moved` is not ready. `movable` narrows "ready" in the by-move window (`movableKeys`).
 * With `allowWaiting` (round-2 catch-up, DD-7) a group is ready with at least one movable cell.
 */
export function groupReady(cells: readonly MoveCell[], movable?: (c: MoveCell) => boolean, allowWaiting = false): boolean {
  const isMovable = movable ?? ((c: MoveCell) => cellReady(c, allowWaiting));
  return (allowWaiting || cells.filter(hasCandidate).every(isMovable)) && cells.some(isMovable);
}

function group(kind: EarlyGroup['kind'], id: string, cells: readonly MoveCell[], held: ReadonlySet<string>, allowWaiting: boolean): EarlyGroup {
  const movable = (c: MoveCell): boolean => cellReady(c, allowWaiting) && !held.has(cellKey(c));
  const ready = groupReady(cells, movable, allowWaiting);
  return {
    kind,
    id,
    programCode: kind === 'program' ? (cells.find((c) => c.programCode)?.programCode ?? null) : null,
    cells,
    back: cells.reduce((n, c) => n + cellBack(c), 0),
    waiting: cells.reduce((n, c) => n + cellWaiting(c), 0),
    wouldNotFinish: cells.reduce((n, c) => n + cellWouldNotFinish(c), 0),
    moved: cells.reduce((n, c) => n + c.moved, 0),
    ready,
    held: cells.some((c) => hasCandidate(c) && held.has(cellKey(c))),
    movable: ready ? cells.filter(movable) : [],
  };
}

function groupBy(cells: readonly MoveCell[], key: (c: MoveCell) => string): Map<string, MoveCell[]> {
  const out = new Map<string, MoveCell[]>();
  for (const c of cells) {
    const k = key(c);
    const list = out.get(k);
    if (list) list.push(c);
    else out.set(k, [c]);
  }
  return out;
}

/** One group per program, in program-code order (then CLARISA id). */
export function programGroups(cells: readonly MoveCell[], allowWaiting = false): EarlyGroup[] {
  const held = heldKeys(cells);
  return [...groupBy(cells, (c) => String(c.programId))]
    .map(([id, list]) => group('program', id, list, held, allowWaiting))
    .sort((a, b) => (a.programCode ?? '~').localeCompare(b.programCode ?? '~') || Number(a.id) - Number(b.id));
}

/** One group per result type, in the order the matrix first lists them. */
export function typeGroups(cells: readonly MoveCell[], allowWaiting = false): EarlyGroup[] {
  const held = heldKeys(cells);
  return [...groupBy(cells, (c) => c.resultTypeKey)].map(([id, list]) => group('type', id, list, held, allowWaiting));
}

export function readyCounts(cells: readonly MoveCell[], allowWaiting = false): EarlyReadyCounts {
  return {
    programs: programGroups(cells, allowWaiting).filter((g) => g.ready).length,
    types: typeGroups(cells, allowWaiting).filter((g) => g.ready).length,
    cells: movableKeys(cells, allowWaiting).size,
  };
}

/**
 * The strip of a step card: "N groups ready", a group being one program x one result type (what a move sends). A result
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

/**
 * Hero figure of the drawer: what the move takes over the chosen cells (step 2 → 3: `resubmitted + carried`;
 * step 1 → 2: `assessed`, since a ready cell's candidates are all assessed).
 */
export function heroCount(cells: readonly MoveCell[], keys: ReadonlySet<string>): number {
  return cells.reduce((n, c) => (keys.has(cellKey(c)) ? n + cellBack(c) : n), 0);
}

/** The body of the move: the chosen cells that can still move (a re-read may have changed them), in matrix order. */
export function selectedCells(cells: readonly MoveCell[], keys: ReadonlySet<string>, allowWaiting = false): EarlyCellRef[] {
  const movable = movableKeys(cells, allowWaiting);
  return cells
    .filter((c) => keys.has(cellKey(c)) && movable.has(cellKey(c)))
    .map((c) => ({ programId: c.programId, resultTypeKey: c.resultTypeKey }));
}
