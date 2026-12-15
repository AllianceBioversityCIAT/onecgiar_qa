import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { APP_CONFIG } from '../../../core/config/app-config';
import { OFFICIAL_TIMELINE, TIMELINES } from './cycle.mock';
import { CycleStep, Timeline } from './cycle.mock';
import { StepClearEvent, StepDrawer, StepRequest, StepSaveEvent } from './step-drawer';
import type { TimelineSaveFeedback } from './timeline-drawer';

const SUB = TIMELINES.find((t) => t.id !== OFFICIAL_TIMELINE.id)!;

@Component({
  imports: [StepDrawer],
  template: `<qa-cycle-step-drawer [(open)]="open" [request]="request()" [live]="live()" [loadable]="loadable()" [feedback]="feedback()" (saveStep)="sent.push($event)" (loadIntoStep)="loads = loads + 1" (clearLater)="cleared.push($event)" (reopened)="reopened = reopened + 1" />`,
})
class Host {
  readonly live = signal(true);
  reopened = 0;
  readonly open = signal(true);
  readonly request = signal<StepRequest>({ timeline: SUB, isOfficial: false, index: 0 });
  readonly sent: StepSaveEvent[] = [];
  readonly cleared: StepClearEvent[] = [];
  readonly loadable = signal(false);
  readonly feedback = signal<TimelineSaveFeedback | null>(null);
  loads = 0;
}

const API = 'https://api.test/api/v1';

// Every spec reads the API through the testing backend: a closed step 1 asks whether it can be reopened.
beforeEach(() => {
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: APP_CONFIG, useValue: { name: 'test', apiBaseUrl: API, ssoCallbackPath: '/auth/callback' } },
    ],
  });
});

const nameInput = () => document.querySelector<HTMLInputElement>('#cycle-step-name')!;
const nameError = () => document.querySelector('#cycle-step-name-err')?.textContent?.trim() ?? '';

async function settle(fixture: ComponentFixture<Host>): Promise<void> {
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
}

const field = (selector: string) => document.querySelector<HTMLInputElement>(selector)!;

async function type(fixture: ComponentFixture<Host>, input: HTMLInputElement, value: string): Promise<void> {
  input.value = value;
  input.dispatchEvent(new Event('input'));
  input.dispatchEvent(new Event('blur'));
  await settle(fixture);
}

