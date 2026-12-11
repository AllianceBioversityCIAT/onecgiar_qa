import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { RomeClock } from '../../../core/domain/rome-clock';
import { CORRECTION_AUDIENCE, Timeline } from './cycle.mock';
import { StepDrawer, StepRequest, StepSaveEvent } from './step-drawer';
import { VIEWER_TIME_ZONE } from './step-deadline';
import { TimelineDrawer, TimelineRequest, TimelineSaveEvent, TimelineSaveFeedback } from './timeline-drawer';

// F-060: before saving, the dates editors say when a step closes on the admin's clock and what follows; a new
// closing moment under a day away asks first. Rome now: Fri 11 Dec 2026, 21:59 (CET). Admin in Bogotá (Rome - 6 h).
const ROME_NOW = '2026-12-11T21:59';

/** Step 1 closed, step 2 running until 20 Dec 23:59, step 3 upcoming. */
const LIVE: Timeline = {
  id: 'official',
  apiId: 7,
  version: 3,
  name: 'Main batch',
  kind: 'Official',
  status: 'Live',
  results: null,
  programs: [],
  types: [],
  steps: [
    { name: 'QA open for assessors', audience: 'Assessors', audienceKey: 'assessors', start: '01 Dec 2026', end: '05 Dec 2026', startTime: '00:00', endTime: '23:59', batch: true, ran: '', state: 'closed', round: 1 },
    { name: 'Programs correct', audience: CORRECTION_AUDIENCE, audienceKey: 'programs', start: '06 Dec 2026', end: '20 Dec 2026', startTime: '00:00', endTime: '23:59', batch: false, ran: '', state: 'in_progress', round: 1 },
    { name: 'Lead assessor review', audience: 'Lead assessor', audienceKey: 'lead_assessors', start: '21 Dec 2026', end: '30 Dec 2026', startTime: '00:00', endTime: '23:59', batch: true, ran: '', state: 'upcoming', round: 2 },
  ],
};

/** Same timeline, its running step closing in 1 h 31 min (11 Dec 23:30). */
const CLOSING_SOON: Timeline = { ...LIVE, steps: LIVE.steps.map((p, i) => (i === 1 ? { ...p, end: '11 Dec 2026', endTime: '23:30' } : p)) };

function provideClock(): void {
  TestBed.configureTestingModule({
    providers: [
      { provide: RomeClock, useValue: { minute: signal(ROME_NOW), tick: () => undefined } },
      { provide: VIEWER_TIME_ZONE, useValue: 'America/Bogota' },
    ],
  });
}

async function settle<T>(fixture: ComponentFixture<T>): Promise<void> {
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
}

async function type<T>(fixture: ComponentFixture<T>, input: HTMLInputElement, value: string): Promise<void> {
  input.value = value;
  input.dispatchEvent(new Event('input'));
  input.dispatchEvent(new Event('blur'));
  await settle(fixture);
}

const button = (text: string) => [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === text);
const confirmDialog = () => document.querySelector<HTMLElement>('[role="alertdialog"]');
const text = (e: Element | null | undefined) => e?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
/** The lines of a block, joined as a reader hears them (Angular drops the whitespace between elements). */
const lines = (e: Element | null | undefined, selector: string) => [...(e?.querySelectorAll(selector) ?? [])].map(text).join(' ');
const confirmSteps = () => [...document.querySelectorAll('[data-testid="cycle-deadline-confirm-step"]')].map((e) => lines(e, ':scope > span'));
const notices = () => [...document.querySelectorAll<HTMLElement>('[data-testid="cycle-step-deadline"]')];
const noticeText = (e: Element | null | undefined) => lines(e, 'p');
const headings = () => [...document.querySelectorAll('h2')].map(text);

@Component({
  imports: [StepDrawer],
  template: `<qa-cycle-step-drawer [(open)]="open" [request]="request()" [live]="true" [saving]="saving()" [feedback]="feedback()" (saveStep)="sent.push($event)" />`,
})
class StepHost {
  readonly open = signal(true);
  readonly request = signal<StepRequest>({ timeline: LIVE, isOfficial: true, index: 1 });
  readonly saving = signal(false);
  readonly feedback = signal<TimelineSaveFeedback | null>(null);
  readonly sent: StepSaveEvent[] = [];
}

