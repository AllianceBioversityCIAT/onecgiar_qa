import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Observable, Subject, of, throwError } from 'rxjs';
import { LoadsApi } from '../../../core/api/loads-api';
import { EarlyCellRef, EarlyReadiness, LoadStarted } from '../../../core/api/loads.models';
import { ApiError, CLIENT_ERROR } from '../../../core/http/api-envelope';
import { Toasts } from '../../../core/http/toasts';
import { CycleLoads, EndedLoad } from './cycle-loads';
import { CycleStore } from './cycle-store';
import { Timeline } from './cycle.mock';
import { EarlyMove } from './early-move';

// @akili-spec changes/move-ahead-early (front contract § 1-2: errors, idempotency, re-read on 409)
const T58: Timeline = { id: 't58', apiId: 58, name: 'December batch', kind: 'Official', status: 'Live', results: 43, programs: [], types: [], steps: [] };
const T59: Timeline = { ...T58, id: 't59', apiId: 59, name: 'January batch', kind: 'Sub-timeline' };

const readiness = (over: Partial<EarlyReadiness> = {}): EarlyReadiness => ({
  available: true,
  target: { round: 2, stepPosition: 3, stepName: 'QA open for Lead Assessors' },
  cells: [
    { programId: 2, programCode: 'SP02', resultTypeKey: 'policy_change', resubmitted: 1, carried: 0, waiting: 1, moved: 0, ready: false },
    { programId: 3, programCode: 'SP03', resultTypeKey: 'policy_change', resubmitted: 2, carried: 0, waiting: 0, moved: 0, ready: true },
  ],
  totals: { resubmitted: 3, carried: 0, waiting: 1, moved: 0 },
  ...over,
});

const apiError = (status: number, code: string, message = 'server text') => new ApiError({ status, code, message });
const SP03: EarlyCellRef[] = [{ programId: 3, resultTypeKey: 'policy_change' }];
const SP03_SP09: EarlyCellRef[] = [...SP03, { programId: 9, resultTypeKey: 'policy_change' }];

