import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CycleStep, OFFICIAL_TIMELINE, TIMELINES, Timeline } from './cycle.mock';
import { RomeClock } from '../../../core/domain/rome-clock';
import { TimelineDrawer, TimelineRequest, TimelineSaveEvent, TimelineSaveFeedback } from './timeline-drawer';

const SUB = TIMELINES.find((t) => t.id !== OFFICIAL_TIMELINE.id)!;

@Component({
  imports: [TimelineDrawer],
  template: `<qa-cycle-timeline-drawer [(open)]="open" [request]="request()" [official]="official()" [live]="true" [feedback]="feedback()" (saveTimeline)="saved.push($event)" />`,
})
class Host {
  readonly open = signal(true);
  readonly request = signal<TimelineRequest>({ timeline: SUB });
  readonly official = signal<Timeline>(OFFICIAL_TIMELINE);
  readonly saved: TimelineSaveEvent[] = [];
  readonly feedback = signal<TimelineSaveFeedback | null>(null);
}

const nameInput = () => document.querySelector<HTMLInputElement>('#cycle-tl-name')!;
const nameError = () => document.querySelector('#cycle-tl-name-err')?.textContent?.trim() ?? '';

async function settle(fixture: ComponentFixture<Host>): Promise<void> {
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
}

async function leaveNameEmpty(fixture: ComponentFixture<Host>): Promise<void> {
  const input = nameInput();
  input.value = '';
  input.dispatchEvent(new Event('input'));
  input.dispatchEvent(new Event('blur'));
  await settle(fixture);
}

describe('TimelineDrawer', () => {
  it('opens a new timeline without the name error left over from the previous one', async () => {
    const fixture = TestBed.createComponent(Host);
    await settle(fixture);

    await leaveNameEmpty(fixture);
    expect(nameError()).toBe('Enter a name for the timeline.');

    fixture.componentInstance.request.set({ timeline: null });
    await settle(fixture);

    expect(nameInput().value).toBe('');
    expect(nameError()).toBe('');
  });

  it('still shows the name error once the admin leaves the new name empty', async () => {
    const fixture = TestBed.createComponent(Host);
    await settle(fixture);
    fixture.componentInstance.request.set({ timeline: null });
    await settle(fixture);

    await leaveNameEmpty(fixture);

    expect(nameError()).toBe('Enter a name for the timeline.');
  });

  it('tabbing past the empty name of a new timeline shows no error until it is changed or saved (UX-6)', async () => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.request.set({ timeline: null });
    await settle(fixture);

    nameInput().dispatchEvent(new Event('focus'));
    nameInput().dispatchEvent(new Event('blur'));
    await settle(fixture);
    expect(nameError()).toBe('');

    await leaveNameEmpty(fixture);
    expect(nameError()).toBe('Enter a name for the timeline.');
  });

  it('a new timeline starts every step at the server defaults, 00:00 to 23:59 Rome time (P2-4021)', async () => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.request.set({ timeline: null });
    await settle(fixture);

    const times = (kind: 'opening' | 'closing') =>
      OFFICIAL_TIMELINE.steps.map((_, i) => document.querySelector<HTMLInputElement>(`input[aria-label="Step ${i + 1} ${kind} time, 24-hour, Rome"]`)?.value);
    expect(times('opening').every((v) => v === '00:00')).toBe(true);
    expect(times('closing').every((v) => v === '23:59')).toBe(true);
    expect(document.body.textContent).toContain('Rome time (CET / CEST), 24-hour clock');
  });

  it('tidies a typed time when the admin leaves it', async () => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.request.set({ timeline: null });
    await settle(fixture);

    const input = document.querySelector<HTMLInputElement>('input[aria-label="Step 2 opening time, 24-hour, Rome"]')!;
    input.value = '1305';
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new Event('blur'));
    await settle(fixture);

    expect(input.value).toBe('13:05');
  });

  it('refuses a third QA round before saving (server ROUND_ABOVE_MAX, timeline-sync § 6)', async () => {
    const fixture = TestBed.createComponent(Host);
    // Steps 1, 3 and 4 load results: rounds 1, 1, 2, 3, 3.
    fixture.componentInstance.official.set({ ...OFFICIAL_TIMELINE, steps: OFFICIAL_TIMELINE.steps.map((p, i) => ({ ...p, batch: i === 0 || i === 2 || i === 3 })) });
    fixture.componentInstance.request.set({ timeline: null });
    await settle(fixture);

    expect(document.body.textContent).toContain('QA round 3');
    expect(document.body.textContent).toContain('A timeline has at most 2 QA rounds.');
    const create = [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => /^Create /.test(b.textContent?.trim() ?? ''))!;
    create.click();
    await settle(fixture);
    expect(fixture.componentInstance.saved).toEqual([]);
  });

  it('removing step 1 of a new timeline: the step that moves up loads results, so the drawer never dead-ends', async () => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.request.set({ timeline: null });
    await settle(fixture);
    const drawer = fixture.debugElement.children[0].componentInstance as TimelineDrawer;
    expect(drawer['draft']().steps[1].batch).toBe(false);

    drawer['removeRow'](0);
    await settle(fixture);
    expect(drawer['draft']().steps[0].batch).toBe(true);
    expect(drawer['stepsError']()).not.toBe('Step 1 must have "Results enter here" on.');
  });

  it('an existing timeline (steps fixed, the edit sends no round) is never blocked by the rounds rule', async () => {
    const fixture = TestBed.createComponent(Host);
    // A timeline saved before the 2-round cap, with 3 "Results enter here" steps: it must still be editable (name, dates).
    fixture.componentInstance.request.set({ timeline: { ...SUB, steps: SUB.steps.map((p, i) => ({ ...p, batch: true, round: i + 1 })) } });
    await settle(fixture);

    expect(document.body.textContent).not.toContain('at most 2 QA rounds');
  });

  it('two QA rounds are fine: no rounds message', async () => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.official.set({ ...OFFICIAL_TIMELINE, steps: OFFICIAL_TIMELINE.steps.map((p, i) => ({ ...p, batch: i === 0 || i === 2 })) });
    fixture.componentInstance.request.set({ timeline: null });
    await settle(fixture);

    expect(document.body.textContent).not.toContain('QA round 3');
    expect(document.body.textContent).not.toContain('at most 2 QA rounds');
  });
});

