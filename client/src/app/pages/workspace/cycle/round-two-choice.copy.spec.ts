import { EarlyReadiness, EarlyReadinessCell, LoadPreview } from '../../../core/api/loads.models';
import { ApiError } from '../../../core/http/api-envelope';
import { heroCount, movableKeys, readyCounts } from './early-groups';
import { EarlyReadState } from './early-move';
import {
  CHOICE_COPY,
  CardAInput,
  CardAState,
  CardBInput,
  CardBState,
  PreviewRead,
  cardACounts,
  cardAState,
  cardBCountText,
  cardBState,
  previewFailure,
  roundOneOpenText,
} from './round-two-choice.copy';
import { CATALOG_MISSING_MESSAGE, WINDOW_CLOSED_MESSAGE } from './load.copy';

// @akili-spec changes/round-two-bring-in-choices (RBC-R-1..R-5, RBC-N-4): every text of the requirements, word for word.

const cell = (over: Partial<EarlyReadinessCell> & { programId: number }): EarlyReadinessCell => ({
  programCode: `SP0${over.programId}`,
  resultTypeKey: 'policy_change',
  resubmitted: 0,
  carried: 0,
  waiting: 0,
  moved: 0,
  ready: false,
  ...over,
});

const readiness = (cells: EarlyReadinessCell[], over: Partial<EarlyReadiness> = {}): EarlyReadiness => ({
  available: true,
  target: { round: 2, stepPosition: 3, stepName: 'QA open for Lead Assessors' },
  cells,
  totals: {
    resubmitted: cells.reduce((n, c) => n + c.resubmitted, 0),
    carried: cells.reduce((n, c) => n + c.carried, 0),
    waiting: cells.reduce((n, c) => n + c.waiting, 0),
    moved: cells.reduce((n, c) => n + c.moved, 0),
  },
  ...over,
});

const ready = (r: EarlyReadiness): EarlyReadState => ({ status: 'ready', readiness: r });

const aInput = (r: EarlyReadiness, over: Partial<CardAInput> = {}): CardAInput => ({ read: ready(r), fresh: true, cycleOpen: true, loadRunning: false, ...over });

// RBC-R-2 scenario: 2 ready cells holding 3 + 1 resubmitted and 1 carried, and 6 waiting.
const SOME_READY = readiness([
  cell({ programId: 2, resubmitted: 3, ready: true }),
  cell({ programId: 3, resubmitted: 1, carried: 1, ready: true }),
  cell({ programId: 4, waiting: 6 }),
]);
// RBC-R-3 "Nothing resubmitted": every cell resubmitted + carried = 0, 4 waiting.
const NOTHING_RESUBMITTED = readiness([cell({ programId: 2, waiting: 3 }), cell({ programId: 3, waiting: 1 })]);
// RBC-R-3 "Everything already brought in": 3 moved, 0 back, 0 waiting.
const EVERYTHING_IN = readiness([cell({ programId: 2, moved: 3 })]);

