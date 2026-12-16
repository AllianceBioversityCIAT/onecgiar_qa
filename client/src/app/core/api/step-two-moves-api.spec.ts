import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { APP_CONFIG } from '../config/app-config';
import { ApiError } from '../http/api-envelope';
import { NO_QUEUE, SILENT_ERRORS, TIMEOUT_MS } from '../http/request-context';
import { EarlyReadinessCell } from './loads.models';
import { StepTwoMovesApi } from './step-two-moves-api';

// @akili-spec changes/move-ahead-early-step-two (front contract § 1-3, § 5)
const API = 'https://api.test/api/v1';
const meta = { requestId: 'r', timestamp: 't' };

describe('StepTwoMovesApi', () => {
  let http: HttpTestingController;
  let api: StepTwoMovesApi;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: APP_CONFIG, useValue: { name: 'test', apiBaseUrl: API, ssoCallbackPath: '/auth/callback' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    api = TestBed.inject(StepTwoMovesApi);
  });
  afterEach(() => http.verify());

  it('reads the step-1 readiness matrix silently (the strip and the drawer show their own error)', async () => {
    const answer = firstValueFrom(api.readiness(58));
    const req = http.expectOne(`${API}/timelines/58/step-two-moves/readiness`);
    expect(req.request.method).toBe('GET');
    expect(req.request.context.get(SILENT_ERRORS)).toBe(true);
    // The contract's example (§ 1).
    req.flush({
      success: true,
      data: {
        available: true,
        target: { round: 1, stepPosition: 2, stepName: 'Programs' },
        cells: [{ programId: 3, programCode: 'SP03', resultTypeKey: 'knowledge_product', assessed: 1, notAssessed: 1, wouldNotFinish: 0, moved: 0, ready: false }],
        totals: { assessed: 1, notAssessed: 1, wouldNotFinish: 0, moved: 0 },
      },
      meta,
    });
    const r = await answer;
    expect(r.available).toBe(true);
    expect(r.target).toEqual({ round: 1, stepPosition: 2, stepName: 'Programs' });
    expect(r.cells[0]).toMatchObject({ programId: 3, assessed: 1, notAssessed: 1, wouldNotFinish: 0, moved: 0, ready: false });
    expect(r.totals).toEqual({ assessed: 1, notAssessed: 1, wouldNotFinish: 0, moved: 0 });
  });

  it('keeps an unavailable answer as data, with its reason (never a time error)', async () => {
    const answer = firstValueFrom(api.readiness(58));
    http
      .expectOne(`${API}/timelines/58/step-two-moves/readiness`)
      .flush({ success: true, data: { available: false, reason: 'STEP_NOT_ASSESSORS', target: null, cells: [], totals: { assessed: 0, notAssessed: 0, wouldNotFinish: 0, moved: 0 } }, meta });
    const r = await answer;
    expect(r.available).toBe(false);
    expect(r.reason).toBe('STEP_NOT_ASSESSORS');
  });

  it('moves the chosen cells with the key it is given, outside the Unsent list; the answer is the finished move (200)', async () => {
    const answer = firstValueFrom(api.move(58, 'December batch', [{ programId: 1, resultTypeKey: 'policy_change' }], 'key-1'));
    const req = http.expectOne(`${API}/timelines/58/step-two-moves`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ earlyCells: [{ programId: 1, resultTypeKey: 'policy_change' }] });
    expect(req.request.headers.get('Idempotency-Key')).toBe('key-1');
    expect(req.request.context.get(NO_QUEUE)).toBe(true);
    expect(req.request.context.get(SILENT_ERRORS)).toBe(true);
    req.flush({ success: true, data: { id: 1, counts: { returned: 1, qualityAssessed: 1 }, cells: [{ programId: 1, resultTypeKey: 'policy_change' }] }, meta });
    expect(await answer).toEqual({ id: 1, counts: { returned: 1, qualityAssessed: 1 }, cells: [{ programId: 1, resultTypeKey: 'policy_change' }] });
  });

  it('waits for the move longer than the server keeps its key (120 s lease), not the 20 s of every other call', async () => {
    const answer = firstValueFrom(api.move(58, 'December batch', [{ programId: 1, resultTypeKey: 'policy_change' }], 'key-9'));
    const req = http.expectOne(`${API}/timelines/58/step-two-moves`);
    // A front that gives up at 20 s tells "could not reach the service" while the move is still running.
    expect(req.request.context.get(TIMEOUT_MS)).toBe(130_000);
    req.flush({ success: true, data: { id: 1, counts: { returned: 1, qualityAssessed: 0 }, cells: [] }, meta });
    await answer;
    // The reads keep the default.
    const read = firstValueFrom(api.history(58));
    const get = http.expectOne(`${API}/timelines/58/step-two-moves`);
    expect(get.request.context.get(TIMEOUT_MS)).toBe(20_000);
    get.flush({ success: true, data: [], meta });
    await read;
  });

  it('sends only programId and resultTypeKey of each cell (unknown keys are refused by the server)', async () => {
    const cell = { programId: 3, programCode: 'SP03', resultTypeKey: 'policy_change', assessed: 2, notAssessed: 0, wouldNotFinish: 0, moved: 0, ready: true };
    const answer = firstValueFrom(api.move(58, 'December batch', [cell], 'key-2'));
    const req = http.expectOne(`${API}/timelines/58/step-two-moves`);
    expect(req.request.body).toEqual({ earlyCells: [{ programId: 3, resultTypeKey: 'policy_change' }] });
    req.flush({ success: true, data: { id: 2, counts: { returned: 2, qualityAssessed: 0 }, cells: [] }, meta });
    await answer;
  });

  it('surfaces a thin replayed EARLY_CELLS_NOT_READY (no cells, no message) as an ApiError with its code', async () => {
    const answer = firstValueFrom(api.move(58, 'December batch', [{ programId: 2, resultTypeKey: 'policy_change' }], 'key-3'));
    http
      .expectOne(`${API}/timelines/58/step-two-moves`)
      .flush({ success: false, error: { status: 409, code: 'EARLY_CELLS_NOT_READY' }, meta }, { status: 409, statusText: 'Conflict', headers: { 'Idempotency-Replayed': 'true' } });
    const error = (await answer.catch((e: unknown) => e)) as ApiError;
    expect(error).toBeInstanceOf(ApiError);
    expect(error.code).toBe('EARLY_CELLS_NOT_READY');
  });

  it('reads the history of moves, newest first, silently', async () => {
    const answer = firstValueFrom(api.history(58));
    const req = http.expectOne(`${API}/timelines/58/step-two-moves`);
    expect(req.request.method).toBe('GET');
    expect(req.request.context.get(SILENT_ERRORS)).toBe(true);
    // The contract's example (§ 3).
    req.flush({ success: true, data: [{ id: 1, movedAt: '2026-11-05T10:00:00.000Z', movedBy: { id: 1, nickname: 'Ada' }, cells: [{ programId: 1, resultTypeKey: 'policy_change' }], counts: { returned: 1, qualityAssessed: 1 } }], meta });
    const [move] = await answer;
    expect(move.movedBy.nickname).toBe('Ada');
    expect(move.counts).toEqual({ returned: 1, qualityAssessed: 1 });
  });

  it('§ 5: a step-3 readiness cell may carry inStepTwo, only ever true (the key is absent otherwise)', () => {
    const moved: EarlyReadinessCell = { programId: 3, programCode: 'SP03', resultTypeKey: 'policy_change', resubmitted: 2, carried: 0, waiting: 0, moved: 0, ready: true, inStepTwo: true };
    const other: EarlyReadinessCell = { programId: 2, programCode: 'SP02', resultTypeKey: 'policy_change', resubmitted: 1, carried: 0, waiting: 0, moved: 0, ready: true };
    expect(moved.inStepTwo).toBe(true);
    expect('inStepTwo' in other).toBe(false);
  });
});