describe('StepDrawer', () => {
  it('"Load results into this step" waits while the step has unsaved edits, so nothing typed is lost (N-1)', async () => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.loadable.set(true);
    // A step with nothing loaded yet, so the footer offers the load.
    fixture.componentInstance.request.set({ timeline: { ...SUB, steps: SUB.steps.map((p, i) => (i === 0 ? { ...p, ran: '' } : p)) }, isOfficial: false, index: 0 });
    await settle(fixture);
    const loadBtn = () => [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === 'Load results into this step')!;
    expect(loadBtn().disabled).toBe(false);

    await type(fixture, nameInput(), 'Renamed step');

    expect(loadBtn().disabled).toBe(true);
    expect(document.body.textContent).toContain('Save or cancel your changes to load results.');
    loadBtn().click();
    await settle(fixture);
    expect(fixture.componentInstance.loads).toBe(0);
    expect(fixture.componentInstance.open()).toBe(true);
  });

  it('opens another step without the name error left over from the previous one', async () => {
    const fixture = TestBed.createComponent(Host);
    await settle(fixture);

    const input = nameInput();
    input.value = '';
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new Event('blur'));
    await settle(fixture);
    expect(nameError()).toBe('Enter a name for the step.');

    fixture.componentInstance.request.set({ timeline: SUB, isOfficial: false, index: null });
    await settle(fixture);

    expect(nameError()).toBe('');
  });

  it('tabbing through an empty new step shows no error until a field is changed or a save is tried (UX-6)', async () => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.request.set({ timeline: SUB, isOfficial: false, index: null });
    await settle(fixture);
    const opens = field('input[aria-labelledby="cycle-step-opens"]');
    const opensError = () => document.querySelector('#cycle-step-opens-err')?.textContent?.trim() ?? '';
    opens.value = '';
    opens.dispatchEvent(new Event('input'));
    await settle(fixture);

    for (const input of [nameInput(), field('input[aria-labelledby="cycle-step-closes"]')]) {
      input.dispatchEvent(new Event('focus'));
      input.dispatchEvent(new Event('blur'));
    }
    await settle(fixture);
    expect(nameError()).toBe('');
    expect(opensError()).toBe('');

    [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === 'Add step')!.click();
    await settle(fixture);
    expect(nameError()).toBe('Enter a name for the step.');
    expect(opensError()).not.toBe('');
    expect(fixture.componentInstance.sent).toEqual([]);
  });

  it('a new step sends the Rome times typed next to its dates, tidied to HH:mm (P2-4021)', async () => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.request.set({ timeline: SUB, isOfficial: false, index: null });
    await settle(fixture);

    const opensTime = field('input[aria-label="Opening time, 24-hour, Rome"]');
    const closesTime = field('input[aria-label="Closing time, 24-hour, Rome"]');
    expect([opensTime.value, closesTime.value]).toEqual(['00:00', '23:59']);

    await type(fixture, nameInput(), 'Late programs');
    await type(fixture, field('input[aria-labelledby="cycle-step-opens"]'), '12 Nov 2030');
    await type(fixture, opensTime, '930');
    await type(fixture, field('input[aria-labelledby="cycle-step-closes"]'), '12 Nov 2030');
    await type(fixture, closesTime, '17:30');
    expect(opensTime.value).toBe('09:30');
    expect(document.body.textContent).toContain('Rome time (CET), 24-hour clock');

    [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === 'Add step')!.click();
    await settle(fixture);

    expect(fixture.componentInstance.sent.map((e) => [e.step.start, e.step.startTime, e.step.end, e.step.endTime])).toEqual([
      ['12 Nov 2030', '09:30', '12 Nov 2030', '17:30'],
    ]);
  });

  it('flags a time that is not a 24-hour time', async () => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.request.set({ timeline: SUB, isOfficial: false, index: null });
    await settle(fixture);

    await type(fixture, field('input[aria-labelledby="cycle-step-opens"]'), '12 Nov 2030');
    await type(fixture, field('input[aria-labelledby="cycle-step-closes"]'), '13 Nov 2030');
    await type(fixture, field('input[aria-label="Closing time, 24-hour, Rome"]'), '5pm');

    expect(document.querySelector('#cycle-step-opens-err')?.textContent?.trim()).toBe('Enter a closing time, for example 17:30.');
    // Only the field that is wrong is outlined.
    const outlined = ['input[aria-labelledby="cycle-step-opens"]', 'input[aria-label="Opening time, 24-hour, Rome"]', 'input[aria-labelledby="cycle-step-closes"]', 'input[aria-label="Closing time, 24-hour, Rome"]'].map(
      (sel) => field(sel).getAttribute('data-error'),
    );
    expect(outlined).toEqual(['false', 'false', 'false', 'true']);
  });

  describe('a closed step (P2-4080)', () => {
    // The API locks a closed step's dates only (LOCKED on opensAt / closesAt); its name can still change.
    const CLOSED = { ...SUB, steps: SUB.steps.map((p, i) => (i === 0 ? { ...p, state: 'closed' as const } : p)) };
    const button = (text: string) => [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === text);

    async function openClosed(): Promise<ComponentFixture<Host>> {
      const fixture = TestBed.createComponent(Host);
      fixture.componentInstance.request.set({ timeline: CLOSED, isOfficial: false, index: 0 });
      await settle(fixture);
      return fixture;
    }

    it('keeps its dates as text and saves a new name', async () => {
      const fixture = await openClosed();
      // F-060: the locked dates say why they are locked.
      expect(document.querySelector('[data-testid="cycle-step-locked"]')?.textContent).toContain('Its finished results went to Reporting then, so its dates can no longer be moved');
      expect(document.querySelector('input[aria-labelledby="cycle-step-opens"]')).toBeNull();
      expect(button('Save step')).toBeDefined();

      await type(fixture, nameInput(), 'Assessors review (renamed)');
      button('Save step')!.click();
      await settle(fixture);

      const first = CLOSED.steps[0];
      expect(fixture.componentInstance.sent.map((e) => [e.index, e.step.name, e.step.start, e.step.end])).toEqual([[0, 'Assessors review (renamed)', first.start, first.end]]);
    });

    it('is not stopped by its stored dates, which it cannot edit and does not send', async () => {
      const fixture = TestBed.createComponent(Host);
      // Stored as closing after the next step opens: the date rule would flag it on a step that can still move.
      const clash = { ...CLOSED, steps: CLOSED.steps.map((p, i) => (i === 0 ? { ...p, end: CLOSED.steps[1].start, endTime: '23:59' } : i === 1 ? { ...p, startTime: '00:00' } : p)) };
      fixture.componentInstance.request.set({ timeline: clash, isOfficial: false, index: 0 });
      await settle(fixture);

      await type(fixture, nameInput(), 'Renamed');
      button('Save step')!.click();
      await settle(fixture);

      expect(fixture.componentInstance.sent.map((e) => e.step.name)).toEqual(['Renamed']);
    });

    it('with no extended access shows and sends none, never the sample people', async () => {
      const fixture = await openClosed();
      expect(document.body.textContent).not.toContain('SP05');
      expect(document.body.textContent).not.toContain('SP09');

      await type(fixture, nameInput(), 'Renamed step');
      button('Save step')!.click();
      await settle(fixture);

      expect(fixture.componentInstance.sent.map((e) => e.step.access)).toEqual([[]]);
    });

    it('does not send an empty name', async () => {
      const fixture = await openClosed();
      await type(fixture, nameInput(), '   ');
      button('Save step')!.click();
      await settle(fixture);

      expect(nameError()).toBe('Enter a name for the step.');
      expect(fixture.componentInstance.sent).toEqual([]);
    });

    it('shows what the server answered when the save is refused', async () => {
      const fixture = await openClosed();
      fixture.componentInstance.feedback.set({ message: 'Someone else changed this timeline. We reloaded it: review it and make your change again.', fields: [] });
      await settle(fixture);

      expect(document.querySelector('[role="alert"]')?.textContent?.trim()).toBe('Someone else changed this timeline. We reloaded it: review it and make your change again.');
    });
  });
});