describe('TimelineDrawer — required step dates (UX-15)', () => {
  const create = () => [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => /^Create /.test(b.textContent?.trim() ?? ''))!;
  const newTimeline = async () => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.request.set({ timeline: null });
    await settle(fixture);
    return fixture;
  };

  it('marks "Opens" and "Closes" as required, like Name: asterisk on the column and required inputs', async () => {
    await newTimeline();
    const header = [...document.querySelectorAll('span')].filter((s) => /^(Opens|Closes)\s*\*$/.test(s.textContent?.trim() ?? ''));
    expect(header.length).toBeGreaterThanOrEqual(2);
    expect(document.querySelector<HTMLInputElement>('input[aria-label="Step 1 opens"]')?.required).toBe(true);
    expect(document.querySelector<HTMLInputElement>('input[aria-label="Step 1 closes"]')?.required).toBe(true);
  });

  it('saving with empty dates shows the opening and the closing error of a row together', async () => {
    const fixture = await newTimeline();
    create().click();
    await settle(fixture);

    const alert = document.querySelector('input[aria-label="Step 1 opens"]')!.closest('div.border-b')?.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain('Opening date is missing. Every step needs one to save, for example 06 Jul 2026.');
    expect(alert?.textContent).toContain('Closing date is missing. Every step needs one to save, for example 11 Jul 2026.');
    expect(document.querySelector('input[aria-label="Step 1 closes"]')?.getAttribute('data-error')).toBe('true');
    expect(fixture.componentInstance.saved).toEqual([]);
  });
});

