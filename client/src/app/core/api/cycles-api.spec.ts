import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { APP_CONFIG } from '../config/app-config';
import { NO_QUEUE, SILENT_ERRORS, UNSENT_LABEL } from '../http/request-context';
import { CyclesApi } from './cycles-api';

const API = 'https://api.test/api/v1';
const meta = { requestId: 'r', timestamp: 't' };

describe('CyclesApi', () => {
  let http: HttpTestingController;
  let api: CyclesApi;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: APP_CONFIG, useValue: { name: 'test', apiBaseUrl: API, ssoCallbackPath: '/auth/callback' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    api = TestBed.inject(CyclesApi);
  });
  afterEach(() => http.verify());

  it('reads cycles, defaults, timelines and one timeline from the contract routes', async () => {
    const cycles = firstValueFrom(api.list());
    http.expectOne(`${API}/cycles`).flush({ success: true, data: [{ id: 3 }], meta });
    expect((await cycles).map((c) => c.id)).toEqual([3]);
    void firstValueFrom(api.defaults());
    void firstValueFrom(api.timelines(3));
    void firstValueFrom(api.timeline(9));
    for (const url of ['timeline-defaults', 'cycles/3/timelines', 'timelines/9']) {
      http.expectOne(`${API}/${url}`).flush({ success: true, data: [], meta });
    }
  });

  it('creates are silent, labelled and replayable (the server honors Idempotency-Key)', () => {
    void firstValueFrom(api.create(2027));
    void firstValueFrom(api.createTimeline(3, { name: 'July', allPrograms: true, allResultTypes: true, steps: [] }));
    const [cycle, timeline] = [http.expectOne(`${API}/cycles`), http.expectOne(`${API}/cycles/3/timelines`)];
    expect(cycle.request.body).toEqual({ year: 2027 });
    expect(cycle.request.context.get(UNSENT_LABEL)).toBe('Create the 2027 cycle');
    for (const req of [cycle, timeline]) {
      expect(req.request.context.get(SILENT_ERRORS)).toBe(true);
      expect(req.request.context.get(NO_QUEUE)).toBe(false);
      req.flush({ success: true, data: { id: 1 }, meta });
    }
  });

  it('activate is never queued: it closes the active cycle', () => {
    void firstValueFrom(api.activate({ id: 3, name: '2027 cycle' }));
    const req = http.expectOne(`${API}/cycles/3/activate`);
    expect(req.request.method).toBe('POST');
    expect(req.request.context.get(NO_QUEUE)).toBe(true);
    req.flush({ success: true, data: { id: 3, status: 'active' }, meta });
  });

  it('sets and clears the PRMS phase with a PUT, never queued', async () => {
    for (const value of [36, null]) {
      const saved = firstValueFrom(api.setReportingPhase({ id: 3 }, value));
      const req = http.expectOne(`${API}/cycles/3/reporting-phase`);
      expect(req.request.method).toBe('PUT');
      expect(req.request.body).toEqual({ reportingPhaseId: value });
      expect(req.request.context.get(NO_QUEUE)).toBe(true);
      req.flush({ success: true, data: { id: 3, reportingPhaseId: value }, meta });
      expect((await saved).reportingPhaseId).toBe(value);
    }
  });

  it('sets and clears the PRMS IPSR phase with a PUT on its own path, never queued', async () => {
    for (const value of [9, null]) {
      const saved = firstValueFrom(api.setReportingIpsrPhase({ id: 3 }, value));
      const req = http.expectOne(`${API}/cycles/3/reporting-ipsr-phase`);
      expect(req.request.method).toBe('PUT');
      expect(req.request.body).toEqual({ reportingIpsrPhaseId: value });
      expect(req.request.context.get(NO_QUEUE)).toBe(true);
      req.flush({ success: true, data: { id: 3, reportingIpsrPhaseId: value }, meta });
      expect((await saved).reportingIpsrPhaseId).toBe(value);
    }
  });

  it('assigns with userId + role and removes with a 204', async () => {
    void firstValueFrom(api.assign(9, 7, 'ASSESSOR', 'Ada'));
    const assign = http.expectOne(`${API}/timelines/9/users`);
    expect(assign.request.body).toEqual({ userId: 7, role: 'ASSESSOR' });
    assign.flush({ success: true, data: { assignmentId: 1 }, meta }, { status: 200, statusText: 'OK' });
    const removed = firstValueFrom(api.unassign(9, 1, 'Ada'));
    const del = http.expectOne(`${API}/timelines/9/users/1`);
    expect(del.request.method).toBe('DELETE');
    del.flush(null, { status: 204, statusText: 'No Content' });
    expect(await removed).toBeUndefined();
  });

  it('edits with a PATCH of version + only what changed, silent and labelled', async () => {
    const body = { version: 2, steps: [{ position: 3, closesAt: '2027-03-10T17:30' }] };
    const edited = firstValueFrom(api.updateTimeline(9, 'July', body));
    const req = http.expectOne(`${API}/timelines/9`);
    expect(req.request.method).toBe('PATCH');
    expect(req.request.body).toEqual(body);
    expect(req.request.context.get(SILENT_ERRORS)).toBe(true);
    expect(req.request.context.get(UNSENT_LABEL)).toBe('Edit the timeline July');
    req.flush({ success: true, data: { id: 9, version: 3 }, meta });
    expect((await edited).version).toBe(3);
  });

  // @akili-spec changes/reopen-step-one (design § 6, T-9)
  describe('reopen step 1', () => {
    const counts = { back: 120, notFinished: 10, cancelled: 30, relockQueued: 80, keptQaed: 0, activeElsewhere: 0 };

    it('reads the preview silently (the step editor shows its own state)', async () => {
      const answer = firstValueFrom(api.reopenPreview(9));
      const req = http.expectOne(`${API}/timelines/9/steps/1/reopen-preview`);
      expect(req.request.method).toBe('GET');
      expect(req.request.context.get(SILENT_ERRORS)).toBe(true);
      req.flush({ success: true, data: { eligible: false, reason: 'REOPEN_STEP_TWO_STARTED', counts, timelineVersion: 4 }, meta });
      expect(await answer).toEqual({ eligible: false, reason: 'REOPEN_STEP_TWO_STARTED', counts, timelineVersion: 4 });
    });

    it('reopens with version + Rome minutes and the key it is given, outside the Unsent list', async () => {
      const body = { version: 4, closesAt: '2026-12-18T23:59', step2OpensAt: '2026-12-19T00:00' };
      const answer = firstValueFrom(api.reopenStepOne(9, 'July', body, 'key-1'));
      const req = http.expectOne(`${API}/timelines/9/steps/1/reopen`);
      expect(req.request.method).toBe('POST');
      expect(req.request.body).toEqual(body);
      expect(req.request.headers.get('Idempotency-Key')).toBe('key-1');
      expect(req.request.context.get(NO_QUEUE)).toBe(true);
      expect(req.request.context.get(SILENT_ERRORS)).toBe(true);
      expect(req.request.context.get(UNSENT_LABEL)).toBe('Reopen step 1 of July');
      req.flush({ success: true, data: { reopenId: 7, counts, timeline: { id: 9, version: 5 } }, meta });
      const r = await answer;
      expect(r.reopenId).toBe(7);
      expect(r.timeline.version).toBe(5);
    });

    it('leaves step2OpensAt out when step 2 keeps its opening', () => {
      void firstValueFrom(api.reopenStepOne(9, 'July', { version: 4, closesAt: '2026-12-18T23:59' }, 'key-2'));
      const req = http.expectOne(`${API}/timelines/9/steps/1/reopen`);
      expect(Object.keys(req.request.body as object)).toEqual(['version', 'closesAt']);
      req.flush({ success: true, data: { reopenId: 8, counts, timeline: { id: 9 } }, meta });
    });

    it('reads the latest reopen silently, and null when there is none', async () => {
      const latest = { reopenId: 7, createdAt: '2026-12-14T13:41:00.000Z', counts, settledCounts: null, pendingRelocks: 80, notRelocked: [] };
      const one = firstValueFrom(api.latestReopen(9));
      const req = http.expectOne(`${API}/timelines/9/reopens/latest`);
      expect(req.request.context.get(SILENT_ERRORS)).toBe(true);
      req.flush({ success: true, data: latest, meta });
      expect(await one).toEqual(latest);

      const none = firstValueFrom(api.latestReopen(9));
      http.expectOne(`${API}/timelines/9/reopens/latest`).flush({ success: true, data: null, meta });
      expect(await none).toBeNull();
    });
  });
});