describe('StepDrawer — step times with the shared time picker (same field as the timeline editor)', () => {
  const clock = (label: string) => document.querySelector<HTMLButtonElement>(`qa-time-picker button[aria-label="${label}, choose"]`);
  const option = (part: 'hour' | 'minute', text: string) =>
    [...document.querySelectorAll<HTMLElement>(`[data-testid="qa-time-picker-${part}s"] [role="option"]`)].find((o) => o.textContent?.trim() === text)!;
  const settleLong = async (fixture: ComponentFixture<Host>) => {
    await settle(fixture);
    await new Promise((r) => setTimeout(r, 30));
    await settle(fixture);
  };
  const newStep = async () => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.request.set({ timeline: SUB, isOfficial: false, index: null });
    await settle(fixture);
    return fixture;
  };

  it('both time fields sit inside a qa-time-picker with a clock button named after the field', async () => {
    await newStep();
    for (const label of ['Opening time, 24-hour, Rome', 'Closing time, 24-hour, Rome']) {
      const input = field(`input[aria-label="${label}"]`);
      expect(input.hasAttribute('qaTimeMask') || input.getAttribute('maxlength') === '5', label).toBe(true);
      expect(clock(label), label).not.toBeNull();
      expect(input.closest('qa-time-picker'), label).toBe(clock(label)!.closest('qa-time-picker'));
    }
  });

  it('picking the closing time fills the field and keeps the F-060 deadline notice wired to it', async () => {
    const fixture = await newStep();
    await type(fixture, field('input[aria-labelledby="cycle-step-closes"]'), '15 Dec 2030');

    clock('Closing time, 24-hour, Rome')!.click();
    await settleLong(fixture);
    option('hour', '17').click();
    await settleLong(fixture);
    option('minute', '30').click();
    await settleLong(fixture);

    const closesTime = field('input[aria-label="Closing time, 24-hour, Rome"]');
    expect(closesTime.value).toBe('17:30');
    expect(document.querySelector('[data-testid="qa-time-picker-minutes"]')).toBeNull();
    expect(closesTime.getAttribute('aria-describedby') ?? '').toContain('cycle-step-deadline');
    expect(document.getElementById('cycle-step-deadline')).not.toBeNull();
  });
});