describe('TimelineDrawer — next step opening (23-nov demo)', () => {
  const field = (label: string) => document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
  const type = async (fixture: ComponentFixture<Host>, label: string, value: string) => {
    const input = field(label);
    input.value = value;
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new Event('blur'));
    await settle(fixture);
  };
  const newTimeline = async () => {
    const fixture = TestBed.createComponent(Host);
    await settle(fixture);
    fixture.componentInstance.request.set({ timeline: null });
    await settle(fixture);
    return fixture;
  };

  it('opens the next step the minute after a close, and follows the close time typed afterwards', async () => {
    const fixture = await newTimeline();
    await type(fixture, 'Step 1 closes', '02 Dec 2026');
    expect(field('Step 2 opens').value).toBe('03 Dec 2026');
    expect(field('Step 2 opening time, 24-hour, Rome').value).toBe('00:00');

    await type(fixture, 'Step 1 closing time, 24-hour, Rome', '17:30');
    expect(field('Step 2 opens').value).toBe('02 Dec 2026');
    expect(field('Step 2 opening time, 24-hour, Rome').value).toBe('17:31');
  });

  it('never overwrites an opening the admin typed', async () => {
    const fixture = await newTimeline();
    await type(fixture, 'Step 2 opens', '10 Dec 2026');
    await type(fixture, 'Step 1 closes', '02 Dec 2026');
    expect(field('Step 2 opens').value).toBe('10 Dec 2026');
  });

  it('step 2 opening picker opens on step 1 closing month when step 2 has no date (F-024)', async () => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.request.set({ timeline: null });
    await settle(fixture);
    const set = (label: string, v: string) => {
      const input = document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
      input.value = v;
      input.dispatchEvent(new Event('input'));
    };
    set('Step 1 closes', '20 Feb 2027');
    set('Step 2 opens', '');
    await settle(fixture);
    document.querySelector<HTMLButtonElement>('button[aria-label="Pick step 2 opening date"]')!.click();
    await settle(fixture);
    expect(document.querySelector('[brnCalendarHeader]')?.textContent?.trim()).toBe('February 2027');
  });
});

describe('TimelineDrawer — step times with the time picker', () => {
  const field = (label: string) => document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
  const clock = (label: string) => document.querySelector<HTMLButtonElement>(`qa-time-picker button[aria-label="${label}, choose"]`);
  const option = (part: 'hour' | 'minute', text: string) =>
    [...document.querySelectorAll<HTMLElement>(`[data-testid="qa-time-picker-${part}s"] [role="option"]`)].find((o) => o.textContent?.trim() === text)!;
  /** Also lets the popover finish opening or closing. */
  const settleLong = async (fixture: ComponentFixture<Host>) => {
    await settle(fixture);
    await new Promise((r) => setTimeout(r, 30));
    await settle(fixture);
  };
  const newTimeline = async () => {
    const fixture = TestBed.createComponent(Host);
    await settle(fixture);
    fixture.componentInstance.request.set({ timeline: null });
    await settle(fixture);
    return fixture;
  };

  it('every step time has a clock button named after its field', async () => {
    await newTimeline();
    for (const label of ['Step 1 opening time, 24-hour, Rome', 'Step 1 closing time, 24-hour, Rome', 'Step 2 opening time, 24-hour, Rome']) {
      expect(clock(label), label).not.toBeNull();
      expect(field(label).closest('qa-time-picker'), label).toBe(clock(label)!.closest('qa-time-picker'));
    }
  });

  it('picking the closing time from the clock fills the next opening, as typing it and leaving the field does', async () => {
    const fixture = await newTimeline();
    const typed = field('Step 1 closes');
    typed.value = '02 Dec 2026';
    typed.dispatchEvent(new Event('input'));
    typed.dispatchEvent(new Event('blur'));
    await settle(fixture);
    expect(field('Step 2 opens').value).toBe('03 Dec 2026');

    clock('Step 1 closing time, 24-hour, Rome')!.click();
    await settleLong(fixture);
    option('hour', '17').click();
    await settleLong(fixture);
    option('minute', '30').click();
    await settleLong(fixture);

    expect(field('Step 1 closing time, 24-hour, Rome').value).toBe('17:30');
    expect(field('Step 2 opens').value).toBe('02 Dec 2026');
    expect(field('Step 2 opening time, 24-hour, Rome').value).toBe('17:31');
    expect(document.querySelector('[data-testid="qa-time-picker-minutes"]')).toBeNull();
  });

  it('a time out of range keeps its red outline inside the time picker after a save attempt', async () => {
    const fixture = await newTimeline();
    const input = field('Step 1 opening time, 24-hour, Rome');
    input.value = '2500';
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new Event('blur'));
    await settle(fixture);
    expect(input.value).toBe('25:00');

    [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => /^Create /.test(b.textContent?.trim() ?? ''))!.click();
    await settle(fixture);

    expect(input.closest('qa-time-picker')).not.toBeNull();
    expect(input.getAttribute('data-error')).toBe('true');
    expect(input.getAttribute('aria-invalid')).toBe('true');
  });
});

