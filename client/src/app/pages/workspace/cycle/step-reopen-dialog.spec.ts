import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ReopenCounts, ReopenLatest, ReopenPreview, Timeline as ApiTimeline } from '../../../core/api/cycles.models';
import { APP_CONFIG } from '../../../core/config/app-config';
import { RomeClock } from '../../../core/domain/rome-clock';
import { Toasts } from '../../../core/http/toasts';
import { CycleStep, Timeline } from './cycle.mock';
import { REOPEN_POLL_MAX_MS, REOPEN_POLL_MS } from './step-reopen.logic';
import { StepReopenDialog } from './step-reopen-dialog';

// @akili-spec changes/reopen-step-one (T-9: FR-1, FR-2, FR-8; design § 6 and § 8)

const API = 'https://api.test/api/v1';
const meta = { requestId: 'r', timestamp: 't' };
const PREVIEW_URL = `${API}/timelines/58/steps/1/reopen-preview`;
const REOPEN_URL = `${API}/timelines/58/steps/1/reopen`;
const LATEST_URL = `${API}/timelines/58/reopens/latest`;

const step = (p: Partial<CycleStep>): CycleStep => ({ name: 'Step', audience: 'Assessors', start: '', end: '', batch: false, ran: '', ...p });

/** Step 1 closed on 12 Dec; step 2 opens on 17 Dec 00:00 (Rome). Rome "now" is 14 Dec 2026, 15:00. */
const TIMELINE: Timeline = {
  id: '58',
  apiId: 58,
  version: 4,
  name: 'December batch',
  kind: 'Sub-timeline',
  status: 'Live',
  results: null,
  programs: [],
  types: [],
  steps: [
    step({ name: 'Assessors review', start: '01 Dec 2026', startTime: '00:00', end: '12 Dec 2026', endTime: '23:59', batch: true, state: 'closed', round: 1 }),
    step({ name: 'Programs respond', audience: 'Programs', start: '17 Dec 2026', startTime: '00:00', end: '22 Dec 2026', endTime: '23:59', state: 'upcoming', round: 1 }),
    step({ name: 'Lead review', audience: 'Lead assessors', start: '05 Jan 2027', startTime: '00:00', end: '15 Jan 2027', endTime: '23:59', batch: true, state: 'upcoming', round: 2 }),
  ],
};

const COUNTS: ReopenCounts = { back: 120, notFinished: 10, cancelled: 30, relockQueued: 80, keptQaed: 0, activeElsewhere: 0 };
const preview = (p: Partial<ReopenPreview> = {}): ReopenPreview => ({ eligible: true, counts: COUNTS, timelineVersion: 6, ...p });
const latest = (p: Partial<ReopenLatest> = {}): ReopenLatest => ({
  reopenId: 7,
  createdAt: '2026-12-14T14:00:00.000Z',
  counts: COUNTS,
  settledCounts: null,
  pendingRelocks: 80,
  notRelocked: [],
  ...p,
});
const SAVED_TIMELINE = { id: 58, version: 7, name: 'December batch' } as unknown as ApiTimeline;

@Component({
  imports: [StepReopenDialog],
  template: `<qa-cycle-step-reopen-dialog [(open)]="open" [timeline]="timeline()" [mode]="mode()" (reopened)="reopened.push($event)" (changed)="changed = changed + 1" />`,
})
class Host {
  readonly open = signal(true);
  readonly timeline = signal<Timeline>(TIMELINE);
  readonly mode = signal<'reopen' | 'summary'>('reopen');
  readonly reopened: ApiTimeline[] = [];
  changed = 0;
}

let http: HttpTestingController;
let toasts: { error: ReturnType<typeof vi.fn>; success: ReturnType<typeof vi.fn>; info: ReturnType<typeof vi.fn> };