describe('EarlyMove', () => {
  let readAnswer: () => Observable<EarlyReadiness>;
  let startAnswer: () => Observable<LoadStarted>;
  let api: { earlyReadiness: ReturnType<typeof vi.fn>; startEarly: ReturnType<typeof vi.fn> };
  let loads: { running: ReturnType<typeof signal<boolean>>; ended: ReturnType<typeof signal<EndedLoad | null>>; track: ReturnType<typeof vi.fn>; resume: ReturnType<typeof vi.fn> };
  let store: { canWrite: ReturnType<typeof signal<boolean>>; timelines: ReturnType<typeof signal<readonly Timeline[]>>; load: ReturnType<typeof vi.fn> };
  let toasts: { error: ReturnType<typeof vi.fn>; success: ReturnType<typeof vi.fn> };
  let early: EarlyMove;

  const keys = () => api.startEarly.mock.calls.map((c) => c[3] as string);
  const flush = async () => {
    for (let i = 0; i < 6; i++) await Promise.resolve();
  };

  beforeEach(() => {
    readAnswer = () => of(readiness());
    startAnswer = () => of({ id: 50, status: 'running' });
    api = {
      earlyReadiness: vi.fn(() => readAnswer()),
      startEarly: vi.fn(() => startAnswer()),
    };
    loads = { running: signal(false), ended: signal<EndedLoad | null>(null), track: vi.fn(), resume: vi.fn(async () => undefined) };
    store = { canWrite: signal(true), timelines: signal<readonly Timeline[]>([T58]), load: vi.fn(async () => true) };
    toasts = { error: vi.fn(), success: vi.fn() };
    TestBed.configureTestingModule({
      providers: [
        EarlyMove,
        { provide: LoadsApi, useValue: api },
        { provide: CycleLoads, useValue: loads },
        { provide: CycleStore, useValue: store },
        { provide: Toasts, useValue: toasts },
      ],
    });
    early = TestBed.inject(EarlyMove);
  });

  describe('reading the matrix', () => {
    it('shows loading, then the readiness of the timeline', async () => {
      const answer = new Subject<EarlyReadiness>();
      readAnswer = () => answer;
      const done = early.read(58);
      expect(early.stateOf(58)?.status).toBe('loading');
      answer.next(readiness());
      answer.complete();
      await done;
      const state = early.stateOf(58);
      expect(state?.status).toBe('ready');
      expect(state?.status === 'ready' && state.readiness.cells.length).toBe(2);
    });

    it('reads once per timeline when asked to ensure it', async () => {
      await early.ensure(58);
      await early.ensure(58);
      expect(api.earlyReadiness).toHaveBeenCalledTimes(1);
    });

    it('opening the drawer reads the matrix again, keeping the last answer on screen while it runs', async () => {
      await early.ensure(58);
      const again = new Subject<EarlyReadiness>();
      readAnswer = () => again;
      early.openDrawer(T58);
      expect(api.earlyReadiness).toHaveBeenCalledTimes(2);
      const during = early.stateOf(58);
      expect(during?.status).toBe('loading');
      expect(during?.status === 'loading' && during.readiness?.cells.length).toBe(2);
      again.next(readiness({ totals: { resubmitted: 0, carried: 0, waiting: 0, moved: 3 } }));
      again.complete();
      await flush();
      const after = early.stateOf(58);
      expect(after?.status === 'ready' && after.readiness.totals.moved).toBe(3);
    });

    it('drops a stale answer when a newer read already landed', async () => {
      const first = new Subject<EarlyReadiness>();
      readAnswer = () => first;
      const a = early.read(58);
      readAnswer = () => of(readiness({ totals: { resubmitted: 0, carried: 0, waiting: 0, moved: 9 } }));
      await early.read(58);
      first.next(readiness());
      first.complete();
      await a;
      const state = early.stateOf(58);
      expect(state?.status === 'ready' && state.readiness.totals.moved).toBe(9);
    });

    it('503: says readiness is unavailable and offers a retry', async () => {
      readAnswer = () => throwError(() => apiError(503, 'SERVICE_UNAVAILABLE'));
      await early.read(58);
      const state = early.stateOf(58);
      expect(state?.status).toBe('error');
      expect(state?.status === 'error' && state.retry).toBe(true);
      expect(state?.status === 'error' && state.message).toMatch(/unavailable/i);
    });

    it('409 catalog missing: catalog message, no retry (the move stays hidden)', async () => {
      readAnswer = () => throwError(() => apiError(409, 'LOADS_CATALOG_MISSING'));
      await early.read(58);
      const state = early.stateOf(58);
      expect(state?.status === 'error' && state.retry).toBe(false);
      expect(state?.status === 'error' && state.message).toMatch(/no QA fields/i);
    });

    it('404: the timeline is gone, the timeline list reloads', async () => {
      readAnswer = () => throwError(() => apiError(404, 'TIMELINES_NOT_FOUND'));
      await early.read(58);
      expect(store.load).toHaveBeenCalledWith(true);
      expect(early.stateOf(58)?.status).toBe('error');
    });

    it('knows which timelines already have results moved early', async () => {
      readAnswer = () => of(readiness({ totals: { resubmitted: 0, carried: 0, waiting: 0, moved: 4 } }));
      await early.read(58);
      expect(early.movedTimelines().has(58)).toBe(true);
    });
  });

  describe('moving', () => {
    beforeEach(async () => {
      early.openDrawer(T58);
      await flush();
      // Only the reads a move triggers count below.
      api.earlyReadiness.mockClear();
    });

    it('starts the move with the chosen cells and a fresh key, then follows it like any load', async () => {
      expect(await early.move(SP03)).toBe(true);
      expect(api.startEarly).toHaveBeenCalledWith(58, 'December batch', SP03, expect.any(String));
      expect(keys()[0]).toBeTruthy();
      expect(loads.track).toHaveBeenCalledWith(T58, { id: 50, status: 'running' }, 'step-three');
      expect(early.open()).toBe(false);
      expect(early.error()).toBeNull();
    });

    it('a second tap while the move is in flight sends nothing', async () => {
      const answer = new Subject<LoadStarted>();
      startAnswer = () => answer;
      const first = early.move(SP03);
      expect(early.moving()).toBe(true);
      expect(await early.move(SP03)).toBe(false);
      answer.next({ id: 50, status: 'running' });
      answer.complete();
      await first;
      expect(api.startEarly).toHaveBeenCalledTimes(1);
    });

    it('does not start while another load runs or the cycle is read only', async () => {
      loads.running.set(true);
      expect(await early.move(SP03)).toBe(false);
      loads.running.set(false);
      store.canWrite.set(false);
      expect(await early.move(SP03)).toBe(false);
      expect(api.startEarly).not.toHaveBeenCalled();
    });

    it('409 EARLY_CELLS_NOT_READY: shows the message, re-reads the matrix, and the next try has a new key', async () => {
      startAnswer = () => throwError(() => apiError(409, 'EARLY_CELLS_NOT_READY'));
      expect(await early.move(SP03)).toBe(false);
      expect(early.error()).toMatch(/no longer ready/i);
      expect(api.earlyReadiness).toHaveBeenCalledWith(58);
      startAnswer = () => of({ id: 51, status: 'running' });
      await early.move(SP03);
      expect(keys()[1]).not.toBe(keys()[0]);
    });

    it('a thin replayed refusal (no cells, no message) still reads in plain words and re-reads the matrix', async () => {
      startAnswer = () => throwError(() => new ApiError({ status: 409, code: 'EARLY_CELLS_NOT_READY' } as never));
      await early.move(SP03);
      expect(early.error()).toMatch(/no longer ready/i);
      expect(api.earlyReadiness).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['503', () => apiError(503, 'SERVICE_UNAVAILABLE')],
      ['a network failure', () => new ApiError({ status: 0, code: CLIENT_ERROR.NETWORK, message: 'offline' })],
      ['IDEMPOTENCY_IN_PROGRESS', () => apiError(409, 'IDEMPOTENCY_IN_PROGRESS')],
    ])('after %s, the retry of the same cells keeps the same key', async (_label, error) => {
      startAnswer = () => throwError(error);
      await early.move(SP03);
      startAnswer = () => of({ id: 52, status: 'running' });
      await early.move(SP03);
      expect(keys()).toHaveLength(2);
      expect(keys()[1]).toBe(keys()[0]);
    });

    it.each([
      ['422 IDEMPOTENCY_KEY_REUSED', () => apiError(422, 'IDEMPOTENCY_KEY_REUSED')],
      ['409 LOAD_ROUND_ONE_OPEN', () => apiError(409, 'LOAD_ROUND_ONE_OPEN')],
      ['400 VALIDATION_FAILED', () => apiError(400, 'VALIDATION_FAILED')],
    ])('after a 4xx (%s), the next try has a new key', async (_label, error) => {
      startAnswer = () => throwError(error);
      await early.move(SP03);
      startAnswer = () => of({ id: 53, status: 'running' });
      await early.move(SP03);
      expect(keys()[1]).not.toBe(keys()[0]);
    });

    it('after a 5xx, changing the chosen cells sends a new key (another body)', async () => {
      startAnswer = () => throwError(() => apiError(503, 'SERVICE_UNAVAILABLE'));
      await early.move(SP03);
      startAnswer = () => of({ id: 54, status: 'running' });
      await early.move(SP03_SP09);
      expect(keys()[1]).not.toBe(keys()[0]);
    });

    it('after a 5xx, the same cells in another order are another body: new key', async () => {
      startAnswer = () => throwError(() => apiError(503, 'SERVICE_UNAVAILABLE'));
      await early.move(SP03_SP09);
      startAnswer = () => of({ id: 55, status: 'running' });
      await early.move([...SP03_SP09].reverse());
      expect(keys()[1]).not.toBe(keys()[0]);
    });

    it('a step refusal re-reads the matrix (it then hides the move)', async () => {
      startAnswer = () => throwError(() => apiError(409, 'EARLY_STEP_NOT_PROGRAMS'));
      await early.move(SP03);
      expect(early.error()).toMatch(/programs step/i);
      expect(api.earlyReadiness).toHaveBeenCalledWith(58);
    });

    it('another load running: follows it', async () => {
      startAnswer = () => throwError(() => apiError(409, 'LOADS_ALREADY_RUNNING'));
      await early.move(SP03);
      expect(loads.resume).toHaveBeenCalled();
      expect(early.error()).toMatch(/another load/i);
    });

    it('a refusal shown in the open drawer is not also a toast', async () => {
      startAnswer = () => throwError(() => apiError(409, 'EARLY_CELLS_NOT_READY'));
      await early.move(SP03);
      expect(early.error()).toMatch(/no longer ready/i);
      expect(toasts.error).not.toHaveBeenCalled();
    });

    it('a refusal that lands after the drawer closed is told as a toast, never lost', async () => {
      const answer = new Subject<LoadStarted>();
      startAnswer = () => answer;
      const done = early.move(SP03);
      early.open.set(false);
      answer.error(apiError(409, 'EARLY_CELLS_NOT_READY'));
      expect(await done).toBe(false);
      expect(toasts.error).toHaveBeenCalledWith(expect.stringMatching(/no longer ready/i));
    });

    it("a refusal of one timeline goes to a toast, not into another timeline's open drawer", async () => {
      store.timelines.set([T58, T59]);
      const answer = new Subject<LoadStarted>();
      startAnswer = () => answer;
      const done = early.move(SP03);
      early.open.set(false);
      early.openDrawer(T59);
      answer.error(apiError(503, 'SERVICE_UNAVAILABLE'));
      await done;
      expect(toasts.error).toHaveBeenCalledTimes(1);
      expect(early.error()).toBeNull();
      expect(early.open()).toBe(true);
      expect(early.timeline()).toBe(T59);
    });

    it("an accepted move of one timeline leaves another timeline's open drawer open", async () => {
      store.timelines.set([T58, T59]);
      const answer = new Subject<LoadStarted>();
      startAnswer = () => answer;
      const done = early.move(SP03);
      early.open.set(false);
      early.openDrawer(T59);
      answer.next({ id: 50, status: 'running' });
      answer.complete();
      expect(await done).toBe(true);
      expect(loads.track).toHaveBeenCalledWith(T58, { id: 50, status: 'running' }, 'step-three');
      expect(early.open()).toBe(true);
      expect(early.timeline()).toBe(T59);
    });

    it('the error clears when the drawer opens again', async () => {
      startAnswer = () => throwError(() => apiError(503, 'SERVICE_UNAVAILABLE'));
      await early.move(SP03);
      expect(early.error()).toBeTruthy();
      early.openDrawer(T58);
      expect(early.error()).toBeNull();
    });
  });

  it('re-reads the matrix of a timeline when its early move ends, summary read or not', async () => {
    loads.ended.set({ apiId: 58, early: true });
    TestBed.tick();
    await flush();
    expect(api.earlyReadiness).toHaveBeenCalledWith(58);
  });

  it('a normal load that ends does not read the matrix', async () => {
    loads.ended.set({ apiId: 58, early: false });
    TestBed.tick();
    await flush();
    expect(api.earlyReadiness).not.toHaveBeenCalled();
  });
});