describe('F-060 · step drawer: when the step closes', () => {
  beforeEach(provideClock);

  const closes = () => document.querySelector<HTMLInputElement>('input[aria-labelledby="cycle-step-closes"]')!;
  const closesTime = () => document.querySelector<HTMLInputElement>('input[aria-label="Closing time, 24-hour, Rome"]')!;

  async function open(request: StepRequest = { timeline: LIVE, isOfficial: true, index: 1 }): Promise<ComponentFixture<StepHost>> {
    const fixture = TestBed.createComponent(StepHost);
    fixture.componentInstance.request.set(request);
    await settle(fixture);
    return fixture;
  }

  it('says the closing moment on the admin clock, with its zone, how far it is and what happens then', async () => {
    await open();
    const [notice] = notices();
    expect(notice.getAttribute('data-level')).toBe('later');
    expect(noticeText(notice)).toBe(
      'Closes in 9 days ' +
        'Sun 20 Dec 2026, 17:59 your time (Bogota, GMT-5) ' +
        'Sun 20 Dec 2026, 23:59 CET in Rome, the time set above ' +
        'Then the step closes: its finished results go to Reporting and its dates can no longer be moved.',
    );
    // Screen readers hear it from the closing inputs, without a live region chattering on every key.
    expect(notice.id).toBe('cycle-step-deadline');
    expect(notice.getAttribute('role')).toBeNull();
    expect(closes().getAttribute('aria-describedby')).toBe('cycle-step-deadline');
    expect(closesTime().getAttribute('aria-describedby')).toBe('cycle-step-deadline');
  });

  it('a new close under a day away turns amber and asks before saving; the dialog keeps the in-progress note', async () => {
    const fixture = await open();
    await type(fixture, closes(), '11 Dec 2026');

    expect(notices()[0].getAttribute('data-level')).toBe('soon');
    expect(noticeText(notices()[0])).toContain('Closes in 2 hours Today, Fri 11 Dec 2026, 17:59 your time (Bogota, GMT-5)');

    button('Save step')!.click();
    await settle(fixture);

    expect(fixture.componentInstance.sent).toEqual([]);
    const dialog = confirmDialog()!;
    expect(dialog).not.toBeNull();
    expect(text(dialog.querySelector('h2'))).toBe('Step 2 closes in 2 hours');
    // The description asks to check; the moment itself is said once, in the step's card (not twice).
    expect(text(document.getElementById(dialog.getAttribute('aria-describedby')!))).toBe('Check this closing time before you save.');
    // One step: the title already says which and when, so its card holds only the moment on both clocks.
    expect(confirmSteps()).toEqual(['Today, Fri 11 Dec 2026, 17:59 your time (Bogota, GMT-5) Fri 11 Dec 2026, 23:59 CET in Rome']);
    expect(text(dialog)).toContain('its finished results go to Reporting and its dates can no longer be moved');
    expect(text(dialog)).toContain('Programs are correcting their results in this step right now.');
    // Only one question: the in-progress pop-up does not stack on top.
    expect(headings()).not.toContain('Change a step in progress?');
  });

  it('the focus lands on the safe action', async () => {
    const fixture = await open();
    await type(fixture, closes(), '11 Dec 2026');
    button('Save step')!.click();
    await settle(fixture);
    await new Promise((r) => setTimeout(r, 0));
    expect(document.activeElement?.textContent?.trim()).toBe('Change the closing time');
  });

  it('"Save this closing time" saves once (a second click does nothing), confirming the step in progress too', async () => {
    const fixture = await open();
    await type(fixture, closes(), '11 Dec 2026');
    button('Save step')!.click();
    await settle(fixture);

    const save = button('Save this closing time')!;
    save.click();
    save.click();
    await settle(fixture);

    expect(fixture.componentInstance.sent.length).toBe(1);
    expect(fixture.componentInstance.sent[0]).toMatchObject({ index: 1, confirmed: true, step: { end: '11 Dec 2026', endTime: '23:59' } });
    // While the server saves, the dialog stays and its button spins.
    fixture.componentInstance.saving.set(true);
    await settle(fixture);
    expect(confirmDialog()).not.toBeNull();
    const busy = [...confirmDialog()!.querySelectorAll('button')].find((b) => text(b) === 'Saving…');
    expect(busy?.disabled).toBe(true);
    // Leaving mid-save would hide the answer: the way back waits for it too.
    expect(button('Change the closing time')?.disabled).toBe(true);
    // The server's answer (here a refusal) closes it, so the drawer shows the reason.
    fixture.componentInstance.saving.set(false);
    fixture.componentInstance.feedback.set({ message: 'Fix the marked fields and save again.', fields: [{ field: 'steps[1].closesAt', code: 'BEFORE_TODAY', message: 'x' }] });
    await settle(fixture);
    expect(confirmDialog()).toBeNull();
  });

  it('"Change the closing time" goes back to the editor without saving', async () => {
    const fixture = await open();
    await type(fixture, closes(), '11 Dec 2026');
    button('Save step')!.click();
    await settle(fixture);

    button('Change the closing time')!.click();
    await settle(fixture);

    expect(confirmDialog()).toBeNull();
    expect(fixture.componentInstance.sent).toEqual([]);
    expect(closes().value).toBe('11 Dec 2026');
  });

  it('a close moved a few days away saves without the deadline question', async () => {
    const fixture = await open();
    await type(fixture, closes(), '19 Dec 2026');
    expect(noticeText(notices()[0])).toContain('Closes in 8 days');

    button('Save step')!.click();
    await settle(fixture);

    expect(confirmSteps()).toEqual([]);
    // The step is running, so the existing in-progress question still asks.
    expect(headings()).toContain('Change a step in progress?');
  });

  it('a soon close the admin did not touch never asks (renaming the step)', async () => {
    const fixture = await open({ timeline: CLOSING_SOON, isOfficial: true, index: 1 });
    expect(notices()[0].getAttribute('data-level')).toBe('soon');
    expect(noticeText(notices()[0])).toContain('Closes in 1 hour 31 minutes');

    await type(fixture, document.querySelector<HTMLInputElement>('#cycle-step-name')!, 'Programs correct (renamed)');
    button('Save step')!.click();
    await settle(fixture);

    expect(confirmSteps()).toEqual([]);
  });

  it('a closed step says why its dates are locked, and has no closing notice', async () => {
    await open({ timeline: LIVE, isOfficial: true, index: 0 });
    expect(text(document.querySelector('[data-testid="cycle-step-locked"]'))).toBe(
      'Dates locked. This step closed on 05 Dec 2026 at 23:59 CET (Rome). Its finished results went to Reporting then, so its dates can no longer be moved; they stay as the record of the cycle. You can still rename it.',
    );
    expect(notices()).toEqual([]);
  });

  it('a closing time that already passed asks in red and says it closes the step', async () => {
    const fixture = await open();
    await type(fixture, closes(), '11 Dec 2026');
    await type(fixture, closesTime(), '08:00');

    expect(notices()[0].getAttribute('data-level')).toBe('past');
    button('Save step')!.click();
    await settle(fixture);

    const dialog = confirmDialog()!;
    expect(text(dialog.querySelector('h2'))).toBe('The closing time of step 2 has already passed');
    expect(text(dialog)).toContain('A closing time that has passed closes the step: its finished results go to Reporting');
    expect(text(dialog)).not.toContain('When it closes');
    expect(fixture.componentInstance.sent).toEqual([]);
  });

  it('a step without a closing time reads as 23:59, the server default', async () => {
    const fixture = await open();
    await type(fixture, closesTime(), '');
    // Live data asks for the time (field error); the notice still reads the day as closing at 23:59.
    expect(noticeText(notices()[0])).toContain('Sun 20 Dec 2026, 23:59 CET in Rome');
    expect(fixture.componentInstance.sent).toEqual([]);
  });
});