beforeEach(() => {
  toasts = { error: vi.fn(), success: vi.fn(), info: vi.fn() };
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: APP_CONFIG, useValue: { name: 'test', apiBaseUrl: API, ssoCallbackPath: '/auth/callback' } },
      { provide: Toasts, useValue: toasts },
      { provide: RomeClock, useValue: { minute: signal('2026-12-14T15:00'), tick: () => undefined } },
    ],
  });
  http = TestBed.inject(HttpTestingController);
});

afterEach(() => vi.useRealTimers());

async function settle(fixture: ComponentFixture<Host>): Promise<void> {
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
}

/** With fake timers on: let promises and due timers run, then render. */
async function tick(fixture: ComponentFixture<Host>, ms = 0): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
  fixture.detectChanges();
  await vi.advanceTimersByTimeAsync(0);
  fixture.detectChanges();
}

const button = (text: string) => [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === text);
const el = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector);
const text = () => document.body.textContent?.replace(/\s+/g, ' ') ?? '';

async function type(fixture: ComponentFixture<Host>, input: HTMLInputElement, value: string): Promise<void> {
  input.value = value;
  input.dispatchEvent(new Event('input'));
  input.dispatchEvent(new Event('blur'));
  await settle(fixture);
}

async function openWith(p: ReopenPreview | null = preview()): Promise<ComponentFixture<Host>> {
  const fixture = TestBed.createComponent(Host);
  await settle(fixture);
  if (p) {
    http.expectOne(PREVIEW_URL).flush({ success: true, data: p, meta });
    await settle(fixture);
  }
  return fixture;
}

/** Types the new closing of step 1 (day, time). */
async function closeOn(fixture: ComponentFixture<Host>, day: string, time = '23:59'): Promise<void> {
  await type(fixture, el<HTMLInputElement>('#reopen-closes-day')!, day);
  await type(fixture, el<HTMLInputElement>('#reopen-closes-time')!, time);
}

function expectReopen(): TestRequest {
  const req = http.expectOne(REOPEN_URL);
  expect(req.request.method).toBe('POST');
  return req;
}

