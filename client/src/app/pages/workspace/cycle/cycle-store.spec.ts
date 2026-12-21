import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { APP_CONFIG } from '../../../core/config/app-config';
import { WriteEvents } from '../../../core/http/write-events';
import { CycleStore } from './cycle-store';
import { stepRow } from './cycle.logic';

const API = 'https://api.test/api/v1';
const meta = { requestId: 'r', timestamp: 't' };
const ok = (data: unknown) => ({ success: true, data, meta });
const fail = (status: number, code: string, fields: unknown[] = []) => ({
  success: false,
  error: { status, code, message: `server says ${code}`, fields },
  meta,
});

const timeline = (over: Record<string, unknown> = {}) => ({
  id: 7,
  cycleId: 2,
  name: 'July',
  kind: 'additional',
  allPrograms: true,
  programIds: [],
  allResultTypes: true,
  resultTypeKeys: [],
  steps: [
    { position: 1, name: 'Open', audience: 'assessors', opensAt: '2027-07-06T00:00', closesAt: '2027-07-07T23:59', round: 1, requiresLoad: true, state: 'in_progress' },
  ],
  status: 'live',
  currentStep: 1,
  nextStep: null,
  readiness: [],
  assignedCount: { ASSESSOR: 0, LEAD_ASSESSOR: 0, TPB: 0, PPU: 0 },
  version: 1,
  timeZone: 'Europe/Rome',
  createdAt: '2026-10-22T10:00:00Z',
  ...over,
});
const official = timeline({ id: 1, name: 'Annual', kind: 'official' });