describe('card A state (RBC-R-2, RBC-R-3)', () => {
  it('row 1: no read at all -> skeleton', () => {
    expect(cardAState({ read: null, fresh: true, cycleOpen: true, loadRunning: false })).toEqual({ kind: 'loading' });
  });

  it('row 1: a read in flight with nothing to show -> skeleton', () => {
    expect(cardAState({ read: { status: 'loading', readiness: null }, fresh: true, cycleOpen: true, loadRunning: false })).toEqual({ kind: 'loading' });
  });

  it('row 1 (Stale answer): the strip cached a ready answer but this open has no fresh read yet -> skeleton, never an enabled count', () => {
    const s = cardAState(aInput(SOME_READY, { fresh: false }));
    expect(s).toEqual({ kind: 'loading' });
  });

  it('row 1 beats row 2: a cached error before this open fresh read is a skeleton', () => {
    expect(cardAState({ read: { status: 'error', message: 'boom', retry: true }, fresh: false, cycleOpen: true, loadRunning: false })).toEqual({ kind: 'loading' });
  });

  it('row 2: the read failed -> its message, with Try again when retryable', () => {
    expect(cardAState({ read: { status: 'error', message: 'We could not check which groups are ready. Try again in a moment.', retry: true }, fresh: true, cycleOpen: true, loadRunning: false })).toEqual({
      kind: 'read-error',
      message: 'We could not check which groups are ready. Try again in a moment.',
      retry: true,
    });
  });

  it('row 3: readiness available: false -> the catch-up text of that reason', () => {
    const s = cardAState(aInput(readiness([], { available: false, reason: 'STEP_NOT_PROGRAMS', target: null })));
    expect(s).toEqual({ kind: 'unavailable', reason: 'The Lead assessors step is no longer in progress, so results can no longer be brought into round 2.' });
  });

  it('row 3 beats rows 4 and 5', () => {
    const r = readiness([], { available: false, reason: 'NO_LEAD_STEP', target: null });
    expect(cardAState(aInput(r, { cycleOpen: false, loadRunning: true }))).toEqual({
      kind: 'unavailable',
      reason: 'This timeline has no Lead assessors step, so results cannot be brought into round 2.',
    });
  });

  it('row 4: cycle closed', () => {
    const s = cardAState(aInput(SOME_READY, { cycleOpen: false }));
    expect(s.kind).toBe('cycle-closed');
    expect((s as { reason: string }).reason).toBe('This cycle is closed, so no results can be brought in.');
  });

  it('row 4 beats row 5', () => {
    expect(cardAState(aInput(SOME_READY, { cycleOpen: false, loadRunning: true })).kind).toBe('cycle-closed');
  });

  it('row 5: a load is running, even over a ready group', () => {
    const s = cardAState(aInput(SOME_READY, { loadRunning: true }));
    expect(s.kind).toBe('load-running');
    expect((s as { reason: string }).reason).toBe('Another load is running. Wait for it to finish.');
  });

  it('row 6 (Everything already brought in): 3 moved, 0 back, 0 waiting -> nothing left, no "not resubmitted yet" line', () => {
    const s = cardAState(aInput(EVERYTHING_IN));
    expect(s).toEqual({ kind: 'nothing-left', reason: 'No resubmitted results to bring back.', count: null, waiting: null });
  });

  it('row 6: a timeline with no cell at all has nothing left', () => {
    expect(cardAState(aInput(readiness([]))).kind).toBe('nothing-left');
  });

  it('row 7 (Nothing resubmitted): candidates wait -> the not-resubmitted sentence and the waiting line', () => {
    const s = cardAState(aInput(NOTHING_RESUBMITTED));
    expect(s).toEqual({
      kind: 'none-ready',
      reason: 'Nothing to bring back yet: no result with core comments has been resubmitted.',
      count: null,
      waiting: '4 not resubmitted yet stay out',
    });
  });

  it('row 7: moved results do not make the timeline "nothing left" while others still wait', () => {
    const r = readiness([cell({ programId: 2, moved: 3 }), cell({ programId: 3, waiting: 2 })]);
    expect(cardAState(aInput(r)).kind).toBe('none-ready');
  });

  it('row 8 (Some groups ready): 5 results ready in 2 groups and 6 not resubmitted yet stay out', () => {
    expect(cardAState(aInput(SOME_READY))).toEqual({ kind: 'ready', count: '5 results ready in 2 groups', waiting: '6 not resubmitted yet stay out' });
  });

  it('row 8: no waiting line when nothing waits', () => {
    const r = readiness([cell({ programId: 2, resubmitted: 2, ready: true })]);
    expect(cardAState(aInput(r))).toEqual({ kind: 'ready', count: '2 results ready in 1 group', waiting: null });
  });

  it('uses singular forms for 1 result in 1 group', () => {
    const r = readiness([cell({ programId: 2, resubmitted: 1, ready: true })]);
    expect(cardAState(aInput(r))).toEqual({ kind: 'ready', count: '1 result ready in 1 group', waiting: null });
  });

  it('ready is checked before nothing left: a ready group is never "nothing left"', () => {
    // A cell that is ready and holds results: both candidates and a ready group exist.
    const r = readiness([cell({ programId: 2, carried: 1, ready: true })]);
    expect(cardAState(aInput(r)).kind).toBe('ready');
  });

  describe('count parity with the strip (same readiness answer)', () => {
    // Two ready cells (one with waiting, one with carried), a cell the server does not call ready, and a moved-only cell.
    const CELLS = [
      cell({ programId: 2, resubmitted: 3, waiting: 2, ready: true }),
      cell({ programId: 3, resubmitted: 1, carried: 1, ready: true }),
      cell({ programId: 4, resubmitted: 4, ready: false }),
      cell({ programId: 5, moved: 2 }),
    ];

    it('G and N equal the strip readyCounts(...).cells and heroCount(...) on the same fixture', () => {
      const r = readiness(CELLS);
      const stripG = readyCounts(r.cells, true).cells;
      const stripN = heroCount(r.cells, movableKeys(r.cells, true));
      expect([stripG, stripN]).toEqual([2, 5]);
      expect(cardACounts(r)).toEqual({ results: stripN, groups: stripG });
      expect(cardAState(aInput(r))).toMatchObject({ kind: 'ready', count: `${stripN} results ready in ${stripG} groups` });
    });
  });
});