describe('StepReopenDialog — before the save', () => {
  it('not eligible: no "Reopen step 1" button, and the reason in words (FR-1 Step 2 already open)', async () => {
    await openWith(preview({ eligible: false, reason: 'REOPEN_STEP_TWO_STARTED' }));

    expect(button('Reopen step 1')).toBeUndefined();
    expect(el('[data-testid="reopen-not-eligible"]')?.textContent).toContain('Step 2 has closed, or a later step has started');
    expect(text()).not.toContain('results go back to step 1');
  });

  it('round 2 started: says so, with no action', async () => {
    await openWith(preview({ eligible: false, reason: 'REOPEN_ROUND_TWO_STARTED' }));
    expect(button('Reopen step 1')).toBeUndefined();
    expect(el('[data-testid="reopen-not-eligible"]')?.textContent).toContain('Round 2 has already started');
  });

  it('shows the preview numbers and the "stay released" statement (FR-2 Preview)', async () => {
    await openWith();
    const lines = [...document.querySelectorAll('[data-testid="reopen-preview-line"]')].map((l) => l.textContent?.replace(/\s+/g, ' ').trim());
    expect(lines).toEqual(['120 results go back to step 1', '80 will be locked again in Reporting', '30 releases are cancelled']);
    expect(text()).toContain('Results Reporting refuses to lock again stay released.');
    expect(text()).not.toContain('stay Quality Assessed');
    expect(text()).not.toContain('active in another timeline');
  });

  it('adds the kept and active-elsewhere lines only when they are not zero', async () => {
    await openWith(preview({ counts: { ...COUNTS, keptQaed: 12, activeElsewhere: 2 } }));
    const lines = [...document.querySelectorAll('[data-testid="reopen-preview-line"]')].map((l) => l.textContent?.replace(/\s+/g, ' ').trim());
    expect(lines).toContain('12 results stay Quality Assessed (already final in Reporting)');
    expect(lines).toContain('2 results are active in another timeline and stay as they are');
  });

  it('says one result in the singular', async () => {
    await openWith(preview({ counts: { back: 1, notFinished: 0, cancelled: 1, relockQueued: 0, keptQaed: 1, activeElsewhere: 1 } }));
    const lines = [...document.querySelectorAll('[data-testid="reopen-preview-line"]')].map((l) => l.textContent?.replace(/\s+/g, ' ').trim());
    expect(lines).toEqual([
      '1 result goes back to step 1',
      '0 will be locked again in Reporting',
      '1 release is cancelled',
      '1 result stays Quality Assessed (already final in Reporting)',
      '1 result is active in another timeline and stays as it is',
    ]);
  });

  it('keeps "Reopen step 1" disabled while the preview loads, with a skeleton in its place', async () => {
    const fixture = await openWith(null);
    expect(el('qa-loading')).not.toBeNull();
    expect(button('Reopen step 1')?.disabled).toBe(true);

    http.expectOne(PREVIEW_URL).flush({ success: true, data: preview(), meta });
    await settle(fixture);
    expect(button('Reopen step 1')?.disabled).toBe(false);
  });

  it('a preview that fails says so and can be read again', async () => {
    const fixture = await openWith(null);
    http.expectOne(PREVIEW_URL).flush({ success: false, error: { status: 503, code: 'SERVICE_UNAVAILABLE', message: 'The service is busy.' }, meta }, { status: 503, statusText: 'Unavailable' });
    await settle(fixture);
    expect(el('[data-testid="reopen-preview-error"]')?.textContent).toContain('The service is busy.');
    expect(button('Reopen step 1')?.disabled).toBe(true);

    button('Try again')!.click();
    await settle(fixture);
    http.expectOne(PREVIEW_URL).flush({ success: true, data: preview(), meta });
    await settle(fixture);
    expect(button('Reopen step 1')?.disabled).toBe(false);
  });

  it('Cancel sends nothing and closes (falsifier: a reopen on open)', async () => {
    const fixture = await openWith();
    await closeOn(fixture, '18 Dec 2026');
    button('Cancel')!.click();
    await settle(fixture);

    expect(fixture.componentInstance.open()).toBe(false);
    http.expectNone(REOPEN_URL);
    http.verify();
  });

  it('asks for the new closing date before sending anything', async () => {
    const fixture = await openWith();
    button('Reopen step 1')!.click();
    await settle(fixture);

    expect(el('#reopen-closes-day')?.getAttribute('aria-invalid')).toBe('true');
    expect(el('#reopen-closes-err')?.textContent).toContain('Enter the new closing date');
    http.expectNone(REOPEN_URL);
  });

  it('refuses a closing in the past on the Rome clock, before sending (BEFORE_TODAY)', async () => {
    const fixture = await openWith();
    await closeOn(fixture, '14 Dec 2026', '14:59');
    button('Reopen step 1')!.click();
    await settle(fixture);

    expect(el('#reopen-closes-err')?.textContent).toContain("can't close in the past");
    http.expectNone(REOPEN_URL);
  });

  it('"Reopen step 1" stays disabled while a date error is in view, and comes back once it is fixed', async () => {
    const fixture = await openWith();
    await closeOn(fixture, '14 Dec 2026', '14:59');

    expect(el('#reopen-closes-err')?.textContent).toContain("can't close in the past");
    expect(button('Reopen step 1')!.disabled).toBe(true);

    await type(fixture, el<HTMLInputElement>('#reopen-closes-day')!, '16 Dec 2026');
    expect(el('#reopen-closes-err')).toBeNull();
    expect(button('Reopen step 1')!.disabled).toBe(false);
  });

  it('a closing before step 2 opens sends no step-2 opening; the version is the preview\'s', async () => {
    const fixture = await openWith();
    await closeOn(fixture, '16 Dec 2026');
    expect(el('#reopen-step2-day')).toBeNull();
    expect(text()).toContain('Step 2 still opens on 17 Dec 2026, 00:00');

    button('Reopen step 1')!.click();
    await settle(fixture);
    const req = expectReopen();
    expect(req.request.body).toEqual({ version: 6, closesAt: '2026-12-16T23:59' });
    expect(req.request.headers.get('Idempotency-Key')).toBeTruthy();
  });

  it('a closing that runs into step 2 moves step 2 to the day after, at its own time, and sends it (FR-1)', async () => {
    const fixture = await openWith();
    await closeOn(fixture, '18 Dec 2026');
    expect(el<HTMLInputElement>('#reopen-step2-day')?.value).toBe('19 Dec 2026');
    expect(el<HTMLInputElement>('#reopen-step2-time')?.value).toBe('00:00');

    button('Reopen step 1')!.click();
    await settle(fixture);
    expect(expectReopen().request.body).toEqual({ version: 6, closesAt: '2026-12-18T23:59', step2OpensAt: '2026-12-19T00:00' });
  });

  it('a step-2 opening typed on or before the new closing is refused before sending', async () => {
    const fixture = await openWith();
    await closeOn(fixture, '18 Dec 2026');
    await type(fixture, el<HTMLInputElement>('#reopen-step2-day')!, '18 Dec 2026');
    button('Reopen step 1')!.click();
    await settle(fixture);

    expect(el('#reopen-step2-err')?.textContent).toContain('Step 2 must open after step 1 closes');
    http.expectNone(REOPEN_URL);
  });
});