// @akili-spec changes/round-two-move-existing-only (DD-3, DD-12, RTM-R-7)
describe('EarlyMove, round-2 catch-up', () => {
  let api: { earlyReadiness: ReturnType<typeof vi.fn>; startEarly: ReturnType<typeof vi.fn> };
  let toasts: { error: ReturnType<typeof vi.fn>; success: ReturnType<typeof vi.fn> };
  let startAnswer: () => Observable<LoadStarted>;
  let early: EarlyMove;

  beforeEach(() => {
    startAnswer = () => of({ id: 50, status: 'running' });
    api = { earlyReadiness: vi.fn(() => of(readiness())), startEarly: vi.fn(() => startAnswer()) };
    toasts = { error: vi.fn(), success: vi.fn() };
    TestBed.configureTestingModule({
      providers: [
        EarlyMove,
        { provide: LoadsApi, useValue: api },
        { provide: CycleLoads, useValue: { running: signal(false), ended: signal<EndedLoad | null>(null), track: vi.fn(), resume: vi.fn(async () => undefined) } },
        { provide: CycleStore, useValue: { canWrite: signal(true), timelines: signal<readonly Timeline[]>([T58]), load: vi.fn(async () => true) } },
        { provide: Toasts, useValue: toasts },
      ],
    });
    early = TestBed.inject(EarlyMove);
  });

  it('openDrawerFor(id, true) marks the catch-up, and a later openDrawer(t) resets it to false', () => {
    early.openDrawerFor(58, true);
    expect(early.catchUp()).toBe(true);
    early.openDrawer(T58);
    expect(early.catchUp()).toBe(false);
  });

  it('openDrawerFor(id) alone opens the step 2 → 3 move', () => {
    early.openDrawerFor(58, true);
    early.openDrawerFor(58);
    expect(early.catchUp()).toBe(false);
  });

  it('an accepted catch-up toasts the round-2 words; a step 2 → 3 move keeps its own', async () => {
    early.openDrawer(T58, true);
    await early.move(SP03);
    expect(toasts.success).toHaveBeenLastCalledWith('Results are entering round 2. Lead assessors can review them as they arrive.');
    early.openDrawer(T58);
    await early.move(SP03);
    expect(toasts.success).toHaveBeenLastCalledWith('Results are moving to step 3. Lead assessors can review them as they arrive.');
  });

  it('an accepted catch-up tracks the load as a catch-up, so its summary is titled for round 2', async () => {
    const track = TestBed.inject(CycleLoads).track as ReturnType<typeof vi.fn>;
    early.openDrawer(T58, true);
    await early.move(SP03);
    expect(track).toHaveBeenCalledWith(T58, { id: 50, status: 'running' }, 'catch-up');
  });

  it('a refusal in the open catch-up drawer reads the catch-up words', async () => {
    startAnswer = () => throwError(() => apiError(409, 'EARLY_STEP_NOT_PROGRAMS'));
    early.openDrawer(T58, true);
    await early.move(SP03);
    expect(early.error()).toBe('The Lead assessors step is no longer in progress, so results can no longer be brought into round 2.');
  });

  it('a refusal that lands after the drawer closed uses the kind the move started as', async () => {
    const answer = new Subject<LoadStarted>();
    startAnswer = () => answer;
    early.openDrawer(T58, true);
    const done = early.move(SP03);
    early.open.set(false);
    // A step 2 → 3 open flips the drawer kind before the answer lands; the move keeps its own.
    early.openDrawer(T58);
    early.open.set(false);
    answer.error(apiError(409, 'EARLY_CELLS_NOT_READY'));
    await done;
    expect(toasts.error).toHaveBeenCalledWith(expect.stringMatching(/nothing left to bring/i));
    expect(toasts.error).not.toHaveBeenCalledWith(expect.stringMatching(/no longer ready/i));
  });
});