@Component({
  imports: [TimelineDrawer],
  template: `<qa-cycle-timeline-drawer [(open)]="open" [request]="request()" [official]="null" [live]="true" [saving]="saving()" [feedback]="feedback()" (saveTimeline)="saved.push($event)" />`,
})
class TimelineHost {
  readonly open = signal(true);
  readonly request = signal<TimelineRequest>({ timeline: CLOSING_SOON });
  readonly saving = signal(false);
  readonly feedback = signal<TimelineSaveFeedback | null>(null);
  readonly saved: TimelineSaveEvent[] = [];
}

describe('F-060 · timeline drawer: when each step closes', () => {
  beforeEach(provideClock);

  const field = (label: string) => document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;

  async function open(): Promise<ComponentFixture<TimelineHost>> {
    const fixture = TestBed.createComponent(TimelineHost);
    await settle(fixture);
    return fixture;
  }

  it('one line per step that has not closed; the closed one is locked and says why', async () => {
    await open();
    expect(notices().map((n) => [n.id, n.getAttribute('data-level'), noticeText(n)])).toEqual([
      [
        'cycle-tl-step-2-deadline',
        'soon',
        'Closes in 1 hour 31 minutes Today, Fri 11 Dec 2026, 17:30 your time (Bogota, GMT-5) Then the step closes: its finished results go to Reporting and its dates can no longer be moved.',
      ],
      ['cycle-tl-step-3-deadline', 'later', 'Closes in 19 days · Wed 30 Dec 2026, 17:59 your time (Bogota, GMT-5)'],
    ]);
    expect(field('Step 3 closes').getAttribute('aria-describedby')).toBe('cycle-tl-step-3-deadline');
    expect(document.querySelector('button[aria-label="Why step 1 closing date is locked"]')).not.toBeNull();
    expect(document.body.textContent).toContain('A step closes on its own when its closing time passes: its finished results go to Reporting and its dates can no longer be moved.');
  });

  it('editing another step than the one closing soon saves without the question', async () => {
    const fixture = await open();
    await type(fixture, field('Step 3 closes'), '31 Dec 2026');

    button('Save changes')!.click();
    await settle(fixture);

    expect(confirmDialog()).toBeNull();
    expect(fixture.componentInstance.saved.length).toBe(1);
    expect(fixture.componentInstance.saved[0].confirmed).toBe(false);
  });

  it('moving a close under a day away lists that step only, then saves once with the running step confirmed', async () => {
    const fixture = TestBed.createComponent(TimelineHost);
    fixture.componentInstance.request.set({ timeline: LIVE });
    await settle(fixture);
    await type(fixture, field('Step 2 closes'), '12 Dec 2026');
    await type(fixture, field('Step 2 closing time, 24-hour, Rome'), '01:00');

    button('Save changes')!.click();
    await settle(fixture);

    expect(fixture.componentInstance.saved).toEqual([]);
    expect(text(confirmDialog()?.querySelector('h2'))).toBe('Step 2 closes in 3 hours 1 minute');
    expect(confirmSteps()).toEqual(['Today, Fri 11 Dec 2026, 19:00 your time (Bogota, GMT-5) Sat 12 Dec 2026, 01:00 CET in Rome']);
    expect(text(confirmDialog())).toContain('Step 2 is running right now.');

    button('Save this closing time')!.click();
    button('Save this closing time')?.click();
    await settle(fixture);

    expect(fixture.componentInstance.saved.length).toBe(1);
    expect(fixture.componentInstance.saved[0].confirmed).toBe(true);
    expect(fixture.componentInstance.saved[0].steps[1]).toMatchObject({ end: '12 Dec 2026', endTime: '01:00' });
  });

  it('two closes under a day away: one question naming each step', async () => {
    const fixture = TestBed.createComponent(TimelineHost);
    fixture.componentInstance.request.set({ timeline: LIVE });
    await settle(fixture);
    await type(fixture, field('Step 2 closes'), '12 Dec 2026');
    await type(fixture, field('Step 2 closing time, 24-hour, Rome'), '01:00');
    await type(fixture, field('Step 3 opens'), '12 Dec 2026');
    await type(fixture, field('Step 3 opening time, 24-hour, Rome'), '01:01');
    await type(fixture, field('Step 3 closes'), '12 Dec 2026');
    await type(fixture, field('Step 3 closing time, 24-hour, Rome'), '10:00');

    button('Save changes')!.click();
    await settle(fixture);

    expect(fixture.componentInstance.saved).toEqual([]);
    expect(text(confirmDialog()?.querySelector('h2'))).toBe('2 steps close within a day');
    expect(confirmSteps()).toEqual([
      'Step 2 · closes in 3 hours 1 minute Today, Fri 11 Dec 2026, 19:00 your time (Bogota, GMT-5) Sat 12 Dec 2026, 01:00 CET in Rome',
      'Step 3 · closes in 12 hours 1 minute Tomorrow, Sat 12 Dec 2026, 04:00 your time (Bogota, GMT-5) Sat 12 Dec 2026, 10:00 CET in Rome',
    ]);
    expect(button('Save these closing times')).not.toBeNull();
  });
});