describe('TimelineDrawer — step row notice (cause and what to do)', () => {
  const field = (label: string) => document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
  const notice = (step: number) => document.getElementById(`cycle-tl-step-${step}-err`);
  const type = async (fixture: ComponentFixture<Host>, label: string, value: string) => {
    const input = field(label);
    input.value = value;
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new Event('blur'));
    await settle(fixture);
  };
  const newTimeline = async () => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.request.set({ timeline: null });
    await settle(fixture);
    return fixture;
  };

  it('saving with empty dates shows one notice for the row, with its icon, and both problems as a short list', async () => {
    const fixture = await newTimeline();
    [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => /^Create /.test(b.textContent?.trim() ?? ''))!.click();
    await settle(fixture);

    const box = notice(1)!;
    expect(box.getAttribute('role')).toBe('alert');
    expect(box.getAttribute('data-testid')).toBe('cycle-step-row-error');
    expect(box.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect([...box.querySelectorAll('li')].map((li) => li.textContent?.trim())).toEqual([
      'Opening date is missing. Every step needs one to save, for example 06 Jul 2026.',
      'Closing date is missing. Every step needs one to save, for example 11 Jul 2026.',
    ]);
    expect(box.closest('div.border-b')?.querySelectorAll('[role="alert"]').length).toBe(1);
    expect(field('Step 1 opens').getAttribute('aria-describedby')).toBe(box.id);
    expect(field('Step 1 closes').getAttribute('aria-describedby')).toBe(box.id);
  });

  it('an opening in the past names the step, says the Rome time now and what to do', async () => {
    TestBed.configureTestingModule({ providers: [{ provide: RomeClock, useValue: { minute: signal('2026-12-01T17:07'), tick: () => undefined } }] });
    const fixture = await newTimeline();
    await type(fixture, 'Step 1 opens', '01 Dec 2026');
    await type(fixture, 'Step 1 opening time, 24-hour, Rome', '10:00');

    const box = notice(1)!;
    expect(box.getAttribute('role')).toBe('alert');
    expect(box.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    expect(box.querySelector('p')?.textContent?.trim()).toBe("Step 1 can't open in the past. It is 17:07 in Rome now (01 Dec 2026): choose that time or later.");
    expect(field('Step 1 opens').getAttribute('data-error')).toBe('true');
    expect(field('Step 1 opening time, 24-hour, Rome').getAttribute('aria-describedby')).toBe(box.id);
  });

  it('two problems of one row stay in one notice: opening before the previous close and closing before opening', async () => {
    const fixture = await newTimeline();
    await type(fixture, 'Step 1 opens', '01 Feb 2030');
    await type(fixture, 'Step 1 closes', '07 Feb 2030');
    await type(fixture, 'Step 1 closing time, 24-hour, Rome', '08:00');
    await type(fixture, 'Step 2 opens', '06 Feb 2030');
    await type(fixture, 'Step 2 closes', '05 Feb 2030');

    // The order problem is told on the closing side (step 1, with its clear actions); step 2 keeps its own one.
    expect(notice(1)?.textContent).toContain('Step 1 closes on or after step 2 opens (06 Feb 2030, 08:01 CET).');
    expect(notice(2)?.querySelector('p')?.textContent?.trim()).toBe('Step 2 must close after it opens (06 Feb 2030, 08:01). Choose a later closing date or time.');
    expect(field('Step 2 opens').getAttribute('aria-describedby')).toBe(notice(1)!.id);
  });

  it('a server refusal on a step date names the step and the field; other server text stays as sent, in the same notice', async () => {
    const fixture = await newTimeline();
    fixture.componentInstance.feedback.set({
      message: '',
      fields: [
        { field: 'steps[0].opensAt', code: 'BEFORE_TODAY', message: 'This date cannot be in the past.' },
        { field: 'steps[1].opensAt', code: 'OVERLAPS_PREVIOUS_STEP', message: 'This step must open after the previous step closes.' },
        { field: 'steps[1].audience', code: 'AUDIENCE_ORDER', message: 'Each audience can be used once, in the workflow order.' },
      ],
    });
    await settle(fixture);

    expect(notice(1)?.querySelector('p')?.textContent?.trim()).toBe("Step 1 can't open in the past. Choose an opening date and time from now on (Rome time).");
    expect([...(notice(2)?.querySelectorAll('li') ?? [])].map((li) => li.textContent?.trim())).toEqual([
      'Step 2 must open after step 1 closes. Choose a later opening date or time.',
      'Each audience can be used once, in the workflow order.',
    ]);
  });
});

