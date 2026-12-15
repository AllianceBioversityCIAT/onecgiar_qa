import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Observable, Subject, of, throwError } from 'rxjs';
import { EarlyCellRef } from '../../../core/api/loads.models';
import { StepTwoMovesApi } from '../../../core/api/step-two-moves-api';
import { StepTwoMoveItem, StepTwoMoveResult, StepTwoReadiness } from '../../../core/api/step-two-moves.models';
import { AuthSession } from '../../../core/auth/auth-session';
import { ApiError, CLIENT_ERROR } from '../../../core/http/api-envelope';
import { Toasts } from '../../../core/http/toasts';
import { CycleStore } from './cycle-store';
import { Timeline } from './cycle.mock';
import { STEP_TWO_READ_FAILED, stepTwoMovedMessage, stepTwoMoveErrorMessage, stepTwoReasonText } from './early-copy';
import { StepTwoMove } from './step-two-move';

// @akili-spec changes/move-ahead-early-step-two (front contract § 1-4: read, move, errors, idempotency, same key after a crash)
const T58: Timeline = { id: 't58', apiId: 58, name: 'December batch', kind: 'Official', status: 'Live', results: 43, programs: [], types: [], steps: [] };
const T59: Timeline = { ...T58, id: 't59', apiId: 59, name: 'January batch', kind: 'Sub-timeline' };

const readiness = (over: Partial<StepTwoReadiness> = {}): StepTwoReadiness => ({
  available: true,
  target: { round: 1, stepPosition: 2, stepName: 'Programs' },
  cells: [
    { programId: 2, programCode: 'SP02', resultTypeKey: 'policy_change', assessed: 1, notAssessed: 1, wouldNotFinish: 0, moved: 0, ready: false },
    { programId: 3, programCode: 'SP03', resultTypeKey: 'policy_change', assessed: 2, notAssessed: 0, wouldNotFinish: 0, moved: 0, ready: true },
  ],
  totals: { assessed: 3, notAssessed: 1, wouldNotFinish: 0, moved: 0 },
  ...over,
});

const apiError = (status: number, code: string, message = 'server text') => new ApiError({ status, code, message });
const SP03: EarlyCellRef[] = [{ programId: 3, resultTypeKey: 'policy_change' }];
const SP03_SP09: EarlyCellRef[] = [...SP03, { programId: 9, resultTypeKey: 'policy_change' }];
const DONE: StepTwoMoveResult = { id: 7, counts: { returned: 1, qualityAssessed: 1 }, cells: SP03 };
/** 5 Nov 2026, 10:00 UTC: "now" of the tests that read the history. */
const NOW = Date.parse('2026-11-05T10:00:00.000Z');
const moveItem = (over: Partial<StepTwoMoveItem> = {}): StepTwoMoveItem => ({
  id: 7,
  movedAt: '2026-11-05T10:00:02.000Z',
  movedBy: { id: 1, nickname: 'Ada' },
  cells: SP03,
  counts: { returned: 1, qualityAssessed: 1 },
  ...over,
});