// ── Card B ────────────────────────────────────────────────────────────────────────────────────────────

const preview = (over: { total?: number; new?: number; resubmitted?: number; carried?: number; window?: 'open' | 'closed'; roundOneOpen?: number } = {}): LoadPreview => ({
  phaseYear: 2026,
  window: over.window ?? 'open',
  round: 2,
  stepPosition: 3,
  toLoad: {
    total: over.total ?? 12,
    new: over.new ?? 7,
    resubmitted: over.resubmitted ?? 5,
    ...(over.carried === undefined ? { carried: 2 } : over.carried < 0 ? {} : { carried: over.carried }),
    byProgram: [],
    byResultType: [],
  },
  returnedNotResubmitted: { total: 0, byProgram: [], byResultType: [] },
  kpGroups: { notInQa: 0, autoChecked: 0, review: 0 },
  skipped: [],
  ...(over.roundOneOpen === undefined ? {} : { roundOneOpen: over.roundOneOpen }),
});

const bInput = (p: LoadPreview, over: Partial<CardBInput> = {}): CardBInput => ({ read: { status: 'ready', preview: p }, cycleOpen: true, loadRunning: false, ...over });

describe('card B state (RBC-R-4, RBC-R-5)', () => {
  it('row 1: no preview read yet, or one in flight -> skeleton', () => {
    expect(cardBState({ read: null, cycleOpen: true, loadRunning: false })).toEqual({ kind: 'loading' });
    expect(cardBState({ read: { status: 'loading' }, cycleOpen: true, loadRunning: false })).toEqual({ kind: 'loading' });
  });

  it('row 2: the preview read failed -> its message and whether it can be retried', () => {
    const read: PreviewRead = { status: 'error', message: 'The Reporting Tool is not answering.', retry: true };
    expect(cardBState({ read, cycleOpen: true, loadRunning: false })).toEqual({ kind: 'read-error', message: 'The Reporting Tool is not answering.', retry: true });
  });

  it('row 2: a missing catalog is shown without retry (the load drawer rule)', () => {
    expect(previewFailure(new ApiError({ status: 409, code: 'LOADS_CATALOG_MISSING', message: 'server text' }))).toEqual({ message: CATALOG_MISSING_MESSAGE, retry: false });
    expect(previewFailure(new ApiError({ status: 503, code: 'SERVICE_UNAVAILABLE', message: 'server text' }))).toEqual({ message: 'server text', retry: true });
  });

  it('row 3: cycle closed', () => {
    const s = cardBState(bInput(preview(), { cycleOpen: false }));
    expect(s).toMatchObject({ kind: 'cycle-closed', reason: 'This cycle is closed, so no results can be brought in.' });
  });

  it('row 3 beats rows 4 to 7', () => {
    const s = cardBState(bInput(preview({ window: 'closed', roundOneOpen: 3, total: 0 }), { cycleOpen: false, loadRunning: true }));
    expect(s.kind).toBe('cycle-closed');
  });

  it('row 4: window closed -> today WINDOW_CLOSED_MESSAGE', () => {
    expect(cardBState(bInput(preview({ window: 'closed' })))).toMatchObject({ kind: 'window-closed', reason: WINDOW_CLOSED_MESSAGE });
  });

  it('row 4 beats rows 5 to 7', () => {
    expect(cardBState(bInput(preview({ window: 'closed', roundOneOpen: 3, total: 0 }), { loadRunning: true })).kind).toBe('window-closed');
  });

  it('row 5 (Round 1 still open): 3 round-1 results have not been closed by step 1 yet, so round 2 cannot load.', () => {
    expect(cardBState(bInput(preview({ roundOneOpen: 3 })))).toMatchObject({ kind: 'round-one-open', reason: '3 round-1 results have not been closed by step 1 yet, so round 2 cannot load.' });
  });

  it('row 5: singular for 1', () => {
    expect(cardBState(bInput(preview({ roundOneOpen: 1 })))).toMatchObject({ reason: '1 round-1 result has not been closed by step 1 yet, so round 2 cannot load.' });
    expect(roundOneOpenText(1)).toBe('1 round-1 result has not been closed by step 1 yet, so round 2 cannot load.');
  });

  it('row 5 beats rows 6 and 7', () => {
    expect(cardBState(bInput(preview({ roundOneOpen: 2, total: 0 }), { loadRunning: true })).kind).toBe('round-one-open');
  });

  it('row 5: roundOneOpen 0 or absent does not hold the card', () => {
    expect(cardBState(bInput(preview({ roundOneOpen: 0 }))).kind).toBe('ready');
    expect(cardBState(bInput(preview())).kind).toBe('ready');
  });

  it('row 6: a load is running', () => {
    expect(cardBState(bInput(preview(), { loadRunning: true }))).toMatchObject({ kind: 'load-running', reason: 'Another load is running. Wait for it to finish.' });
  });

  it('row 6 beats row 7', () => {
    expect(cardBState(bInput(preview({ total: 0, new: 0, resubmitted: 0, carried: 0 }), { loadRunning: true })).kind).toBe('load-running');
  });

  it("row 7: toLoad.total = 0 -> Nothing to load right now: no submitted result in this timeline's scope qualifies.", () => {
    expect(cardBState(bInput(preview({ total: 0, new: 0, resubmitted: 0, carried: 0 })))).toEqual({
      kind: 'nothing-to-load',
      reason: "Nothing to load right now: no submitted result in this timeline's scope qualifies.",
      count: null,
    });
  });

  it('row 8 (Preview with results): 12 results: 5 new · 5 resubmitted · 2 carried', () => {
    expect(cardBState(bInput(preview({ total: 12, new: 7, resubmitted: 5, carried: 2 })))).toEqual({ kind: 'ready', count: '12 results: 5 new · 5 resubmitted · 2 carried' });
  });
});