describe('TimelineDrawer — room for the step name (review 01-dec, after the time picker)', () => {
  /**
   * "QA Platform open for assessors", the longest default step name, is 181 px in Manrope 400 at 13 px (font
   * metrics, measured 01-dec), + 20 px padding + 2 px border of the name input.
   */
  const NAME_ROOM_PX = 203;
  const REM = 16;
  const GAP_X = 12; // gap-x-3
  const PADDING_X = 2 * 14; // px-[14px]

  it('a step goes on one line only from a container width where its name column still fits the longest name', async () => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.request.set({ timeline: null });
    await settle(fixture);
    const row = document.querySelector<HTMLElement>('[data-testid="cycle-step-row"], div.grid.grid-cols-\\[24px_minmax\\(0\\,1fr\\)_minmax\\(0\\,1fr\\)_40px\\]')!;

    // The one-line (table) template and the container width it starts at: `@3xl` (48rem) or `@min-[Nrem]`.
    const m = /@(3xl|min-\[([\d.]+)rem\]):grid-cols-\[([^\]]+)\]/.exec(row.className);
    expect(m, 'one-line template').not.toBeNull();
    const from = (m![1] === '3xl' ? 48 : Number(m![2])) * REM;
    const columns = m![3].split('_');
    const fixed = columns.filter((c) => /^\d+px$/.test(c)).reduce((sum, c) => sum + parseInt(c, 10), 0);
    const nameColumn = from - fixed - GAP_X * (columns.length - 1) - PADDING_X;

    expect(nameColumn).toBeGreaterThanOrEqual(NAME_ROOM_PX);
    expect(document.querySelector('input[aria-label="Step 1 name"]')?.className).not.toContain('truncate');
  });

  it('in the two-row layout Opens and Closes get the same width, in their own columns (review 01-dec)', async () => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.request.set({ timeline: null });
    await settle(fixture);
    const MID = '@min-[42rem]:@max-[56rem]:';
    const row = document.querySelector<HTMLElement>('[data-testid="cycle-step-row"]')!;
    const mid = (el: Element) => [...el.classList].filter((c) => c.startsWith(MID)).map((c) => c.slice(MID.length));
    const cell = (label: string) =>
      [...row.querySelectorAll<HTMLElement>('span[aria-hidden="true"]')].find((s) => s.textContent?.trim().startsWith(label))!.parentElement!;
    const pick = (classes: string[], prefix: string) => classes.find((c) => c.startsWith(prefix));
    const [opens, closes] = [mid(cell('Opens')), mid(cell('Closes'))];

    expect(pick(opens, 'col-span-')).toBe(pick(closes, 'col-span-'));
    expect(pick(opens, 'col-start-')).toBe('col-start-2');
    expect(pick(closes, 'col-start-')).toBe('col-start-3');
    // `col-span-*` writes the whole `grid-column`, so it resets the start line: every cell that changes its span in
    // this range must set its start in the same range, or it falls into the 24 px number column (what happened).
    for (const el of row.querySelectorAll('*')) {
      const classes = mid(el);
      if (pick(classes, 'col-span-')) expect(pick(classes, 'col-start-'), el.className).toBeTruthy();
    }
  });
});

