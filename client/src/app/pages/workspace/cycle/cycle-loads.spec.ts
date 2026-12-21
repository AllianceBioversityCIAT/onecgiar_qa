import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { Observable, Subject, of, throwError } from 'rxjs';
import { LoadsApi } from '../../../core/api/loads-api';
import { LoadDetail, LoadItem, LoadStarted } from '../../../core/api/loads.models';
import { ApiError } from '../../../core/http/api-envelope';
import { Toasts } from '../../../core/http/toasts';
import { CycleLoads, LOAD_POLL_MS } from './cycle-loads';
import { CycleStore } from './cycle-store';
import { Timeline } from './cycle.mock';

const timeline = (id: string, apiId: number): Timeline => ({
  id,
  apiId,
  name: `T${apiId}`,
  kind: 'Sub-timeline',
  status: 'Live',
  results: 0,
  programs: [],
  types: [],
  steps: [],
});

const item = (over: Partial<LoadItem> = {}): LoadItem => ({
  id: 9,
  status: 'running',
  total: null,
  processed: 0,
  startedAt: '2026-11-05T10:00:00Z',
  finishedAt: null,
  startedBy: { id: 7, nickname: null },
  failureReason: null,
  round: 1,
  stepPosition: 1,
  ...over,
});

const summary = {
  loaded: 33,
  loadedNew: 33,
  loadedResubmitted: 0,
  round: 1,
  returnedNotResubmitted: { total: 0, byProgram: [], byResultType: [] },
  byProgram: [],
  byResultType: [],
  kpGroups: { notInQa: 0, autoChecked: 1, review: 2 },
  skipped: [],
};