describe('card B count (RBC-R-4)', () => {
  const count = (o: Parameters<typeof preview>[0]) => cardBCountText(preview(o).toLoad);

  it('shows new − carried, never the raw new (7 new with 2 carried reads 5 new)', () => {
    expect(count({ total: 12, new: 7, resubmitted: 5, carried: 2 })).toBe('12 results: 5 new · 5 resubmitted · 2 carried');
  });

  it('reads carried as 0 when the server does not send it', () => {
    expect(count({ total: 12, new: 7, resubmitted: 5, carried: -1 })).toBe('12 results: 7 new · 5 resubmitted');
  });

  it('omits every zero part', () => {
    expect(count({ total: 4, new: 4, resubmitted: 0, carried: 0 })).toBe('4 results: 4 new');
    expect(count({ total: 3, new: 2, resubmitted: 0, carried: 2 })).toBe('3 results: 2 carried');
    expect(count({ total: 5, new: 0, resubmitted: 5, carried: 0 })).toBe('5 results: 5 resubmitted');
  });

  it('uses the singular for 1 result', () => {
    expect(count({ total: 1, new: 1, resubmitted: 0, carried: 0 })).toBe('1 result: 1 new');
  });
});

describe('choice copy (RBC-R-1, RBC-R-2, RBC-R-4, RBC-N-4)', () => {
  it('says what the requirements say, word for word', () => {
    expect(CHOICE_COPY.title).toBe('Bring results into round 2');
    expect(CHOICE_COPY.subtitle).toBe('There are two ways to fill round 2 for the Lead assessors. They take different results.');
    expect(CHOICE_COPY.timelineLine('December batch')).toBe('December batch · QA round 2');
    expect(CHOICE_COPY.cardA).toEqual({
      heading: 'Bring back resubmitted results',
      text: 'Takes only results already in this timeline that had a round-1 comment on a core field and were resubmitted in the Reporting Tool, plus results carried to the Lead. You choose the groups. No new result is loaded.',
      button: 'Pick programs and result types',
      loading: 'Checking which results can come back',
    });
    expect(CHOICE_COPY.cardB).toEqual({
      heading: 'Load from the Reporting Tool',
      text: "Checks the Reporting Tool for this timeline's whole scope and loads everything that qualifies: new results, results resubmitted after a return (whatever their comments were, core or not), and results carried to the Lead.",
      note: 'This also loads resubmitted results that only had comments on non-core fields.',
      button: 'Review and load',
      loading: 'Checking what the Reporting Tool would load',
    });
  });

  it('is English only (RBC-N-4): no accented letters in any text', () => {
    const all = JSON.stringify(CHOICE_COPY);
    // Printable ASCII only (JSON.stringify already escapes control characters), plus the middle dot.
    expect(all).not.toMatch(/[^ -~·]/);
  });
});