describe('TimelineDrawer — step times at large text (review 01-dec, 390 px at 200%)', () => {
  it('the time field is as wide as 5 characters plus its real padding, so it grows with the text and never clips', async () => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.request.set({ timeline: null });
    await settle(fixture);

    for (const label of ['Step 1 opening time, 24-hour, Rome', 'Step 1 closing time, 24-hour, Rome']) {
      const classes = [...document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!.classList];
      // The clock button sits in a pr-9 (2.25rem) gutter: rem grows with the root font, so the width counts it in rem
      // too (+ 10 px left padding + 2 px border + 1 px for the caret), never as a fixed number of px.
      expect(classes, label).toContain('pr-9');
      expect(classes, label).toContain('pl-[10px]');
      expect(classes, label).toContain('w-[calc(5ch+2.25rem+13px)]');
      expect(classes, label).toContain('min-w-[calc(5ch+2.25rem+13px)]');
      expect(classes.filter((c) => /^(min-)?w-\[(\d+px|max\()/.test(c)), label).toEqual([]);
    }
  });
});

@Component({
  imports: [TimelineDrawer],
  template: `<qa-cycle-timeline-drawer [(open)]="open" [request]="{ timeline: null }" [official]="official" />`,
})
class MockHost {
  readonly open = signal(true);
  readonly official = OFFICIAL_TIMELINE;
}

describe('TimelineDrawer — "Load results into step 1 now" is the shared switch', () => {
  it('renders qa-switch named by its label and described by its hint, and toggles', async () => {
    const fixture = TestBed.createComponent(MockHost);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(document.querySelector('button[role="checkbox"]')).toBeNull();
    const sw = document.querySelector<HTMLButtonElement>('qa-switch button[role="switch"][aria-labelledby="cycle-tl-run-now"]')!;
    expect(sw).not.toBeNull();
    expect(document.getElementById('cycle-tl-run-now')?.textContent?.trim()).toBe('Load results into step 1 now');
    expect(sw.getAttribute('aria-describedby')).toBe('cycle-tl-run-now-hint');
    const before = sw.getAttribute('aria-checked');
    sw.click();
    fixture.detectChanges();
    expect(sw.getAttribute('aria-checked')).not.toBe(before);
  });
});

describe('TimelineDrawer — a closing that runs into the next step: feedback and clearing (Ángel, 11-Dec)', () => {
  const field = (label: string) => document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
  const notice = (step: number) => document.getElementById(`cycle-tl-step-${step}-err`);
  const button = (text: string) => [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === text);
  const type = async (fixture: ComponentFixture<Host>, label: string, value: string) => {
    const input = field(label);
    input.value = value;
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new Event('blur'));
    await settle(fixture);
  };
  const step = (name: string, start: string, end: string, state: CycleStep['state']): CycleStep => ({ name, audience: 'Assessors', start, end, startTime: '00:00', endTime: '23:59', batch: name === 'One', ran: '', state });
  const timeline = (states: CycleStep['state'][] = ['in_progress', 'upcoming', 'upcoming', 'upcoming']): Timeline => ({
    ...SUB,
    steps: [
      step('One', '01 Dec 2030', '14 Dec 2030', states[0]),
      step('Two', '15 Dec 2030', '20 Dec 2030', states[1]),
      step('Three', '21 Dec 2030', '24 Dec 2030', states[2]),
      step('Four', '26 Dec 2030', '30 Dec 2030', states[3]),
    ],
  });
  const collide = async (states?: CycleStep['state'][]) => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.request.set({ timeline: timeline(states) });
    await settle(fixture);
    await type(fixture, 'Step 1 closes', '15 Dec 2030');
    return fixture;
  };
  const values = (n: number) => [`Step ${n} opens`, `Step ${n} closes`].map((l) => field(l).value);

  it('tells the collision on the closing row: the step it hits, its opening (CET), the latest valid closing; no deadline line', async () => {
    await collide();
    const box = notice(1)!;
    expect(box.textContent).toContain('Step 1 closes on or after step 2 opens (15 Dec 2030, 00:00 CET).');
    expect(box.textContent).toContain('Latest valid closing: 14 Dec 2030, 23:59 CET.');
    expect(document.getElementById('cycle-tl-step-1-deadline')).toBeNull();
    expect(notice(2)).toBeNull();
    expect(field('Step 1 closes').getAttribute('data-error')).toBe('true');
    expect(field('Step 2 opens').getAttribute('data-error')).toBe('true');
    expect(field('Step 2 opens').getAttribute('aria-describedby')).toBe(box.id);
  });

  it('"Clear step 2 dates" empties only step 2, focuses its opening and saves nothing', async () => {
    const fixture = await collide();
    button('Clear step 2 dates')!.click();
    await settle(fixture);
    await new Promise((r) => setTimeout(r, 0));
    expect(values(2)).toEqual(['', '']);
    expect(values(3)).toEqual(['21 Dec 2030', '24 Dec 2030']);
    expect(document.activeElement).toBe(field('Step 2 opens'));
    expect(document.querySelector('[data-testid="cycle-tl-cleared"]')?.textContent?.trim()).toBe('Step 2 dates cleared. Enter them again, then save.');
    expect(notice(1)).toBeNull();
    expect(fixture.componentInstance.saved).toEqual([]);
  });

  it('"Clear dates of steps 2–4" empties every later step; Save then asks for those dates', async () => {
    const fixture = await collide();
    button('Clear dates of steps 2–4')!.click();
    await settle(fixture);
    expect([2, 3, 4].map(values)).toEqual([['', ''], ['', ''], ['', '']]);
    expect(document.querySelector('[data-testid="cycle-tl-cleared"]')?.textContent?.trim()).toBe('Steps 2–4 dates cleared. Enter them again, then save.');
    button('Save changes')!.click();
    await settle(fixture);
    expect(fixture.componentInstance.saved).toEqual([]);
    expect(notice(2)?.textContent).toContain('Opening date is missing.');
  });

  it('a next step that already opened is never cleared: no action, and the reason', async () => {
    await collide(['in_progress', 'in_progress', 'upcoming', 'upcoming']);
    expect(button('Clear step 2 dates')).toBeUndefined();
    expect(notice(1)?.textContent).toContain("Step 2 already opened, so its dates can't be cleared. Close step 1 by the latest valid closing.");
  });

  it('a hand-off from the step editor opens with its closing kept, the later steps empty and the first one focused', async () => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.request.set({
      timeline: timeline(),
      handoff: { step: 0, row: { name: 'One', start: '01 Dec 2030', end: '15 Dec 2030', startTime: '00:00', endTime: '23:59' }, clear: [1, 2, 3] },
    });
    await settle(fixture);
    await new Promise((r) => setTimeout(r, 0));
    expect(field('Step 1 closes').value).toBe('15 Dec 2030');
    expect([2, 3, 4].map(values)).toEqual([['', ''], ['', ''], ['', '']]);
    expect(document.activeElement).toBe(field('Step 2 opens'));
    expect(document.querySelector('[data-testid="cycle-tl-cleared"]')?.textContent?.trim()).toBe('Steps 2–4 dates cleared. Enter them again, then save.');
    expect(fixture.componentInstance.saved).toEqual([]);
  });

  it('the collision also offers "Move steps 2–4 too (+1 day)": each later step moves the same, keeping its length', async () => {
    const fixture = await collide();
    button('Move steps 2–4 too (+1 day)')!.click();
    await settle(fixture);
    expect([2, 3, 4].map(values)).toEqual([
      ['16 Dec 2030', '21 Dec 2030'],
      ['22 Dec 2030', '25 Dec 2030'],
      ['27 Dec 2030', '31 Dec 2030'],
    ]);
    expect(notice(1)).toBeNull();
    expect(document.querySelector('[data-testid="cycle-tl-shifted"]')?.textContent?.trim()).toBe('Steps 2–4 moved +1 day. Check them, then save.');
    expect(document.querySelector('[data-testid="cycle-tl-shift"]')).toBeNull();
    expect(fixture.componentInstance.saved).toEqual([]);
  });

  it('a closing moved without a collision offers the move (earlier moves earlier, across the month and the year)', async () => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.request.set({ timeline: timeline() });
    await settle(fixture);
    expect(document.querySelector('[data-testid="cycle-tl-shift-offer"]')).toBeNull();
    await type(fixture, 'Step 3 closes', '25 Dec 2030');
    const offer = document.querySelector<HTMLElement>('[data-testid="cycle-tl-shift-offer"]')!;
    expect(offer.textContent).toContain('Step 3 now closes 1 day later. Move step 4 by the same amount, keeping its length?');
    button('Move step 4 too (+1 day)')!.click();
    await settle(fixture);
    expect(values(4)).toEqual(['27 Dec 2030', '31 Dec 2030']);
    expect(values(2)).toEqual(['15 Dec 2030', '20 Dec 2030']);
    await type(fixture, 'Step 3 closes', '28 Dec 2030');
    button('Move step 4 too (+3 days)')!.click();
    await settle(fixture);
    expect(values(4)).toEqual(['30 Dec 2030', '03 Jan 2031']);
    await type(fixture, 'Step 1 closes', '12 Dec 2030');
    button('Move steps 2–4 too (−2 days)')!.click();
    await settle(fixture);
    expect([2, 3, 4].map(values)).toEqual([
      ['13 Dec 2030', '18 Dec 2030'],
      ['19 Dec 2030', '26 Dec 2030'],
      ['28 Dec 2030', '01 Jan 2031'],
    ]);
    expect(fixture.componentInstance.saved).toEqual([]);
  });

  it('a step that already opened never moves (no offer)', async () => {
    await collide(['in_progress', 'in_progress', 'upcoming', 'upcoming']);
    expect(document.querySelector('[data-testid="cycle-tl-shift"]')).toBeNull();
  });

  it('moving earlier never puts a later opening at or before now: no offer then', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2030-12-17T09:00:00Z')); // 17 Dec 2030, 10:00 in Rome
      TestBed.inject(RomeClock).tick();
      const fixture = TestBed.createComponent(Host);
      fixture.componentInstance.request.set({ timeline: timeline() });
      await settle(fixture);
      await type(fixture, 'Step 2 closes', '17 Dec 2030'); // −3 days: step 3 would open 18 Dec, still ahead
      expect(button('Move steps 3–4 too (−3 days)')).toBeDefined();
      await type(fixture, 'Step 2 closes', '15 Dec 2030'); // −5 days: step 3 would open 16 Dec, already past
      expect(document.querySelector('[data-testid="cycle-tl-shift"]')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });


  it('a hand-off with a move opens with the later steps moved, the note, and nothing saved', async () => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.request.set({
      timeline: timeline(),
      handoff: {
        step: 0,
        row: { name: 'One', start: '01 Dec 2030', end: '15 Dec 2030', startTime: '00:00', endTime: '23:59' },
        clear: [],
        shift: { rows: [1, 2, 3], minutes: 1440 },
      },
    });
    await settle(fixture);
    expect([2, 3, 4].map(values)).toEqual([
      ['16 Dec 2030', '21 Dec 2030'],
      ['22 Dec 2030', '25 Dec 2030'],
      ['27 Dec 2030', '31 Dec 2030'],
    ]);
    expect(notice(1)).toBeNull();
    expect(document.querySelector('[data-testid="cycle-tl-shifted"]')?.textContent?.trim()).toBe('Steps 2–4 moved +1 day. Check them, then save.');
    expect(document.querySelector('[data-testid="cycle-tl-shift"]')).toBeNull();
    expect(fixture.componentInstance.saved).toEqual([]);
  });
});