describe('CycleLoads', () => {
  let starts: Subject<LoadStarted>;
  let startCalls: number;
  let listAnswer: () => Observable<readonly LoadItem[]>;
  let detail: LoadDetail;
  let getAnswer: () => Observable<LoadDetail>;
  let reloads: number;
  let errors: string[];
  let loads: CycleLoads;
  const timelines = signal<readonly Timeline[]>([timeline('t27', 27), timeline('t28', 28)]);
  const listed = signal(4);

  beforeEach(() => {
    vi.useFakeTimers();
    starts = new Subject<LoadStarted>();
    startCalls = 0;
    listAnswer = () => of([item()]);
    detail = { ...item({ status: 'completed', total: 33, processed: 33 }), summary };
    getAnswer = () => of(detail);
    reloads = 0;
    errors = [];
    TestBed.configureTestingModule({
      providers: [
        CycleLoads,
        {
          provide: LoadsApi,
          useValue: {
            start: () => (startCalls++, starts),
            list: () => listAnswer(),
            get: () => getAnswer(),
          },
        },
        { provide: CycleStore, useValue: { timelines, listed, load: () => (reloads++, Promise.resolve(true)) } },
        { provide: Toasts, useValue: { error: (m: string) => errors.push(m), success: () => undefined } },
      ],
    });
    loads = TestBed.inject(CycleLoads);
  });
  afterEach(() => vi.useRealTimers());

  const flush = async () => {
    for (let i = 0; i < 6; i++) await Promise.resolve();
  };

  it('a double tap sends one start', async () => {
    const first = loads.start(timelines()[0]);
    const second = loads.start(timelines()[0]);
    expect(startCalls).toBe(1);
    expect(loads.starting()).toBe(true);
    starts.next({ id: 9, status: 'running' });
    starts.complete();
    await Promise.all([first, second]);
    expect(loads.starting()).toBe(false);
    expect(loads.active()).toMatchObject({ timelineId: 't27', loadId: 9, total: null, processed: 0 });
  });

  it('follows the progress every 2 s, then reads the summary and refreshes the timelines', async () => {
    const started = loads.start(timelines()[0]);
    starts.next({ id: 9, status: 'running' });
    starts.complete();
    await started;

    listAnswer = () => of([item({ total: 1200, processed: 275 })]);
    await vi.advanceTimersByTimeAsync(LOAD_POLL_MS);
    expect(loads.active()).toMatchObject({ processed: 275, total: 1200 });

    listAnswer = () => of([item({ status: 'completed', total: 33, processed: 33 })]);
    await vi.advanceTimersByTimeAsync(LOAD_POLL_MS);
    await flush();
    expect(loads.active()).toBeNull();
    expect(loads.finished()?.detail.summary.loaded).toBe(33);
    expect(loads.finished()?.timelineName).toBe('T27');
    expect(reloads).toBe(1);

    // Polling stopped.
    let polled = 0;
    listAnswer = () => (polled++, of([]));
    await vi.advanceTimersByTimeAsync(LOAD_POLL_MS * 3);
    expect(polled).toBe(0);
  });

  it('a round-2 load that ends without failing marks its timeline with the list it outdates; round 1 and failed ones do not', async () => {
    const run = async (t: Timeline, end: LoadItem) => {
      const started = loads.start(t);
      starts.next({ id: 9, status: 'running' });
      await started;
      listAnswer = () => of([end]);
      await vi.advanceTimersByTimeAsync(LOAD_POLL_MS);
      await flush();
      starts = new Subject<LoadStarted>();
    };
    await run(timelines()[0], item({ status: 'completed', round: 1 }));
    expect(loads.roundTwoLoaded().size).toBe(0);
    await run(timelines()[1], item({ status: 'failed', round: 2 }));
    expect(loads.roundTwoLoaded().size).toBe(0);
    await run(timelines()[0], item({ status: 'completed', round: 2 }));
    expect([...loads.roundTwoLoaded()]).toEqual([[27, 4]]);
  });

  it('a failed load ends too, with its reason kept for the summary', async () => {
    listAnswer = () => of([item()]);
    await loads.resume(timelines());
    detail = { ...item({ status: 'failed', failureReason: 'ABANDONED' }), summary };
    listAnswer = () => of([item({ status: 'failed', failureReason: 'ABANDONED' })]);
    await vi.advanceTimersByTimeAsync(LOAD_POLL_MS);
    await flush();
    expect(loads.finished()?.detail.failureReason).toBe('ABANDONED');
  });

  // @akili-spec changes/round-two-bring-in-choices (§ 7.4: the way of each load titles its summary)
  describe('way of the load', () => {
    const early = { cells: [{ programId: 3, resultTypeKey: 'policy_change' }] };
    const finishWith = async (row: LoadItem) => {
      listAnswer = () => of([row]);
      await vi.advanceTimersByTimeAsync(LOAD_POLL_MS);
      await flush();
    };

    it("start follows with 'sync' and the summary carries it", async () => {
      const started = loads.start(timelines()[0]);
      starts.next({ id: 9, status: 'running' });
      starts.complete();
      await started;
      expect(loads.active()?.way).toBe('sync');
      await finishWith(item({ status: 'completed', total: 33, processed: 33 }));
      expect(loads.finished()?.way).toBe('sync');
    });

    it('track takes the way it is given and keeps it through a poll, to the summary', async () => {
      loads.track(timelines()[0], { id: 9, status: 'running' }, 'catch-up');
      expect(loads.active()?.way).toBe('catch-up');
      listAnswer = () => of([item({ total: 10, processed: 4, early })]);
      await vi.advanceTimersByTimeAsync(LOAD_POLL_MS);
      expect(loads.active()).toMatchObject({ processed: 4, way: 'catch-up' });
      await finishWith(item({ status: 'completed', total: 10, processed: 10, early }));
      expect(loads.finished()?.way).toBe('catch-up');
    });

    it('track without a way leaves it unset', () => {
      loads.track(timelines()[0], { id: 9, status: 'running' });
      expect(loads.active()?.way).toBeUndefined();
    });

    it('resume on page load follows with no way', async () => {
      listAnswer = () => of([item({ early })]);
      await loads.resume(timelines());
      expect(loads.active()?.way).toBeUndefined();
      await finishWith(item({ status: 'completed', total: 2, processed: 2, early }));
      expect(loads.finished()?.way).toBeUndefined();
    });

    it('LOADS_ALREADY_RUNNING follows the other load with no way', async () => {
      listAnswer = () => of([item({ id: 5 })]);
      const result = loads.start(timelines()[0]);
      starts.error(new ApiError({ status: 409, code: 'LOADS_ALREADY_RUNNING', message: 'x' }));
      await result;
      expect(loads.active()?.loadId).toBe(5);
      expect(loads.active()?.way).toBeUndefined();
    });
  });

  it('resume follows the running load of the cycle, wherever it is', async () => {
    let calls = 0;
    listAnswer = () => (++calls === 1 ? of([item({ id: 3, status: 'completed' })]) : of([item({ id: 4 })]));
    await loads.resume(timelines());
    expect(loads.active()).toMatchObject({ timelineId: 't28', loadId: 4 });
  });

  // @akili-spec changes/move-ahead-early (front contract § 3: step 3 "Open early" from an `early` load in GET loads)
  it('resume notes the timelines that hold an early move (QA Test 58: load 50 early, load 49 normal)', async () => {
    const early = { cells: [{ programId: 442, resultTypeKey: 'capacity_sharing' }, { programId: 442, resultTypeKey: 'other_outcome' }] };
    let calls = 0;
    listAnswer = () =>
      ++calls === 1
        ? of([item({ id: 50, status: 'completed', round: 2, stepPosition: 3, total: 2, early }), item({ id: 49, status: 'completed' })])
        : of([item({ id: 51, status: 'completed' })]);
    await loads.resume(timelines());
    expect([...loads.earlyTimelines()]).toEqual([27]);
  });

  it('a failed early move does not count; a running one does, and the counter still follows it', async () => {
    const early = { cells: [{ programId: 3, resultTypeKey: 'policy_change' }] };
    let calls = 0;
    listAnswer = () => (++calls === 1 ? of([item({ id: 5, status: 'failed', early })]) : of([item({ id: 6, status: 'running', early })]));
    await loads.resume(timelines());
    expect([...loads.earlyTimelines()]).toEqual([28]);
    expect(loads.active()).toMatchObject({ timelineId: 't28', loadId: 6 });
  });

  // Review 14-dic: in-session the badge hung on the matrix read (movedTimelines); a later 503 replaced it and the badge went.
  describe('an early move followed in this session (track)', () => {
    const early = { cells: [{ programId: 3, resultTypeKey: 'policy_change' }] };
    const endWith = async (row: LoadItem) => {
      loads.track(timelines()[0], { id: 9, status: 'running' });
      listAnswer = () => of([row]);
      await vi.advanceTimersByTimeAsync(LOAD_POLL_MS);
      await flush();
    };

    it('that ends marks its timeline as holding an early move (step 3 "Open early"), with no later read needed', async () => {
      await endWith(item({ status: 'completed', total: 2, processed: 2, early }));
      expect(loads.active()).toBeNull();
      expect([...loads.earlyTimelines()]).toEqual([27]);
    });

    it('marks it even when its summary cannot be read', async () => {
      getAnswer = () => throwError(() => new ApiError({ status: 503, code: 'SERVICE_UNAVAILABLE', message: 'down' }));
      await endWith(item({ status: 'completed', total: 2, processed: 2, early }));
      expect([...loads.earlyTimelines()]).toEqual([27]);
    });

    it('keeps the timelines already marked', async () => {
      loads.earlyTimelines.set(new Set([28]));
      await endWith(item({ status: 'completed', total: 2, processed: 2, early }));
      expect([...loads.earlyTimelines()].sort()).toEqual([27, 28]);
    });

    it('reports that it ended even when its summary cannot be read (the matrix reads again on it)', async () => {
      getAnswer = () => throwError(() => new ApiError({ status: 503, code: 'SERVICE_UNAVAILABLE', message: 'down' }));
      await endWith(item({ status: 'completed', total: 2, processed: 2, early }));
      expect(loads.finished()).toBeNull();
      expect(loads.ended()).toEqual({ apiId: 27, early: true });
    });

    it('a failed early move or a normal load marks nothing', async () => {
      await endWith(item({ status: 'failed', failureReason: 'ABANDONED', early }));
      await endWith(item({ id: 9, status: 'completed' }));
      expect([...loads.earlyTimelines()]).toEqual([]);
    });
  });

  it('resume keeps the mark of a timeline whose loads could not be read (a failed read never erases a good one)', async () => {
    loads.earlyTimelines.set(new Set([27]));
    let calls = 0;
    listAnswer = () => (++calls === 1 ? throwError(() => new ApiError({ status: 503, code: 'SERVICE_UNAVAILABLE', message: 'down' })) : of([item({ status: 'completed' })]));
    await loads.resume(timelines());
    expect([...loads.earlyTimelines()]).toEqual([27]);
  });

  it('resume with nothing running leaves the button free', async () => {
    listAnswer = () => of([item({ status: 'completed' })]);
    await loads.resume(timelines());
    expect(loads.running()).toBe(false);
  });

  it('a refused start says why in plain words; LOADS_ALREADY_RUNNING follows the other load', async () => {
    listAnswer = () => of([item({ id: 5 })]);
    const result = loads.start(timelines()[0]);
    starts.error(new ApiError({ status: 409, code: 'LOADS_ALREADY_RUNNING', message: 'x' }));
    expect(await result).toEqual({ ok: false, message: 'Another load in this cycle is still running. Wait for it to finish, then try again.' });
    // Already followed when the answer comes back, so the view can close the drawer right away.
    expect(loads.active()?.loadId).toBe(5);
  });

  it('Reporting down at start: nothing loaded, try again later', async () => {
    const result = loads.start(timelines()[0]);
    starts.error(new ApiError({ status: 503, code: 'SERVICE_UNAVAILABLE', message: 'x' }));
    expect(await result).toEqual({ ok: false, message: 'The Reporting Tool is not answering. Nothing was loaded: try again in a few minutes.' });
    expect(loads.running()).toBe(false);
  });

  it('a poll that fails keeps trying; after about a minute it gives up and says so', async () => {
    listAnswer = () => of([item()]);
    await loads.resume(timelines());
    listAnswer = () => throwError(() => new Error('offline'));
    await vi.advanceTimersByTimeAsync(LOAD_POLL_MS * 5);
    expect(loads.running()).toBe(true);
    await vi.advanceTimersByTimeAsync(LOAD_POLL_MS * 30);
    expect(loads.running()).toBe(false);
    expect(errors[0]).toContain('lost track of the load');
  });

  it('never takes another load for ours: a list without it is a missed poll, not the newest load', async () => {
    const started = loads.start(timelines()[0]);
    starts.next({ id: 9, status: 'running' });
    starts.complete();
    await started;

    const asked: number[] = [];
    const api = TestBed.inject(LoadsApi) as unknown as { get: (t: number, id: number) => Observable<LoadDetail> };
    api.get = (_t, id) => (asked.push(id), of(detail));
    listAnswer = () => of([item({ id: 12, status: 'completed', total: 5, processed: 5 })]);
    await vi.advanceTimersByTimeAsync(LOAD_POLL_MS * 3);
    await flush();
    expect(asked).toEqual([]);
    expect(loads.finished()).toBeNull();
    expect(loads.active()).toMatchObject({ loadId: 9 });

    listAnswer = () => of([item({ id: 12, status: 'completed' }), item({ status: 'completed', total: 33, processed: 33 })]);
    await vi.advanceTimersByTimeAsync(LOAD_POLL_MS);
    await flush();
    expect(asked).toEqual([9]);
  });

  it('a load that stays missing from the list ends in "lost track", it does not poll forever', async () => {
    listAnswer = () => of([item()]);
    await loads.resume(timelines());
    listAnswer = () => of([item({ id: 12, status: 'running' })]);
    await vi.advanceTimersByTimeAsync(LOAD_POLL_MS * 35);
    expect(loads.running()).toBe(false);
    expect(errors[0]).toContain('lost track of the load');
  });
});