// Mechanical completeness of the two copied precedence tables (KZ-changes--round-one-finish-all-fields-1).
describe('precedence tables are fully covered', () => {
  it('card A: 8 rows, each reachable and in order', () => {
    const rows: CardAState['kind'][] = [];
    const push = (s: CardAState) => rows.push(s.kind);
    push(cardAState({ read: null, fresh: false, cycleOpen: true, loadRunning: false })); // 1
    push(cardAState({ read: { status: 'error', message: 'm', retry: false }, fresh: true, cycleOpen: true, loadRunning: false })); // 2
    push(cardAState(aInput(readiness([], { available: false, reason: 'CYCLE_CLOSED', target: null })))); // 3
    push(cardAState(aInput(SOME_READY, { cycleOpen: false }))); // 4
    push(cardAState(aInput(SOME_READY, { loadRunning: true }))); // 5
    push(cardAState(aInput(EVERYTHING_IN))); // 6
    push(cardAState(aInput(NOTHING_RESUBMITTED))); // 7
    push(cardAState(aInput(SOME_READY))); // 8
    expect(rows).toEqual(['loading', 'read-error', 'unavailable', 'cycle-closed', 'load-running', 'nothing-left', 'none-ready', 'ready']);
    expect(new Set(rows).size).toBe(8);
  });

  it('card B: 8 rows, each reachable and in order', () => {
    const rows: CardBState['kind'][] = [];
    const push = (s: CardBState) => rows.push(s.kind);
    push(cardBState({ read: null, cycleOpen: true, loadRunning: false })); // 1
    push(cardBState({ read: { status: 'error', message: 'm', retry: false }, cycleOpen: true, loadRunning: false })); // 2
    push(cardBState(bInput(preview(), { cycleOpen: false }))); // 3
    push(cardBState(bInput(preview({ window: 'closed' })))); // 4
    push(cardBState(bInput(preview({ roundOneOpen: 3 })))); // 5
    push(cardBState(bInput(preview(), { loadRunning: true }))); // 6
    push(cardBState(bInput(preview({ total: 0, new: 0, resubmitted: 0, carried: 0 })))); // 7
    push(cardBState(bInput(preview()))); // 8
    expect(rows).toEqual(['loading', 'read-error', 'cycle-closed', 'window-closed', 'round-one-open', 'load-running', 'nothing-to-load', 'ready']);
    expect(new Set(rows).size).toBe(8);
  });
});
