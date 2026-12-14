import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { APP_CONFIG } from '../config/app-config';
import { ApiError } from '../http/api-envelope';
import { NO_QUEUE, SILENT_ERRORS } from '../http/request-context';
import { LoadsApi } from './loads-api';
import { isEarlyLoad } from './loads.models';

const API = 'https://api.test/api/v1';
const meta = { requestId: 'r', timestamp: 't' };

describe('LoadsApi', () => {
  let http: HttpTestingController;
  let api: LoadsApi;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: APP_CONFIG, useValue: { name: 'test', apiBaseUrl: API, ssoCallbackPath: '/auth/callback' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    api = TestBed.inject(LoadsApi);
  });
  afterEach(() => http.verify());

  it('reads the preview of a timeline', async () => {
    const answer = firstValueFrom(api.preview(27));
    const req = http.expectOne(`${API}/timelines/27/loads/preview`);
    expect(req.request.method).toBe('GET');
    const preview = { phaseYear: 2026, window: 'open', toLoad: { total: 33, byProgram: [], byResultType: [] }, kpGroups: { notInQa: 0, autoChecked: 1, review: 2 }, skipped: [] };
    req.flush({ success: true, data: preview, meta });
    expect((await answer).toLoad.total).toBe(33);
  });

  it('starts a load with an empty body, outside the Unsent list', async () => {
    const answer = firstValueFrom(api.start(27, 'July'));
    const req = http.expectOne(`${API}/timelines/27/loads`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({});
    expect(req.request.context.get(NO_QUEUE)).toBe(true);
    req.flush({ success: true, data: { id: 9, status: 'running' }, meta }, { status: 202, statusText: 'Accepted' });
    expect(await answer).toEqual({ id: 9, status: 'running' });
  });

  it('lists the loads and reads one with its summary', async () => {
    const list = firstValueFrom(api.list(27));
    http.expectOne(`${API}/timelines/27/loads`).flush({ success: true, data: [{ id: 9, status: 'running', total: null, processed: 0 }], meta });
    expect((await list)[0].total).toBeNull();
    const one = firstValueFrom(api.get(27, 9));
    http.expectOne(`${API}/timelines/27/loads/9`).flush({ success: true, data: { id: 9, status: 'completed', summary: { loaded: 33 } }, meta });
    expect((await one).summary.loaded).toBe(33);
  });

  // @akili-spec changes/move-ahead-early (front contract § 1-3)
  describe('early move', () => {
    const readiness = {
      available: true,
      target: { round: 2, stepPosition: 3, stepName: 'Step 3' },
      cells: [
        { programId: 2, programCode: 'SP02', resultTypeKey: 'policy_change', resubmitted: 1, carried: 0, waiting: 1, moved: 0, ready: false },
        { programId: 3, programCode: 'SP03', resultTypeKey: 'policy_change', resubmitted: 2, carried: 0, waiting: 0, moved: 0, ready: true },
      ],
      totals: { resubmitted: 3, carried: 0, waiting: 1, moved: 0 },
    };

    it('reads the readiness matrix silently (the drawer shows its own error)', async () => {
      const answer = firstValueFrom(api.earlyReadiness(58));
      const req = http.expectOne(`${API}/timelines/58/loads/early-readiness`);
      expect(req.request.method).toBe('GET');
      expect(req.request.context.get(SILENT_ERRORS)).toBe(true);
      req.flush({ success: true, data: readiness, meta });
      const r = await answer;
      expect(r.available).toBe(true);
      expect(r.target).toEqual({ round: 2, stepPosition: 3, stepName: 'Step 3' });
      expect(r.cells.map((c) => [c.programId, c.ready])).toEqual([[2, false], [3, true]]);
    });

    it('keeps an unavailable answer as data, with its reason and no target', async () => {
      const answer = firstValueFrom(api.earlyReadiness(58));
      http
        .expectOne(`${API}/timelines/58/loads/early-readiness`)
        .flush({ success: true, data: { available: false, reason: 'NO_LEAD_STEP', target: null, cells: [], totals: { resubmitted: 0, carried: 0, waiting: 0, moved: 0 } }, meta });
      const r = await answer;
      expect(r.available).toBe(false);
      expect(r.reason).toBe('NO_LEAD_STEP');
      expect(r.target).toBeNull();
    });

    it('starts an early move with the chosen cells and the key it is given, outside the Unsent list', async () => {
      const answer = firstValueFrom(api.startEarly(58, 'December batch', [{ programId: 3, resultTypeKey: 'policy_change' }], 'key-1'));
      const req = http.expectOne(`${API}/timelines/58/loads`);
      expect(req.request.method).toBe('POST');
      expect(req.request.body).toEqual({ earlyCells: [{ programId: 3, resultTypeKey: 'policy_change' }] });
      expect(req.request.headers.get('Idempotency-Key')).toBe('key-1');
      expect(req.request.context.get(NO_QUEUE)).toBe(true);
      expect(req.request.context.get(SILENT_ERRORS)).toBe(true);
      req.flush({ success: true, data: { id: 50, status: 'running' }, meta }, { status: 202, statusText: 'Accepted' });
      expect(await answer).toEqual({ id: 50, status: 'running' });
    });

    it('sends only programId and resultTypeKey of each cell', async () => {
      const cell = readiness.cells[1];
      const answer = firstValueFrom(api.startEarly(58, 'December batch', [cell], 'key-2'));
      const req = http.expectOne(`${API}/timelines/58/loads`);
      expect(req.request.body).toEqual({ earlyCells: [{ programId: 3, resultTypeKey: 'policy_change' }] });
      req.flush({ success: true, data: { id: 51, status: 'running' }, meta }, { status: 202, statusText: 'Accepted' });
      await answer;
    });

    it('surfaces a thin replayed EARLY_CELLS_NOT_READY (no cells, no message) as an ApiError with its code', async () => {
      const answer = firstValueFrom(api.startEarly(58, 'December batch', [{ programId: 2, resultTypeKey: 'policy_change' }], 'key-3'));
      http
        .expectOne(`${API}/timelines/58/loads`)
        .flush({ success: false, error: { status: 409, code: 'EARLY_CELLS_NOT_READY' }, meta }, { status: 409, statusText: 'Conflict', headers: { 'Idempotency-Replayed': 'true' } });
      const error = (await answer.catch((e: unknown) => e)) as ApiError;
      expect(error).toBeInstanceOf(ApiError);
      expect(error.code).toBe('EARLY_CELLS_NOT_READY');
    });

    it('tells an early load from a normal one in the history', () => {
      expect(isEarlyLoad({ early: { cells: [{ programId: 3, resultTypeKey: 'policy_change' }] } })).toBe(true);
      expect(isEarlyLoad({})).toBe(false);
      expect(isEarlyLoad({ early: { cells: [] } })).toBe(false);
    });
  });

  it.each([
    [409, 'LOADS_ALREADY_RUNNING'],
    [409, 'LOADS_WINDOW_CLOSED'],
    [409, 'CYCLES_CLOSED'],
    [503, 'SERVICE_UNAVAILABLE'],
  ])('surfaces %i %s as an ApiError with its code', async (status, code) => {
    const answer = firstValueFrom(api.start(27, 'July'));
    http
      .expectOne(`${API}/timelines/27/loads`)
      .flush({ success: false, error: { status, code, message: 'server text' }, meta }, { status, statusText: 'x' });
    const error = await answer.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).code).toBe(code);
  });
});