describe('StepDrawer — a closing that runs into the next step (Ángel, 11-Dec)', () => {
  const step = (name: string, start: string, end: string, state: CycleStep['state']): CycleStep => ({ name, audience: 'Assessors', start, end, startTime: '00:00', endTime: '23:59', batch: name === 'One', ran: '', state });
  /** Step 1 running, steps 2–4 not open yet (unless `states` says otherwise). */
  const timeline = (states: CycleStep['state'][] = ['in_progress', 'upcoming', 'upcoming', 'upcoming']): Timeline => ({
    ...SUB,
    steps: [
      step('One', '01 Dec 2030', '14 Dec 2030', states[0]),
      step('Two', '15 Dec 2030', '20 Dec 2030', states[1]),
      step('Three', '21 Dec 2030', '24 Dec 2030', states[2]),
      step('Four', '26 Dec 2030', '30 Dec 2030', states[3]),
    ],
  });
  const closes = () => field('input[aria-labelledby="cycle-step-closes"]');
  const panel = () => document.querySelector<HTMLElement>('[data-testid="cycle-step-collision"]');
  const button = (text: string) => [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === text);
  const collide = async (states?: CycleStep['state'][]) => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.request.set({ timeline: timeline(states), isOfficial: false, index: 0 });
    await settle(fixture);
    await type(fixture, closes(), '15 Dec 2030');
    return fixture;
  };

  it('says which step it runs into, when that step opens (CET) and the latest valid closing, in a live region', async () => {
    await collide();
    const p = panel()!;
    expect(p).not.toBeNull();
    expect(p.textContent).toContain('Step 1 closes on or after step 2 opens (15 Dec 2030, 00:00 CET).');
    expect(p.textContent).toContain('Latest valid closing: 14 Dec 2030, 23:59 CET.');
    expect(p.closest('[aria-live="polite"]')).not.toBeNull();
    expect(closes().getAttribute('data-error')).toBe('true');
    expect(closes().getAttribute('aria-describedby') ?? '').toContain(p.id);
  });

  it('while the closing is invalid the F-060 notice is not shown as the plan', async () => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.request.set({ timeline: timeline(), isOfficial: false, index: 0 });
    await settle(fixture);
    expect(document.getElementById('cycle-step-deadline')).not.toBeNull();
    await type(fixture, closes(), '15 Dec 2030');
    expect(document.getElementById('cycle-step-deadline')).toBeNull();
    expect(closes().getAttribute('aria-describedby') ?? '').not.toContain('cycle-step-deadline');
    await type(fixture, closes(), '14 Dec 2030');
    expect(panel()).toBeNull();
    expect(document.getElementById('cycle-step-deadline')).not.toBeNull();
  });

  it('"Clear step 2 dates" hands the step and only step 2 over to the timeline editor, saving nothing', async () => {
    const fixture = await collide();
    button('Clear step 2 dates')!.click();
    await settle(fixture);
    const [e] = fixture.componentInstance.cleared;
    expect(e).toEqual({ timelineId: SUB.id, isOfficial: false, step: 0, clear: [1], row: { name: 'One', start: '01 Dec 2030', end: '15 Dec 2030', startTime: '00:00', endTime: '23:59' } });
    expect(fixture.componentInstance.sent).toEqual([]);
    expect(fixture.componentInstance.open()).toBe(false);
  });

  it('"Clear dates of steps 2–4" clears every following step that has not opened', async () => {
    const fixture = await collide();
    button('Clear dates of steps 2–4')!.click();
    await settle(fixture);
    expect(fixture.componentInstance.cleared.map((e) => e.clear)).toEqual([[1, 2, 3]]);
    expect(fixture.componentInstance.sent).toEqual([]);
  });

  it('a following step that already opened stops the range (it is never cleared)', async () => {
    await collide(['in_progress', 'upcoming', 'in_progress', 'upcoming']);
    expect(button('Clear step 2 dates')).toBeDefined();
    expect([...document.querySelectorAll('button')].some((b) => /^Clear dates of steps/.test(b.textContent?.trim() ?? ''))).toBe(false);
  });

  it('when the next step already opened, no clear action: it says why and what to do', async () => {
    const fixture = await collide(['in_progress', 'in_progress', 'upcoming', 'upcoming']);
    expect(button('Clear step 2 dates')).toBeUndefined();
    expect(panel()!.textContent).toContain("Step 2 already opened, so its dates can't be cleared. Close step 1 by the latest valid closing.");
    expect(fixture.componentInstance.cleared).toEqual([]);
  });

  it('the collision also offers to move the later steps with the closing (MG via Ángel, 11-Dec), handing it over', async () => {
    const fixture = await collide();
    expect(panel()!.textContent).toContain('Or move the later steps with this closing, or clear their dates');
    button('Move steps 2–4 too (+1 day)')!.click();
    await settle(fixture);
    const [e] = fixture.componentInstance.cleared;
    expect(e).toEqual({
      timelineId: SUB.id,
      isOfficial: false,
      step: 0,
      clear: [],
      shift: { rows: [1, 2, 3], minutes: 1440 },
      row: { name: 'One', start: '01 Dec 2030', end: '15 Dec 2030', startTime: '00:00', endTime: '23:59' },
    });
    expect(fixture.componentInstance.sent).toEqual([]);
    expect(fixture.componentInstance.open()).toBe(false);
  });

  it('a closing moved without a collision offers the move too (earlier moves earlier); back to the saved one, no offer', async () => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.request.set({ timeline: timeline(), isOfficial: false, index: 0 });
    await settle(fixture);
    expect(document.querySelector('[data-testid="cycle-step-shift-offer"]')).toBeNull();
    await type(fixture, closes(), '12 Dec 2030');
    const offer = document.querySelector<HTMLElement>('[data-testid="cycle-step-shift-offer"]')!;
    expect(offer.textContent).toContain('Step 1 now closes 2 days earlier. Move steps 2–4 by the same amount, keeping their lengths?');
    button('Move steps 2–4 too (−2 days)')!.click();
    await settle(fixture);
    expect(fixture.componentInstance.cleared.map((e) => e.shift)).toEqual([{ rows: [1, 2, 3], minutes: -2880 }]);
    expect(fixture.componentInstance.sent).toEqual([]);
  });

  it('only steps that have not opened move: an opened next step means no move offer', async () => {
    await collide(['in_progress', 'in_progress', 'upcoming', 'upcoming']);
    expect(document.querySelector('[data-testid="cycle-step-shift"]')).toBeNull();
  });
});