describe('StepReopenDialog — saving', () => {
  it('a double click sends one reopen', async () => {
    const fixture = await openWith();
    await closeOn(fixture, '16 Dec 2026');
    const confirm = button('Reopen step 1')!;
    confirm.click();
    confirm.click();
    await settle(fixture);

    expectReopen();
    expect(button('Reopening…')?.disabled ?? confirm.disabled).toBe(true);
  });

  it('a refusal keeps the dialog open, toasts it, says it in place and re-reads the preview (409)', async () => {
    const fixture = await openWith();
    await closeOn(fixture, '16 Dec 2026');
    button('Reopen step 1')!.click();
    await settle(fixture);
    expectReopen().flush(
      { success: false, error: { status: 409, code: 'REOPEN_STEP_TWO_STARTED', message: 'Step 2 closed.' }, meta },
      { status: 409, statusText: 'Conflict' },
    );
    await settle(fixture);

    expect(fixture.componentInstance.open()).toBe(true);
    expect(toasts.error).toHaveBeenCalledWith(expect.stringContaining('Step 2 closed, or a later step started, before you confirmed'));
    expect(el('[data-testid="reopen-save-error"]')?.textContent).toContain('Step 2 closed, or a later step started, before you confirmed');
    expect(fixture.componentInstance.changed).toBe(1);
    http.expectOne(PREVIEW_URL);
  });

  it('a stale version offers a reload that reads the preview again', async () => {
    const fixture = await openWith();
    await closeOn(fixture, '16 Dec 2026');
    button('Reopen step 1')!.click();
    await settle(fixture);
    expectReopen().flush(
      { success: false, error: { status: 409, code: 'TIMELINES_VERSION_STALE', message: 'Stale.' }, meta },
      { status: 409, statusText: 'Conflict' },
    );
    await settle(fixture);
    expect(fixture.componentInstance.open()).toBe(true);
    expect(el('[data-testid="reopen-save-error"]')?.textContent).toContain('Someone changed this timeline');

    button('Reload')!.click();
    await settle(fixture);
    http.expectOne(PREVIEW_URL).flush({ success: true, data: preview({ timelineVersion: 9 }), meta });
    await settle(fixture);
    expect(fixture.componentInstance.changed).toBe(1);

    button('Reopen step 1')!.click();
    await settle(fixture);
    expect(expectReopen().request.body).toEqual({ version: 9, closesAt: '2026-12-16T23:59' });
  });

  it('a 400 on steps[0].closesAt marks the closing date with the step-date wording, no toast', async () => {
    const fixture = await openWith();
    await closeOn(fixture, '16 Dec 2026');
    button('Reopen step 1')!.click();
    await settle(fixture);
    expectReopen().flush(
      {
        success: false,
        error: { status: 400, code: 'VALIDATION_FAILED', message: 'Invalid.', fields: [{ field: 'steps[0].closesAt', code: 'BEFORE_TODAY', message: 'before today' }] },
        meta,
      },
      { status: 400, statusText: 'Bad Request' },
    );
    await settle(fixture);

    expect(fixture.componentInstance.open()).toBe(true);
    expect(el('#reopen-closes-day')?.getAttribute('aria-invalid')).toBe('true');
    expect(el('#reopen-closes-err')?.textContent).toContain("Step 1 can't close in the past");
    expect(toasts.error).not.toHaveBeenCalled();
    expect(button('Reopen step 1')!.disabled).toBe(true);

    // Editing the field clears the server's mark and gives the action back.
    await type(fixture, el<HTMLInputElement>('#reopen-closes-day')!, '17 Dec 2026');
    expect(el('#reopen-closes-err')).toBeNull();
    expect(button('Reopen step 1')!.disabled).toBe(false);
  });

  it('a lost answer retries with the same key; after a refusal the next try gets a new one', async () => {
    const fixture = await openWith();
    await closeOn(fixture, '16 Dec 2026');
    button('Reopen step 1')!.click();
    await settle(fixture);
    const first = expectReopen();
    const key = first.request.headers.get('Idempotency-Key');
    first.flush({ success: false, error: { status: 503, code: 'SERVICE_UNAVAILABLE', message: 'Busy.' }, meta }, { status: 503, statusText: 'Unavailable' });
    await settle(fixture);

    button('Reopen step 1')!.click();
    await settle(fixture);
    const second = expectReopen();
    expect(second.request.headers.get('Idempotency-Key')).toBe(key);
    second.flush({ success: false, error: { status: 400, code: 'MALFORMED_JSON', message: 'Malformed.' }, meta }, { status: 400, statusText: 'Bad Request' });
    await settle(fixture);

    button('Reopen step 1')!.click();
    await settle(fixture);
    expect(expectReopen().request.headers.get('Idempotency-Key')).not.toBe(key);
  });
});