describe('CycleStore', () => {
  let http: HttpTestingController;
  let store: CycleStore;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        CycleStore,
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: APP_CONFIG, useValue: { name: 'test', apiBaseUrl: API, ssoCallbackPath: '/auth/callback' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    store = TestBed.inject(CycleStore);
  });
  afterEach(() => http.verify());

  const settle = async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  };

  /** Answers the calls of one load (started by the test or by the store itself). */
  async function answerLoad(cycles: unknown[], timelines: unknown[] = [official, timeline()], programs: 'ok' | 'down' = 'ok'): Promise<void> {
    await settle();
    http.expectOne(`${API}/cycles`).flush(ok(cycles));
    const sp = http.expectOne(`${API}/catalogs/science-programs`);
    if (programs === 'ok') sp.flush(ok([{ id: 11, code: 'SP02', name: 'Climate' }]));
    else sp.flush(fail(503, 'SERVICE_UNAVAILABLE'), { status: 503, statusText: 'Unavailable' });
    http.expectOne(`${API}/catalogs/result-types`).flush(ok([{ key: 'kp', name: 'Knowledge product' }]));
    http.expectOne(`${API}/timeline-defaults`).flush(ok([]));
    await settle();
    const active = (cycles as { status: string; id: number }[]).find((c) => c.status === 'active');
    if (active) http.expectOne(`${API}/cycles/${active.id}/timelines`).flush(ok(timelines));
  }

  async function load(cycles: unknown[], timelines?: unknown[], programs: 'ok' | 'down' = 'ok'): Promise<void> {
    const done = store.load();
    await answerLoad(cycles, timelines, programs);
    await done;
  }

  it('shows the active cycle: official apart, sub-timelines in the list', async () => {
    await load([{ id: 1, status: 'closed' }, { id: 2, status: 'active', name: '2027 cycle' }]);
    expect(store.state()).toBe('ready');
    expect(store.official()?.apiId).toBe(1);
    expect(store.subTimelines().map((t) => t.apiId)).toEqual([7]);
  });

  it('no active cycle: says so, no timelines call', async () => {
    await load([{ id: 1, status: 'draft' }]);
    expect(store.state()).toBe('no-cycle');
  });

  it('start with no cycle at all: creates this year\'s cycle, activates it and reloads', async () => {
    await load([]);
    expect(store.draft()).toBeNull();
    const year = store.newCycleYear();
    const started = store.startCycle();
    const create = http.expectOne(`${API}/cycles`);
    expect(create.request.method).toBe('POST');
    expect(create.request.body).toEqual({ year });
    create.flush(ok({ id: 5, year, name: `${year} cycle`, status: 'draft' }), { status: 201, statusText: 'Created' });
    await settle();
    http.expectOne(`${API}/cycles/5/activate`).flush(ok({ id: 5, year, name: `${year} cycle`, status: 'active' }));
    await answerLoad([{ id: 5, status: 'active', name: `${year} cycle` }], []);
    expect(await started).toBe(true);
    expect(store.state()).toBe('ready');
    expect(store.official()).toBeNull();
  });

  it('start with a draft cycle: activates it without creating another', async () => {
    await load([{ id: 3, status: 'draft', name: '2026 cycle' }]);
    expect(store.draft()?.id).toBe(3);
    const started = store.startCycle();
    await settle();
    http.expectOne(`${API}/cycles/3/activate`).flush(ok({ id: 3, name: '2026 cycle', status: 'active' }));
    await answerLoad([{ id: 3, status: 'active' }], []);
    expect(await started).toBe(true);
    expect(store.state()).toBe('ready');
  });

  it('start fails: says why and keeps the no-cycle screen', async () => {
    await load([]);
    const started = store.startCycle();
    http.expectOne(`${API}/cycles`).flush(fail(409, 'CYCLES_YEAR_TAKEN'), { status: 409, statusText: 'Conflict' });
    await answerLoad([]);
    expect(await started).toBe(false);
    expect(store.startError()).toBe('server says CYCLES_YEAR_TAKEN');
    expect(store.state()).toBe('no-cycle');
  });

  it('a catalog down does not block the page; it is flagged', async () => {
    await load([{ id: 2, status: 'active' }], [official], 'down');
    expect(store.state()).toBe('ready');
    expect(store.missingCatalogs()).toEqual(['programs']);
  });

  it('create: the new sub-timeline goes right after the official one', async () => {
    await load([{ id: 2, status: 'active' }]);
    const saved = store.create({ name: 'Sept', programs: [], types: [], steps: [{ name: 'Open', start: '01 Sep 2027', startTime: '00:00', end: '02 Sep 2027', endTime: '23:59', batch: true, audience: 'assessors' }] });
    const req = http.expectOne(`${API}/cycles/2/timelines`);
    expect(req.request.body).toMatchObject({ name: 'Sept', allPrograms: true, allResultTypes: true });
    req.flush(ok(timeline({ id: 8, name: 'Sept' })), { status: 201, statusText: 'Created' });
    expect(await saved).toEqual({ ok: true });
    expect(store.subTimelines().map((t) => t.apiId)).toEqual([8, 7]);
  });

  it('create refused: field problems come back for the drawer, nothing added', async () => {
    await load([{ id: 2, status: 'active' }]);
    const saved = store.create({ name: '', programs: [], types: [], steps: [] });
    http
      .expectOne(`${API}/cycles/2/timelines`)
      .flush(fail(400, 'VALIDATION_FAILED', [{ field: 'steps[0].opensAt', code: 'BEFORE_TODAY', message: 'Too early' }]), { status: 400, statusText: 'Bad' });
    const outcome = await saved;
    expect(outcome).toMatchObject({ ok: false, fields: [{ field: 'steps[0].opensAt' }] });
    expect(store.subTimelines()).toHaveLength(1);
  });

  it('edit asks to confirm a step in progress, then sends confirmInProgress up front', async () => {
    await load([{ id: 2, status: 'active' }]);
    const before = store.subTimelines()[0];
    const draft = { name: 'July', programs: [], types: [], steps: [{ name: 'Open', start: '06 Jul 2027', startTime: '00:00', end: '10 Jul 2027', endTime: '23:59', batch: true }] };
    const first = store.update(before, draft);
    const r1 = http.expectOne(`${API}/timelines/7`);
    expect(r1.request.body).toEqual({ version: 1, steps: [{ position: 1, closesAt: '2027-07-10T23:59' }] });
    r1.flush(fail(409, 'TIMELINES_IN_PROGRESS_UNCONFIRMED'), { status: 409, statusText: 'Conflict' });
    expect(await first).toMatchObject({ ok: false, needsConfirm: true });

    const second = store.update(before, draft, true);
    const r2 = http.expectOne(`${API}/timelines/7`);
    expect(r2.request.body).toMatchObject({ confirmInProgress: true });
    r2.flush(ok(timeline({ version: 2 })));
    expect(await second).toEqual({ ok: true });
    expect(store.subTimelines()[0].version).toBe(2);
  });

  it('a saved timeline keeps the round-2 answer of the list (only the list carries it); a fresh answer wins', async () => {
    const listedBefore = store.listed();
    await load([{ id: 2, status: 'active' }], [official, timeline({ roundTwoHasResults: false })]);
    expect(store.listed()).toBe(listedBefore + 1);
    const before = store.subTimelines()[0];
    expect(before.roundTwoHasResults).toBe(false);
    const saved = store.update(before, { name: 'Renamed', programs: [], types: [], steps: before.steps.map(stepRow) });
    http.expectOne(`${API}/timelines/7`).flush(ok(timeline({ name: 'Renamed', version: 2 })));
    expect(await saved).toEqual({ ok: true });
    expect(store.subTimelines()[0]).toMatchObject({ name: 'Renamed', roundTwoHasResults: false });
    expect(store.applySaved(timeline({ version: 3 }) as never).roundTwoHasResults).toBe(false);
    expect(store.applySaved(timeline({ version: 4, roundTwoHasResults: true }) as never).roundTwoHasResults).toBe(true);
    expect(store.subTimelines()[0].roundTwoHasResults).toBe(true);
    expect(store.listed()).toBe(listedBefore + 1);
  });

  it('edit on a stale version reloads in place and never resends', async () => {
    await load([{ id: 2, status: 'active' }]);
    const before = store.subTimelines()[0];
    const saved = store.update(before, { name: 'Renamed', programs: [], types: [], steps: [] });
    http.expectOne(`${API}/timelines/7`).flush(fail(409, 'TIMELINES_VERSION_STALE'), { status: 409, statusText: 'Conflict' });
    await answerLoad([{ id: 2, status: 'active' }], [official, timeline({ version: 5 })]);
    expect(await saved).toMatchObject({ ok: false, stale: true });
    expect(store.subTimelines()[0].version).toBe(5);
    expect(store.state()).toBe('ready');
  });

  it('nothing changed: no call', async () => {
    await load([{ id: 2, status: 'active' }]);
    const before = store.subTimelines()[0];
    const steps = before.steps.map(stepRow);
    expect(await store.update(before, { name: before.name, programs: [], types: [], steps })).toEqual({ ok: true });
  });

  it('reloads in place after the unsent queue replays a timeline write; not after a field-config one', async () => {
    await load([{ id: 2, status: 'active' }]);
    const events = TestBed.inject(WriteEvents);
    events.recordReplay('PATCH', `${API}/cycles/2/field-config/draft`);
    TestBed.tick();
    TestBed.tick();
    await settle();
    http.expectNone(`${API}/cycles`);

    events.recordReplay('PATCH', `${API}/timelines/7`);
    TestBed.tick();
    TestBed.tick();
    expect(store.state()).toBe('ready');
    await answerLoad([{ id: 2, status: 'active' }], [official, timeline({ version: 6 })]);
    await settle();
    expect(store.state()).toBe('ready');
    expect(store.subTimelines()[0].version).toBe(6);
  });

  it('PRMS phase: saves and clears from the answer; a refusal keeps the value and returns the field', async () => {
    await load([{ id: 2, status: 'active' }]);
    expect(store.reportingPhaseId()).toBeNull();
    for (const value of [36, null]) {
      const saved = store.setReportingPhase(value);
      const req = http.expectOne(`${API}/cycles/2/reporting-phase`);
      expect(req.request.body).toEqual({ reportingPhaseId: value });
      req.flush(ok({ id: 2, status: 'active', reportingPhaseId: value }));
      expect(await saved).toEqual({ ok: true });
      expect(store.cycle()?.reportingPhaseId).toBe(value);
      expect(store.reportingPhaseId()).toBe(value);
    }
    store.cycle.set({ ...store.cycle()!, reportingPhaseId: 36 });
    const refused = store.setReportingPhase(0);
    http
      .expectOne(`${API}/cycles/2/reporting-phase`)
      .flush(fail(400, 'VALIDATION_FAILED', [{ field: 'reportingPhaseId', code: 'MIN', message: 'Too small' }]), { status: 400, statusText: 'Bad' });
    expect(await refused).toMatchObject({ ok: false, fields: [{ field: 'reportingPhaseId' }] });
    expect(store.cycle()?.reportingPhaseId).toBe(36);
  });

  it('PRMS IPSR phase: saves and clears from the answer, apart from the PRMS phase; a refusal keeps the value and returns the field', async () => {
    await load([{ id: 2, status: 'active', reportingPhaseId: 36 }]);
    expect(store.reportingIpsrPhaseId()).toBeNull();
    for (const value of [9, null]) {
      const saved = store.setReportingIpsrPhase(value);
      const req = http.expectOne(`${API}/cycles/2/reporting-ipsr-phase`);
      expect(req.request.body).toEqual({ reportingIpsrPhaseId: value });
      req.flush(ok({ id: 2, status: 'active', reportingPhaseId: 36, reportingIpsrPhaseId: value }));
      expect(await saved).toEqual({ ok: true });
      expect(store.cycle()?.reportingIpsrPhaseId).toBe(value);
      expect(store.reportingIpsrPhaseId()).toBe(value);
      expect(store.reportingPhaseId()).toBe(36);
    }
    store.cycle.set({ ...store.cycle()!, reportingIpsrPhaseId: 9 });
    const refused = store.setReportingIpsrPhase(0);
    http
      .expectOne(`${API}/cycles/2/reporting-ipsr-phase`)
      .flush(fail(400, 'VALIDATION_FAILED', [{ field: 'reportingIpsrPhaseId', code: 'MIN', message: 'Too small' }]), { status: 400, statusText: 'Bad' });
    expect(await refused).toMatchObject({ ok: false, fields: [{ field: 'reportingIpsrPhaseId' }] });
    expect(store.cycle()?.reportingIpsrPhaseId).toBe(9);
  });

  it('a quiet reload after a replay that fails keeps the screen instead of the error state', async () => {
    await load([{ id: 2, status: 'active' }]);
    TestBed.inject(WriteEvents).recordReplay('PATCH', `${API}/timelines/7`);
    TestBed.tick();
    TestBed.tick();
    await settle();
    http.expectOne(`${API}/catalogs/science-programs`).flush(ok([]));
    http.expectOne(`${API}/catalogs/result-types`).flush(ok([]));
    http.expectOne(`${API}/timeline-defaults`).flush(ok([]));
    http.expectOne(`${API}/cycles`).flush(fail(503, 'SERVICE_UNAVAILABLE'), { status: 503, statusText: 'Unavailable' });
    await settle();
    expect(store.state()).toBe('ready');
    expect(store.subTimelines().map((t) => t.apiId)).toEqual([7]);
  });
});