// @akili-spec changes/reopen-step-one (T-9: FR-1 Mistaken close / Step 2 already open; design § 8)
describe('StepDrawer — "Reopen step 1" on a closed step 1 only', () => {
  const meta = { requestId: 'r', timestamp: 't' };
  const PREVIEW = `${API}/timelines/58/steps/1/reopen-preview`;
  const LATEST = `${API}/timelines/58/reopens/latest`;
  const counts = { back: 120, notFinished: 10, cancelled: 30, relockQueued: 80, keptQaed: 0, activeElsewhere: 0 };
  const LIVE: Timeline = {
    ...SUB,
    apiId: 58,
    version: 4,
    steps: SUB.steps.map((p, i) => ({ ...p, state: i === 0 ? ('closed' as const) : ('upcoming' as const) })),
  };
  const action = () => [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === 'Reopen step 1');
  let http: HttpTestingController;

  /** Renders without waiting for stability: a pending resource read keeps the app unstable until it is flushed. */
  async function render(fixture: ComponentFixture<Host>): Promise<void> {
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r));
    fixture.detectChanges();
  }

  async function openStep(timeline: Timeline, index: number): Promise<ComponentFixture<Host>> {
    http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.request.set({ timeline, isOfficial: false, index });
    await render(fixture);
    return fixture;
  }

  it('eligible: offers "Reopen step 1" next to the locked dates, and it opens the reopen dialog', async () => {
    const fixture = await openStep(LIVE, 0);
    http.expectOne(PREVIEW).flush({ success: true, data: { eligible: true, counts, timelineVersion: 4 }, meta });
    await settle(fixture);

    expect(action()).toBeDefined();
    action()!.click();
    await settle(fixture);
    expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain('Reopen step 1');
    // The dialog reads its own, fresh preview.
    http.expectOne(PREVIEW);
  });

  // @akili-spec changes/reopen-step-one (T-12: step 2 open, no program response yet)
  it('eligible with step 2 open: says no program has responded yet and that step 2 goes back to Upcoming', async () => {
    const stepTwoOpen = { ...LIVE, steps: LIVE.steps.map((p, i) => ({ ...p, state: i === 0 ? ('closed' as const) : i === 1 ? ('in_progress' as const) : ('upcoming' as const) })) };
    const fixture = await openStep(stepTwoOpen, 0);
    http.expectOne(PREVIEW).flush({ success: true, data: { eligible: true, counts, timelineVersion: 4 }, meta });
    await settle(fixture);

    expect(action()).toBeDefined();
    const line = document.querySelector('[data-testid="cycle-step-reopen"]')?.textContent ?? '';
    expect(line).toContain('no science program has responded yet');
    expect(line).toContain('Upcoming');
    expect(line).not.toContain("hasn't opened yet");
  });

  it('a program already responded: no action, and the reason in words', async () => {
    const fixture = await openStep(LIVE, 0);
    http.expectOne(PREVIEW).flush({ success: true, data: { eligible: false, reason: 'REOPEN_PROGRAMS_RESPONDED', counts, timelineVersion: 4 }, meta });
    await settle(fixture);

    expect(action()).toBeUndefined();
    expect(document.querySelector('[data-testid="cycle-step-reopen-reason"]')?.textContent).toContain('A science program has already responded on this timeline');
  });

  it('not eligible: no action, and the reason where the dates are locked', async () => {
    const fixture = await openStep(LIVE, 0);
    http.expectOne(PREVIEW).flush({ success: true, data: { eligible: false, reason: 'REOPEN_STEP_TWO_STARTED', counts, timelineVersion: 4 }, meta });
    await settle(fixture);

    expect(action()).toBeUndefined();
    expect(document.querySelector('[data-testid="cycle-step-reopen-reason"]')?.textContent).toContain('Step 2 has closed, or a later step has started');
  });

  it('while the check runs there is no action yet', async () => {
    await openStep(LIVE, 0);
    expect(action()).toBeUndefined();
    http.expectOne(PREVIEW);
  });

  it('a closed step 2 asks nothing and offers nothing', async () => {
    const twoClosed = { ...LIVE, steps: LIVE.steps.map((p, i) => ({ ...p, state: i <= 1 ? ('closed' as const) : ('upcoming' as const) })) };
    await openStep(twoClosed, 1);
    http.expectNone(PREVIEW);
    expect(action()).toBeUndefined();
  });

  it('a step 1 still in progress asks no preview and offers no reopen', async () => {
    const open = { ...LIVE, steps: LIVE.steps.map((p, i) => ({ ...p, state: i === 0 ? ('in_progress' as const) : ('upcoming' as const) })) };
    await openStep(open, 0);
    http.expectNone(PREVIEW);
    http.match(LATEST);
    expect(action()).toBeUndefined();
  });

  it('mock data (no API) asks nothing', async () => {
    http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.live.set(false);
    fixture.componentInstance.request.set({ timeline: { ...LIVE, apiId: undefined }, isOfficial: false, index: 0 });
    await settle(fixture);
    http.expectNone(PREVIEW);
    expect(action()).toBeUndefined();
  });

  it('a step 1 reopened before shows the latest reopen until the next close, with its summary (FR-8)', async () => {
    const open = { ...LIVE, steps: LIVE.steps.map((p, i) => ({ ...p, state: i === 0 ? ('in_progress' as const) : ('upcoming' as const) })) };
    const fixture = await openStep(open, 0);
    http.expectOne(LATEST).flush({
      success: true,
      data: { reopenId: 7, createdAt: '2026-12-14T14:00:00.000Z', counts, settledCounts: { relocked: 78, notRelocked: 2, relockSuperseded: 0 }, pendingRelocks: 0, notRelocked: [{ resultCode: 4410, reason: 'Not in the phase' }, { resultCode: 4512, reason: 'Locked' }] },
      meta,
    });
    await settle(fixture);

    const card = document.querySelector('[data-testid="cycle-step-last-reopen"]');
    expect(card?.textContent).toContain('Step 1 was reopened on 14 Dec 2026, 15:00 CET');
    expect(card?.textContent).toContain('2 not locked again');
    [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === 'View reopen summary')!.click();
    await settle(fixture);
    expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain('Step 1 reopened');
  });
});