describe('StepReopenDialog — after the save', () => {
  async function saved(fixture: ComponentFixture<Host>, counts: ReopenCounts): Promise<void> {
    await closeOn(fixture, '18 Dec 2026');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    button('Reopen step 1')!.click();
    await tick(fixture);
    expectReopen().flush({ success: true, data: { reopenId: 7, counts, timeline: SAVED_TIMELINE }, meta });
    await tick(fixture);
  }

  it('shows the counts the save answered, not the preview\'s (FR-2 Numbers changed), and hands the timeline up', async () => {
    const fixture = await openWith();
    await saved(fixture, { ...COUNTS, relockQueued: 85, cancelled: 25 });

    const lines = [...document.querySelectorAll('[data-testid="reopen-summary-line"]')].map((l) => l.textContent?.replace(/\s+/g, ' ').trim());
    expect(lines).toEqual(['120 results went back to step 1', '85 sent to Reporting to be locked again', '25 releases were cancelled']);
    expect(fixture.componentInstance.reopened).toEqual([SAVED_TIMELINE]);
    expect(button('Reopen step 1')).toBeUndefined();
    http.expectOne(LATEST_URL);
  });

  it('polls the latest reopen every 30 s while re-locks are pending, then lists the results not locked again (FR-8)', async () => {
    const fixture = await openWith();
    await saved(fixture, COUNTS);
    http.expectOne(LATEST_URL).flush({ success: true, data: latest({ pendingRelocks: 3 }), meta });
    await tick(fixture);
    expect(el('[data-testid="reopen-relock-status"]')?.textContent).toContain('3 of 80 still waiting for Reporting');

    await tick(fixture, REOPEN_POLL_MS - 1);
    http.expectNone(LATEST_URL);
    await tick(fixture, 1);
    http.expectOne(LATEST_URL).flush({
      success: true,
      data: latest({
        pendingRelocks: 0,
        settledCounts: { relocked: 78, notRelocked: 2, relockSuperseded: 0 },
        notRelocked: [
          { resultCode: 4410, reason: 'Result is not in the current phase' },
          { resultCode: 4512, reason: 'Result is locked by another process' },
        ],
      }),
      meta,
    });
    await tick(fixture);

    expect(el('[data-testid="reopen-relock-status"]')?.textContent).toContain('78 locked again');
    expect(el('[data-testid="reopen-relock-status"]')?.textContent).toContain('2 not locked again');
    const rows = [...document.querySelectorAll('[data-testid="reopen-not-relocked"] li')].map((l) => l.textContent?.replace(/\s+/g, ' ').trim());
    expect(rows).toEqual(['Result 4410: Result is not in the current phase', 'Result 4512: Result is locked by another process']);

    await tick(fixture, REOPEN_POLL_MS * 3);
    http.expectNone(LATEST_URL);
  });

  // The server sends reason codes, or none (`ReopenSummary.notRelocked`, `reason: string | null`): the list reads in words.
  it('reads the reason codes of the results not locked again in words, and says so when Reporting gave none', async () => {
    const fixture = await openWith();
    await saved(fixture, COUNTS);
    http.expectOne(LATEST_URL).flush({
      success: true,
      data: latest({
        pendingRelocks: 0,
        settledCounts: { relocked: 76, notRelocked: 4, relockSuperseded: 0 },
        notRelocked: [
          { resultCode: 4410, reason: 'qaed_in_reporting' },
          { resultCode: 4512, reason: 'other_phase' },
          { resultCode: 4600, reason: null },
          { resultCode: 4701, reason: 'Result is locked by another process' },
        ],
      }),
      meta,
    });
    await tick(fixture);

    const rows = [...document.querySelectorAll('[data-testid="reopen-not-relocked"] li')].map((l) => l.textContent?.replace(/\s+/g, ' ').trim());
    expect(rows).toEqual([
      'Result 4410: Already Quality Assessed in Reporting',
      'Result 4512: Other phase',
      'Result 4600: Reporting gave no reason',
      'Result 4701: Result is locked by another process',
    ]);
  });

  it('stops polling after 15 minutes and says Reporting has not answered yet', async () => {
    const fixture = await openWith();
    await saved(fixture, COUNTS);
    http.expectOne(LATEST_URL).flush({ success: true, data: latest({ pendingRelocks: 5 }), meta });
    await tick(fixture);

    let polls = 1;
    for (let i = 0; i < REOPEN_POLL_MAX_MS / REOPEN_POLL_MS + 5; i++) {
      await tick(fixture, REOPEN_POLL_MS);
      const reqs = http.match(LATEST_URL);
      for (const r of reqs) r.flush({ success: true, data: latest({ pendingRelocks: 5 }), meta });
      polls += reqs.length;
    }
    await tick(fixture);

    expect(polls).toBeLessThanOrEqual(REOPEN_POLL_MAX_MS / REOPEN_POLL_MS + 1);
    expect(polls).toBeGreaterThanOrEqual(REOPEN_POLL_MAX_MS / REOPEN_POLL_MS);
    expect(el('[data-testid="reopen-relock-status"]')?.textContent).toContain("Reporting hasn't answered 5 yet");
  });

  it('closing the dialog stops the polling', async () => {
    const fixture = await openWith();
    await saved(fixture, COUNTS);
    http.expectOne(LATEST_URL).flush({ success: true, data: latest({ pendingRelocks: 3 }), meta });
    await tick(fixture);

    button('Done')!.click();
    await tick(fixture);
    expect(fixture.componentInstance.open()).toBe(false);
    await tick(fixture, REOPEN_POLL_MS * 4);
    http.expectNone(LATEST_URL);
  });

  it('nothing was released: no polling, and it says nothing has to be locked again', async () => {
    const fixture = await openWith();
    await saved(fixture, { ...COUNTS, relockQueued: 0 });
    http.expectNone(LATEST_URL);
    expect(el('[data-testid="reopen-relock-status"]')?.textContent).toContain('nothing has to be locked again');
  });
});