describe('StepTwoMove', () => {
  let readAnswer: () => Observable<StepTwoReadiness>;
  let moveAnswer: () => Observable<StepTwoMoveResult>;
  let historyAnswer: () => Observable<readonly StepTwoMoveItem[]>;
  let api: { readiness: ReturnType<typeof vi.fn>; move: ReturnType<typeof vi.fn>; history: ReturnType<typeof vi.fn> };
  let store: { canWrite: ReturnType<typeof signal<boolean>>; timelines: ReturnType<typeof signal<readonly Timeline[]>>; load: ReturnType<typeof vi.fn> };
  let toasts: { error: ReturnType<typeof vi.fn>; success: ReturnType<typeof vi.fn> };
  /** Who is signed in: Ada (id 1), the `movedBy` of `moveItem()`. */
  let session: { user: ReturnType<typeof signal<{ id: number } | null>> };
  let stepTwo: StepTwoMove;
  /** Order of the calls to the server, to prove "history first". */
  let calls: string[];

  const keys = () => api.move.mock.calls.map((c) => c[3] as string);
  const flush = async () => {
    for (let i = 0; i < 8; i++) await Promise.resolve();
  };

  beforeEach(() => {
    calls = [];
    readAnswer = () => of(readiness());
    moveAnswer = () => of(DONE);
    historyAnswer = () => of([]);
    api = {
      readiness: vi.fn(() => (calls.push('readiness'), readAnswer())),
      move: vi.fn(() => (calls.push('move'), moveAnswer())),
      history: vi.fn(() => (calls.push('history'), historyAnswer())),
    };
    store = { canWrite: signal(true), timelines: signal<readonly Timeline[]>([T58]), load: vi.fn(async () => true) };
    toasts = { error: vi.fn(), success: vi.fn() };
    session = { user: signal<{ id: number } | null>({ id: 1 }) };
    TestBed.configureTestingModule({
      providers: [
        StepTwoMove,
        { provide: StepTwoMovesApi, useValue: api },
        { provide: CycleStore, useValue: store },
        { provide: Toasts, useValue: toasts },
        { provide: AuthSession, useValue: session },
      ],
    });
    stepTwo = TestBed.inject(StepTwoMove);
  });

  describe('reading the matrix', () => {
    it('shows loading, then the readiness of the timeline', async () => {
      const answer = new Subject<StepTwoReadiness>();
      readAnswer = () => answer;
      const done = stepTwo.read(58);
      expect(stepTwo.stateOf(58)?.status).toBe('loading');
      answer.next(readiness());
      answer.complete();
      await done;
      const state = stepTwo.stateOf(58);
      expect(state?.status === 'ready' && state.readiness.cells.length).toBe(2);
    });

    it('reads once per timeline when asked to ensure it', async () => {
      await stepTwo.ensure(58);
      await stepTwo.ensure(58);
      expect(api.readiness).toHaveBeenCalledTimes(1);
    });

    it('opening the drawer reads the matrix again, keeping the last answer on screen while it runs', async () => {
      await stepTwo.ensure(58);
      const again = new Subject<StepTwoReadiness>();
      readAnswer = () => again;
      stepTwo.openDrawerFor(58);
      expect(stepTwo.open()).toBe(true);
      expect(stepTwo.timeline()).toBe(T58);
      expect(api.readiness).toHaveBeenCalledTimes(2);
      const during = stepTwo.stateOf(58);
      expect(during?.status === 'loading' && during.readiness?.cells.length).toBe(2);
    });

    it('an unavailable answer stays data: the matrix comes with its reason, never an error', async () => {
      readAnswer = () => of(readiness({ available: false, reason: 'STEP_NOT_ASSESSORS' }));
      await stepTwo.read(58);
      const state = stepTwo.stateOf(58);
      expect(state?.status === 'ready' && state.readiness.reason).toBe('STEP_NOT_ASSESSORS');
    });

    it('404: the timeline is gone, the timeline list reloads, no retry', async () => {
      readAnswer = () => throwError(() => apiError(404, 'TIMELINES_NOT_FOUND'));
      await stepTwo.read(58);
      expect(store.load).toHaveBeenCalledWith(true);
      const state = stepTwo.stateOf(58);
      expect(state?.status === 'error' && state.retry).toBe(false);
    });

    // Release order: a back without this route answers 404 with another code (`NOT_FOUND`, or no envelope at all).
    it.each([
      ['NOT_FOUND (the server does not know the route)', () => apiError(404, 'NOT_FOUND')],
      ['no envelope (a proxy)', () => apiError(404, CLIENT_ERROR.UNEXPECTED_RESPONSE)],
    ])('404 %s: the move does not exist on this server, so the read ends as absent: nothing to show, no retry, no reload', async (_label, error) => {
      readAnswer = () => throwError(error);
      await stepTwo.read(58);
      const state = stepTwo.stateOf(58);
      expect(state?.status === 'error' && state.absent).toBe(true);
      expect(state?.status === 'error' && state.retry).toBe(false);
      // The strip hides on `absent`; a drawer that was already open still reads words, never an empty alert.
      expect(state?.status === 'error' && state.message).toBe(STEP_TWO_READ_FAILED);
      expect(store.load).not.toHaveBeenCalled();
      expect(stepTwo.movedTimelines().has(58)).toBe(false);
    });

    it('a missing timeline is not "absent": it keeps its own words', async () => {
      readAnswer = () => throwError(() => apiError(404, 'TIMELINES_NOT_FOUND'));
      await stepTwo.read(58);
      const state = stepTwo.stateOf(58);
      expect(state?.status === 'error' && state.absent).toBeFalsy();
      expect(state?.status === 'error' && state.message).toMatch(/no longer exists/i);
    });

    it('any other failure offers a retry', async () => {
      readAnswer = () => throwError(() => apiError(500, 'INTERNAL_ERROR'));
      await stepTwo.read(58);
      const state = stepTwo.stateOf(58);
      expect(state?.status === 'error' && state.retry).toBe(true);
    });

    it('knows which timelines already have results moved to step 2', async () => {
      expect(stepTwo.movedTimelines().has(58)).toBe(false);
      readAnswer = () => of(readiness({ totals: { assessed: 0, notAssessed: 0, wouldNotFinish: 0, moved: 4 } }));
      await stepTwo.read(58);
      expect(stepTwo.movedTimelines().has(58)).toBe(true);
    });
  });

  describe('moving', () => {
    beforeEach(async () => {
      stepTwo.openDrawer(T58);
      await flush();
      // Only the calls a move triggers count below.
      api.readiness.mockClear();
      calls = [];
    });

    it('sends the chosen cells with a fresh key; the answer is the finished move: says what moved and reads the matrix again', async () => {
      expect(await stepTwo.move(SP03)).toBe(true);
      expect(api.move).toHaveBeenCalledWith(58, 'December batch', SP03, expect.any(String));
      expect(keys()[0]).toBeTruthy();
      expect(stepTwo.open()).toBe(false);
      expect(stepTwo.error()).toBeNull();
      // The real number moved is counts.returned + counts.qualityAssessed (§ 2), not the hero.
      expect(toasts.success).toHaveBeenCalledWith(expect.stringMatching(/^2 results moved to step 2/));
      await flush();
      expect(api.readiness).toHaveBeenCalledWith(58);
    });

    it('every new move gets a new key', async () => {
      await stepTwo.move(SP03);
      stepTwo.openDrawer(T58);
      await stepTwo.move(SP03);
      expect(keys()).toHaveLength(2);
      expect(keys()[1]).not.toBe(keys()[0]);
    });

    it('a second tap while the move is in flight sends nothing', async () => {
      const answer = new Subject<StepTwoMoveResult>();
      moveAnswer = () => answer;
      const first = stepTwo.move(SP03);
      expect(stepTwo.moving()).toBe(true);
      expect(await stepTwo.move(SP03)).toBe(false);
      answer.next(DONE);
      answer.complete();
      await first;
      expect(api.move).toHaveBeenCalledTimes(1);
      expect(stepTwo.moving()).toBe(false);
    });

    it('does not move when the cycle is read only, nor with no cell chosen', async () => {
      expect(await stepTwo.move([])).toBe(false);
      store.canWrite.set(false);
      expect(await stepTwo.move(SP03)).toBe(false);
      expect(api.move).not.toHaveBeenCalled();
    });

    it('409 EARLY_CELLS_NOT_READY: shows the message, re-reads the matrix, moves nothing, and the next try has a new key', async () => {
      moveAnswer = () => throwError(() => apiError(409, 'EARLY_CELLS_NOT_READY'));
      expect(await stepTwo.move(SP03)).toBe(false);
      expect(stepTwo.error()).toMatch(/no longer ready/i);
      expect(stepTwo.open()).toBe(true);
      expect(api.readiness).toHaveBeenCalledWith(58);
      // A first try refused: it is not a retry, so there is no history to ask.
      expect(api.history).not.toHaveBeenCalled();
      expect(toasts.success).not.toHaveBeenCalled();
      moveAnswer = () => of(DONE);
      await stepTwo.move(SP03);
      expect(keys()[1]).not.toBe(keys()[0]);
    });

    it('a thin replayed refusal (code only: no cells, no message) still reads in plain words and re-reads the matrix', async () => {
      moveAnswer = () => throwError(() => new ApiError({ status: 409, code: 'EARLY_CELLS_NOT_READY' } as never));
      await stepTwo.move(SP03);
      expect(stepTwo.error()).toMatch(/no longer ready/i);
      expect(api.readiness).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['a 5xx', () => apiError(500, 'INTERNAL_ERROR')],
      ['a network failure', () => new ApiError({ status: 0, code: CLIENT_ERROR.NETWORK, message: 'offline' })],
      ['IDEMPOTENCY_IN_PROGRESS', () => apiError(409, 'IDEMPOTENCY_IN_PROGRESS')],
    ])('after %s, the retry of the same cells keeps the same key', async (_label, error) => {
      moveAnswer = () => throwError(error);
      expect(await stepTwo.move(SP03)).toBe(false);
      expect(stepTwo.error()).toBeTruthy();
      moveAnswer = () => of(DONE);
      expect(await stepTwo.move(SP03)).toBe(true);
      expect(keys()).toHaveLength(2);
      expect(keys()[1]).toBe(keys()[0]);
    });

    // The server may take longer than the front waits, and a lost answer says nothing: the matrix is the truth.
    it.each([
      ['a 5xx', () => apiError(500, 'INTERNAL_ERROR')],
      ['a network failure or a timeout (status 0)', () => new ApiError({ status: 0, code: CLIENT_ERROR.NETWORK, message: 'offline' })],
    ])('after %s the matrix is read again (the move may have gone through), and the key stays for the retry', async (_label, error) => {
      moveAnswer = () => throwError(error);
      expect(await stepTwo.move(SP03)).toBe(false);
      expect(api.readiness).toHaveBeenCalledTimes(1);
      expect(api.readiness).toHaveBeenCalledWith(58);
      expect(stepTwo.open()).toBe(true);
      await flush();
      moveAnswer = () => of(DONE);
      expect(await stepTwo.move(SP03)).toBe(true);
      expect(keys()[1]).toBe(keys()[0]);
    });

    it.each([
      ['offline', () => new ApiError({ status: 0, code: CLIENT_ERROR.NETWORK, message: 'offline' }), /could not reach/i],
      ['the server is down (503)', () => apiError(503, 'INTERNAL_ERROR'), /./],
    ])('%s: the re-read after a lost answer is lost too, and the matrix stays on screen (never swapped for a read error)', async (_label, lost, words) => {
      moveAnswer = () => throwError(lost);
      readAnswer = () => throwError(lost);
      expect(await stepTwo.move(SP03)).toBe(false);
      await flush();
      expect(api.readiness).toHaveBeenCalledTimes(1);
      const state = stepTwo.stateOf(58);
      expect(state?.status === 'ready' && state.readiness.cells.length).toBe(2);
      expect(stepTwo.error()).toMatch(words);
      // A read the admin asks for still tells its failure.
      await stepTwo.read(58);
      expect(stepTwo.stateOf(58)?.status).toBe('error');
    });

    it('the re-read after a lost answer gets a real answer from the server (the timeline is gone): that answer shows, it is not kept quiet', async () => {
      moveAnswer = () => throwError(() => apiError(503, 'INTERNAL_ERROR'));
      readAnswer = () => throwError(() => apiError(404, 'TIMELINES_NOT_FOUND'));
      expect(await stepTwo.move(SP03)).toBe(false);
      await flush();
      const state = stepTwo.stateOf(58);
      expect(state?.status === 'error' && state.message).toMatch(/no longer exists/i);
      expect(store.load).toHaveBeenCalledWith(true);
    });

    it.each([
      ['422 IDEMPOTENCY_KEY_REUSED', () => apiError(422, 'IDEMPOTENCY_KEY_REUSED')],
      ['409 EARLY_STEP_NOT_ASSESSORS', () => apiError(409, 'EARLY_STEP_NOT_ASSESSORS')],
      ['400 VALIDATION_FAILED', () => apiError(400, 'VALIDATION_FAILED')],
    ])('after a 4xx (%s), the next try has a new key', async (_label, error) => {
      moveAnswer = () => throwError(error);
      await stepTwo.move(SP03);
      moveAnswer = () => of(DONE);
      await stepTwo.move(SP03);
      expect(keys()[1]).not.toBe(keys()[0]);
    });

    it('after a 5xx, other cells (or the same in another order) are another body: new key', async () => {
      moveAnswer = () => throwError(() => apiError(500, 'INTERNAL_ERROR'));
      await stepTwo.move(SP03_SP09);
      await stepTwo.move([...SP03_SP09].reverse());
      await stepTwo.move(SP03);
      expect(new Set(keys()).size).toBe(3);
    });

    it.each([
      ['EARLY_STEP_NOT_ASSESSORS', /step 1 is in progress/i],
      ['EARLY_NO_PROGRAMS_STEP', /no programs step/i],
      ['LOADS_WINDOW_CLOSED', /last step of this timeline has closed/i],
      ['CYCLES_CLOSED', /cycle is closed/i],
    ])('409 %s: its own words, and the matrix is read again (it then hides the move)', async (code, words) => {
      moveAnswer = () => throwError(() => apiError(409, code));
      await stepTwo.move(SP03);
      expect(stepTwo.error()).toMatch(words);
      expect(api.readiness).toHaveBeenCalledWith(58);
    });

    it('404: the timeline list reloads', async () => {
      moveAnswer = () => throwError(() => apiError(404, 'TIMELINES_NOT_FOUND'));
      await stepTwo.move(SP03);
      expect(store.load).toHaveBeenCalledWith(true);
    });

    it('a refusal shown in the open drawer is not also a toast', async () => {
      moveAnswer = () => throwError(() => apiError(409, 'EARLY_CELLS_NOT_READY'));
      await stepTwo.move(SP03);
      expect(toasts.error).not.toHaveBeenCalled();
    });

    it('a refusal that lands after the drawer closed is told as a toast, never lost', async () => {
      const answer = new Subject<StepTwoMoveResult>();
      moveAnswer = () => answer;
      const done = stepTwo.move(SP03);
      stepTwo.open.set(false);
      answer.error(apiError(409, 'EARLY_CELLS_NOT_READY'));
      expect(await done).toBe(false);
      expect(toasts.error).toHaveBeenCalledWith(expect.stringMatching(/no longer ready/i));
    });

    it("the answer of one timeline never lands in another timeline's open drawer", async () => {
      store.timelines.set([T58, T59]);
      const answer = new Subject<StepTwoMoveResult>();
      moveAnswer = () => answer;
      const done = stepTwo.move(SP03);
      stepTwo.open.set(false);
      stepTwo.openDrawer(T59);
      answer.next(DONE);
      answer.complete();
      expect(await done).toBe(true);
      expect(stepTwo.open()).toBe(true);
      expect(stepTwo.timeline()).toBe(T59);
      expect(toasts.success).toHaveBeenCalledTimes(1);
    });

    it('the error clears when the drawer opens again', async () => {
      moveAnswer = () => throwError(() => apiError(500, 'INTERNAL_ERROR'));
      await stepTwo.move(SP03);
      expect(stepTwo.error()).toBeTruthy();
      stepTwo.openDrawer(T58);
      expect(stepTwo.error()).toBeNull();
    });

    // Front contract § 2, "Same key after a crash": a retry with the SAME key that answers 409 EARLY_CELLS_NOT_READY may
    // mean the first try went through. The history is asked first; a move listing the chosen cells is shown as done.
    describe('same key after a crash', () => {
      beforeEach(() => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(NOW);
      });
      afterEach(() => vi.useRealTimers());

      const lostThenRefused = async () => {
        moveAnswer = () => throwError(() => apiError(500, 'INTERNAL_ERROR'));
        await stepTwo.move(SP03);
        // The quiet check after the lost answer (empty history here) is over before the retry.
        await flush();
        api.history.mockClear();
        calls = [];
        api.readiness.mockClear();
        moveAnswer = () => throwError(() => apiError(409, 'EARLY_CELLS_NOT_READY'));
      };

      it('reads the history before anything else, and a move that lists the chosen cells is shown as done', async () => {
        await lostThenRefused();
        historyAnswer = () => of([moveItem()]);
        expect(await stepTwo.move(SP03)).toBe(true);
        expect(keys()[1]).toBe(keys()[0]);
        expect(api.history).toHaveBeenCalledWith(58);
        expect(calls.slice(0, 2)).toEqual(['move', 'history']);
        expect(stepTwo.error()).toBeNull();
        expect(stepTwo.open()).toBe(false);
        expect(toasts.success).toHaveBeenCalledWith(expect.stringMatching(/^2 results moved to step 2/));
        expect(toasts.error).not.toHaveBeenCalled();
        await flush();
        expect(api.readiness).toHaveBeenCalledWith(58);
      });

      it('a done move is over: the next move of those cells is a new request with a new key', async () => {
        await lostThenRefused();
        historyAnswer = () => of([moveItem()]);
        await stepTwo.move(SP03);
        stepTwo.openDrawer(T58);
        await stepTwo.move(SP03);
        expect(keys()[2]).not.toBe(keys()[0]);
      });

      it('no move in the history lists the chosen cells: it is a real refusal (message, matrix re-read, new key next)', async () => {
        await lostThenRefused();
        historyAnswer = () => of([moveItem({ cells: [{ programId: 9, resultTypeKey: 'policy_change' }] })]);
        expect(await stepTwo.move(SP03)).toBe(false);
        expect(stepTwo.error()).toMatch(/no longer ready/i);
        expect(toasts.success).not.toHaveBeenCalled();
        expect(api.readiness).toHaveBeenCalledWith(58);
        moveAnswer = () => of(DONE);
        await stepTwo.move(SP03);
        expect(keys()[2]).not.toBe(keys()[0]);
      });

      it('a move of the same cells from before this try is not ours: still a refusal', async () => {
        await lostThenRefused();
        historyAnswer = () => of([moveItem({ movedAt: '2026-11-04T09:00:00.000Z' })]);
        expect(await stepTwo.move(SP03)).toBe(false);
        expect(stepTwo.error()).toMatch(/no longer ready/i);
        expect(toasts.success).not.toHaveBeenCalled();
      });

      it('a move of the same cells by another admin is not ours: a real refusal, never "done" in our name', async () => {
        await lostThenRefused();
        historyAnswer = () => of([moveItem({ id: 8, movedBy: { id: 2, nickname: 'Bo' } })]);
        expect(await stepTwo.move(SP03)).toBe(false);
        expect(stepTwo.error()).toMatch(/no longer ready/i);
        expect(stepTwo.open()).toBe(true);
        expect(toasts.success).not.toHaveBeenCalled();
      });

      // The answer is lost but the move went through: the re-read shows the cells moved, so they can no longer be chosen
      // and there is no retry left to ask. The history tells it was ours, with no tap from the admin.
      it.each([
        ['a 5xx', () => apiError(500, 'INTERNAL_ERROR')],
        ['a network failure or a timeout (status 0)', () => new ApiError({ status: 0, code: CLIENT_ERROR.NETWORK, message: 'offline' })],
      ])('after %s, a move of ours in the history is shown as done without a retry', async (_label, error) => {
        moveAnswer = () => throwError(error);
        historyAnswer = () => of([moveItem()]);
        expect(await stepTwo.move(SP03)).toBe(false);
        await flush();
        expect(api.history).toHaveBeenCalledWith(58);
        expect(toasts.success).toHaveBeenCalledWith(expect.stringMatching(/^2 results moved to step 2/));
        expect(stepTwo.error()).toBeNull();
        expect(stepTwo.open()).toBe(false);
        // Done: the next move of those cells is a new request.
        moveAnswer = () => of(DONE);
        stepTwo.openDrawer(T58);
        await stepTwo.move(SP03);
        expect(keys()[1]).not.toBe(keys()[0]);
      });

      it('after a lost answer, no move of ours in the history: the error stays and the key is kept for the retry', async () => {
        moveAnswer = () => throwError(() => apiError(500, 'INTERNAL_ERROR'));
        historyAnswer = () => of([moveItem({ movedBy: { id: 2, nickname: 'Bo' } })]);
        await stepTwo.move(SP03);
        await flush();
        expect(toasts.success).not.toHaveBeenCalled();
        expect(stepTwo.error()).toMatch(/./);
        expect(stepTwo.open()).toBe(true);
        moveAnswer = () => of(DONE);
        await stepTwo.move(SP03);
        expect(keys()[1]).toBe(keys()[0]);
      });

      it('ours is found behind a newer move of another admin', async () => {
        await lostThenRefused();
        historyAnswer = () => of([moveItem({ id: 8, movedBy: { id: 2, nickname: 'Bo' }, counts: { returned: 9, qualityAssessed: 0 } }), moveItem()]);
        expect(await stepTwo.move(SP03)).toBe(true);
        expect(toasts.success).toHaveBeenCalledWith(expect.stringMatching(/^2 results moved to step 2/));
      });

      it('who is signed in is not known: never claims done nor refused', async () => {
        await lostThenRefused();
        session.user.set(null);
        historyAnswer = () => of([moveItem()]);
        expect(await stepTwo.move(SP03)).toBe(false);
        expect(stepTwo.error()).toMatch(/could not confirm/i);
        expect(toasts.success).not.toHaveBeenCalled();
      });

      it('the history cannot be read: never claims done nor refused, and reads the matrix again', async () => {
        await lostThenRefused();
        historyAnswer = () => throwError(() => apiError(500, 'INTERNAL_ERROR'));
        expect(await stepTwo.move(SP03)).toBe(false);
        expect(stepTwo.error()).toMatch(/could not confirm/i);
        expect(toasts.success).not.toHaveBeenCalled();
        expect(api.readiness).toHaveBeenCalledWith(58);
      });

      it('a history in a shape the front does not know is not a crash: it reads as "could not confirm"', async () => {
        await lostThenRefused();
        historyAnswer = () => of([{ id: 7 } as never]);
        expect(await stepTwo.move(SP03)).toBe(false);
        expect(stepTwo.error()).toMatch(/could not confirm/i);
        expect(stepTwo.moving()).toBe(false);
        expect(toasts.success).not.toHaveBeenCalled();
      });

      it('a retry that goes through (200, or the replayed first answer) is simply done: no history read', async () => {
        moveAnswer = () => throwError(() => new ApiError({ status: 0, code: CLIENT_ERROR.NETWORK, message: 'offline' }));
        await stepTwo.move(SP03);
        // The lost answer has its own quiet check (empty history: not done); the retry below reads no history.
        await flush();
        api.history.mockClear();
        moveAnswer = () => of(DONE);
        expect(await stepTwo.move(SP03)).toBe(true);
        expect(api.history).not.toHaveBeenCalled();
      });
    });
  });

  describe('words', () => {
    it.each([
      ['STEP_NOT_ASSESSORS', /only while step 1 is in progress/i],
      ['NO_PROGRAMS_STEP', /no programs step/i],
      ['WINDOW_CLOSED', /last step of this timeline has closed/i],
      ['CYCLE_CLOSED', /cycle is closed/i],
      ['A_REASON_ADDED_LATER', /cannot move early right now/i],
      [undefined, /cannot move early right now/i],
    ])('reason %s reads as text', (reason, words) => {
      expect(stepTwoReasonText(reason)).toMatch(words);
      expect(stepTwoReasonText(reason)).not.toMatch(/[A-Z]{3,}_[A-Z]/);
    });

    it('a 5xx never shows the raw server text', () => {
      expect(stepTwoMoveErrorMessage(apiError(500, 'INTERNAL_ERROR', 'ER_LOCK_DEADLOCK at ...'))).not.toMatch(/DEADLOCK/);
    });

    it('says what a move did with the real counts', () => {
      expect(stepTwoMovedMessage({ returned: 5, qualityAssessed: 2 })).toBe('7 results moved to step 2: 5 returned to the program, 2 quality assessed.');
      expect(stepTwoMovedMessage({ returned: 1, qualityAssessed: 0 })).toBe('1 result moved to step 2: 1 returned to the program.');
    });
  });
});