describe('StepReopenDialog — summary of the latest reopen (FR-8, until the next close)', () => {
  it('opens on the latest reopen without a form, and polls it while re-locks are pending', async () => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.mode.set('summary');
    await settle(fixture);
    http.expectNone(PREVIEW_URL);
    http.expectOne(LATEST_URL).flush({ success: true, data: latest({ pendingRelocks: 0, settledCounts: { relocked: 80, notRelocked: 0, relockSuperseded: 0 } }), meta });
    await settle(fixture);

    expect(el('#reopen-closes-day')).toBeNull();
    expect(button('Reopen step 1')).toBeUndefined();
    expect(el('[data-testid="reopen-relock-status"]')?.textContent).toContain('80 locked again');
  });
});

// @akili-spec changes/reopen-step-one (T-12: reopen while step 2 is in progress, refused once a program responded)
describe('StepReopenDialog — step 2 already open (T-12)', () => {
  /** Step 2 opened on 13 Dec (Rome "now" is 14 Dec 15:00) and no program has answered yet. */
  const STEP_TWO_OPEN: Timeline = {
    ...TIMELINE,
    steps: [
      TIMELINE.steps[0],
      { ...TIMELINE.steps[1], start: '13 Dec 2026', startTime: '00:00', state: 'in_progress' },
      TIMELINE.steps[2],
    ],
  };

  async function openStepTwoOpen(p: ReopenPreview = preview()): Promise<ComponentFixture<Host>> {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.timeline.set(STEP_TWO_OPEN);
    await settle(fixture);
    http.expectOne(PREVIEW_URL).flush({ success: true, data: p, meta });
    await settle(fixture);
    return fixture;
  }

  it('says step 2 goes back to Upcoming and always sends its new opening', async () => {
    const fixture = await openStepTwoOpen();
    expect(el('[data-testid="reopen-step2-back"]')?.textContent).toContain('Step 2 is open now');
    expect(el('[data-testid="reopen-step2-back"]')?.textContent).toContain('Upcoming');

    await closeOn(fixture, '16 Dec 2026');
    button('Reopen step 1')!.click();
    await settle(fixture);
    expect(expectReopen().request.body).toEqual({ version: 6, closesAt: '2026-12-16T23:59', step2OpensAt: '2026-12-17T00:00' });
  });

  it('no Upcoming notice while step 2 has not opened', async () => {
    await openWith();
    expect(el('[data-testid="reopen-step2-back"]')).toBeNull();
  });

  it('a program already responded: no button, and the reason in words', async () => {
    await openStepTwoOpen(preview({ eligible: false, reason: 'REOPEN_PROGRAMS_RESPONDED' }));
    expect(button('Reopen step 1')).toBeUndefined();
    expect(el('[data-testid="reopen-not-eligible"]')?.textContent).toContain('A science program has already responded on this timeline');
  });

  it('a program answered before the confirm: says so in place and re-reads the preview (409)', async () => {
    const fixture = await openStepTwoOpen();
    await closeOn(fixture, '16 Dec 2026');
    button('Reopen step 1')!.click();
    await settle(fixture);
    expectReopen().flush(
      { success: false, error: { status: 409, code: 'REOPEN_PROGRAMS_RESPONDED', message: 'A program responded.' }, meta },
      { status: 409, statusText: 'Conflict' },
    );
    await settle(fixture);

    expect(el('[data-testid="reopen-save-error"]')?.textContent).toContain('A science program responded before you confirmed');
    http.expectOne(PREVIEW_URL);
  });
});
