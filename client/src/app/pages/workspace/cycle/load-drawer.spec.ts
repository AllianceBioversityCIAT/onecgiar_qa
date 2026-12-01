import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { NEVER, Observable, of, throwError } from 'rxjs';
import { LoadsApi } from '../../../core/api/loads-api';
import { LoadPreview } from '../../../core/api/loads.models';
import { RomeClock } from '../../../core/domain/rome-clock';
import { ApiError } from '../../../core/http/api-envelope';
import { Timeline } from './cycle.mock';
import { LoadDrawer, LoadDrawerNames, RunRequest } from './load-drawer';

const target = (id: string, apiId: number, name: string): Timeline => ({
  id,
  apiId,
  name,
  kind: 'Sub-timeline',
  status: 'Scheduled',
  results: 0,
  programs: ['SP02'],
  types: [],
  steps: [{ name: 'Assessors review', audience: 'Assessors', start: '10 Nov 2026', end: '12 Nov 2026', batch: true, ran: '' }],
});
const T27 = target('t27', 27, 'July');
const T28 = target('t28', 28, 'September');

const preview = (over: Partial<LoadPreview> = {}): LoadPreview => ({
  phaseYear: 2026,
  window: 'open',
  round: 1,
  stepPosition: 1,
  toLoad: {
    total: 33,
    new: 33,
    resubmitted: 0,
    byProgram: [{ programId: 11, code: 'SP02', count: 33 }],
    byResultType: [{ key: 'kp', count: 3 }, { key: 'innovation_dev', count: 30 }],
  },
  returnedNotResubmitted: { total: 0, byProgram: [], byResultType: [] },
  kpGroups: { notInQa: 0, autoChecked: 1, review: 2 },
  skipped: [
    { reason: 'ACTIVE_IN_OTHER_TIMELINE', count: 4, timelines: [{ id: 28, name: 'September', count: 4 }] },
    { reason: 'brand_new_reason', count: 1 },
  ],
  ...over,
});

const NAMES: LoadDrawerNames = {
  program: (id, code) => (id === 11 ? 'SP02 Climate' : (code ?? '')),
  type: (key) => (key === 'kp' ? 'Knowledge product' : key),
};

@Component({
  imports: [LoadDrawer],
  template: `<qa-cycle-load-drawer [(open)]="open" [request]="request()" [targets]="targets" [names]="names" [busy]="busy()" (start)="started.push($event.id)" />`,
})
class Host {
  readonly open = signal(true);
  readonly request = signal<RunRequest>({ timelineId: 't28', fromStep: false });
  targets: Timeline[] = [T27, T28];
  readonly names = NAMES;
  readonly busy = signal(false);
  readonly started: string[] = [];
}

let answer: (id: number) => Observable<LoadPreview>;
let asked: number[];

async function render(): Promise<ComponentFixture<Host>> {
  const fixture = TestBed.createComponent(Host);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  return fixture;
}

const text = () => document.body.textContent?.replace(/\s+/g, ' ') ?? '';
const squash = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
const byTestId = (id: string) => document.querySelector(`[data-testid="${id}"]`);
const loadButton = () => [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === 'Load results')!;

describe('LoadDrawer', () => {
  beforeEach(() => {
    asked = [];
    answer = () => of(preview());
    TestBed.configureTestingModule({
      providers: [{ provide: LoadsApi, useValue: { preview: (id: number) => (asked.push(id), answer(id)) } }],
    });
  });

  it('opens on the requested timeline, shows its scope read-only and the server preview', async () => {
    await render();
    expect(asked).toEqual([28]);
    const t = text();
    expect(t).toContain('SP02');
    expect(t).toContain('All result types');
    expect(squash(byTestId('load-total'))).toBe('33');
    expect(squash(byTestId('load-hero')?.querySelector('p'))).toBe('33 results will be loaded into QA round 1 · Step 1 · 2026 phase');
    // Round 1 with nothing re-submitted: no split line, no returned block.
    expect(t).not.toContain('submitted again');
    expect(t).not.toContain('Waiting for their program');
    expect(t).toContain('SP02 Climate');
    expect(t).toContain('Knowledge product');
    expect(t).toContain('Already in another timeline');
    expect(t).toContain('September: 4');
    // An unknown reason is shown as given, never an error.
    expect(t).toContain('brand_new_reason');
    expect(loadButton().disabled).toBe(false);
    // No free filters or step picker any more.
    expect(document.querySelector('#cycle-load-types')).toBeNull();
    expect(document.querySelector('#cycle-load-programs')).toBeNull();
  });

  it('nothing to load: says so and the start stays off', async () => {
    answer = () => of(preview({ toLoad: { total: 0, new: 0, resubmitted: 0, byProgram: [], byResultType: [] }, skipped: [] }));
    await render();
    expect(text()).toContain('No new submitted results match this timeline right now.');
    expect(squash(byTestId('load-total'))).toBe('0');
    expect(squash(byTestId('load-hero'))).toContain('results to load');
    expect(byTestId('load-target')).toBeNull();
    expect(document.querySelectorAll('qa-cycle-load-breakdown').length).toBe(0);
    expect(text()).not.toContain('This is an estimate');
    expect(loadButton().disabled).toBe(true);
  });

  it('last step closed on the server: says so and the start stays off', async () => {
    answer = () => of(preview({ window: 'closed' }));
    await render();
    expect(text()).toContain('The last step of this timeline has closed');
    expect(text()).not.toContain('Step 1 of this timeline');
    expect(loadButton().disabled).toBe(true);
  });

  it('round 2: names the round and step from the server and splits new and re-submitted results', async () => {
    answer = () =>
      of(
        preview({
          round: 2,
          stepPosition: 3,
          toLoad: { total: 33, new: 28, resubmitted: 5, byProgram: [{ programId: 11, code: 'SP02', count: 33 }], byResultType: [{ key: 'kp', count: 33 }] },
        }),
      );
    await render();
    const t = text();
    expect(squash(byTestId('load-total'))).toBe('33');
    expect(squash(byTestId('load-target'))).toBe('QA round 2 · Step 3 · 2026 phase');
    expect(t).toContain('28 new and 5 submitted again after being returned in round 1');
    expect(loadButton().disabled).toBe(false);
  });

  it('results returned in round 1 and not submitted again: shown with their programs and types', async () => {
    answer = () =>
      of(
        preview({
          round: 2,
          stepPosition: 3,
          returnedNotResubmitted: { total: 7, byProgram: [{ programId: 11, count: 6 }, { programId: 99, code: 'SP09', count: 1 }], byResultType: [{ key: 'kp', count: 7 }] },
          skipped: [{ reason: 'RETURNED_NOT_RESUBMITTED', count: 6 }],
        }),
      );
    await render();
    const t = text();
    expect(t).toContain('Waiting for their program: 7');
    expect(t).toContain('SP02 Climate');
    expect(t).toContain('SP09');
    // The skip reason in plain words, never the code.
    expect(t).toContain('Returned in round 1, not submitted again yet');
    expect(t).not.toContain('RETURNED_NOT_RESUBMITTED');
  });

  it('preview failed: explains and offers to try again', async () => {
    answer = () => throwError(() => new ApiError({ status: 503, code: 'SERVICE_UNAVAILABLE', message: 'The service is temporarily unavailable.' }));
    const fixture = await render();
    expect(text()).toContain('We could not get the preview.');
    expect(loadButton().disabled).toBe(true);
    answer = () => of(preview());
    [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === 'Try again')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(squash(byTestId('load-total'))).toBe('33');
  });

  it('no QA catalog for the cycle year (409 LOADS_CATALOG_MISSING): says why, no "Try again", no start', async () => {
    answer = () => throwError(() => new ApiError({ status: 409, code: 'LOADS_CATALOG_MISSING', message: 'server text' }));
    await render();
    expect(text()).toContain('has no QA fields set up for this cycle');
    expect(text()).not.toContain('We could not get the preview');
    expect([...document.querySelectorAll('button')].some((b) => b.textContent?.trim() === 'Try again')).toBe(false);
    expect(loadButton().disabled).toBe(true);
  });

  describe('hierarchy', () => {
    it('puts the total first and big, with where it goes and the knowledge products under it', async () => {
      await render();
      const hero = byTestId('load-hero')!;
      expect(hero).toBeTruthy();
      expect(squash(byTestId('load-total'))).toBe('33');
      expect(byTestId('load-total')!.className).toContain('--fs-30');
      expect(squash(byTestId('load-target'))).toBe('QA round 1 · Step 1 · 2026 phase');
      // Knowledge products of the preview: 2 to review, 1 + 0 auto-validated.
      expect(squash(byTestId('load-kp'))).toBe('Knowledge products: 2 to review · 1 auto-validated (not assessed)');
      // The "·" wraps together with the part after it: never alone at the end of a line on a phone.
      const dot = [...byTestId('load-kp')!.querySelectorAll('span[aria-hidden="true"]')].find((s) => s.textContent?.trim() === '·')!;
      expect(dot.parentElement).not.toBe(byTestId('load-kp'));
      expect(dot.parentElement!.textContent).toContain('auto-validated');
      // The estimate note sits with the figure it qualifies.
      expect(squash(hero)).toContain('This is an estimate: the load checks every result again and may skip a few more.');
      // The figure comes before the breakdown and the skip list.
      const breakdown = document.querySelector('qa-cycle-load-breakdown')!;
      expect(hero.compareDocumentPosition(breakdown) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('shows the scope as label/value pairs, one chip per program', async () => {
      const fixture = TestBed.createComponent(Host);
      fixture.componentInstance.targets = [T27, { ...T28, programs: ['SP02', 'SP03'], types: [] }];
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      const scope = byTestId('load-scope')!;
      expect(scope.tagName).toBe('DL');
      const pairs = [...scope.querySelectorAll('dt')].map((dt) => {
        const dd = dt.nextElementSibling!;
        const chips = [...dd.querySelectorAll('li')].map(squash);
        return [squash(dt), chips.length ? chips : squash(dd)];
      });
      expect(pairs).toEqual([
        ['Science programs', ['SP02', 'SP03']],
        ['Result types', 'All result types'],
      ]);
      expect([...document.querySelectorAll('[data-testid="load-scope-program"]')].map(squash)).toEqual(['SP02', 'SP03']);
    });

    it('gives each breakdown row a decorative bar as wide as its count relative to the largest of its group', async () => {
      await render();
      const groups = [...document.querySelectorAll('qa-cycle-load-breakdown')];
      expect(groups.map((g) => squash(g.querySelector('h3')))).toEqual(['By science program', 'By result type']);
      const widths = (g: Element) => [...g.querySelectorAll('qa-progress')].map((bar) => (bar.firstElementChild as HTMLElement).style.width);
      // Programs: one row of 33, the largest. Types: Knowledge product 3, innovation_dev 30 (the largest).
      expect(widths(groups[0])).toEqual(['100%']);
      expect(widths(groups[1])).toEqual(['10%', '100%']);
      const bars = [...document.querySelectorAll('qa-cycle-load-breakdown qa-progress')];
      expect(bars.length).toBe(3);
      expect(bars.every((bar) => bar.getAttribute('aria-hidden') === 'true')).toBe(true);
      // The number stays in the text, next to its name.
      const typeRow = groups[1].querySelectorAll('[data-testid="load-breakdown-row"]')[1];
      expect(squash(typeRow)).toBe('innovation_dev 30');
    });

    it('keeps the long explanation, folded under "How loads work" after the figure', async () => {
      await render();
      const how = byTestId('load-how') as HTMLDetailsElement;
      expect(how.tagName).toBe('DETAILS');
      expect(how.open).toBe(false);
      expect(squash(how.querySelector('summary'))).toBe('How loads work');
      expect(squash(how)).toContain('Only one load runs at a time in the cycle.');
      expect(byTestId('load-hero')!.compareDocumentPosition(how) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('while the preview loads: a skeleton in the new shape (summary card, ten breakdown rows)', async () => {
      // Never answers: render by hand, since whenStable would wait for the pending preview.
      answer = () => NEVER;
      const fixture = TestBed.createComponent(Host);
      fixture.detectChanges();
      await Promise.resolve();
      fixture.detectChanges();
      const loading = document.querySelector('qa-loading')!;
      expect(loading.getAttribute('aria-busy')).toBe('true');
      expect(squash(loading)).toContain('Loading the preview');
      expect(loading.querySelector('[data-testid="load-hero-skeleton"]')).toBeTruthy();
      expect(loading.querySelectorAll('[data-testid="load-breakdown-row-skeleton"]').length).toBe(10);
      expect(loadButton().disabled).toBe(true);
    });
  });

  const buttonByText = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === label);
  const dialog = () => document.querySelector('[role="alertdialog"]');

  it('Load results asks first, naming the batch, and writes nothing until confirmed', async () => {
    const fixture = await render();
    expect(dialog()).toBeNull();
    loadButton().click();
    fixture.detectChanges();
    expect(fixture.componentInstance.started).toEqual([]);
    const d = dialog()!.textContent!.replace(/\s+/g, ' ');
    expect(d).toContain('September');
    expect(d).toContain('Complementary batch');
    expect(d).toContain('QA round 1, step 1');
    expect(d).toContain('33 results');
    expect(d).toContain('3 knowledge products');
    expect(d).toContain('This cannot be undone');
    expect(d).toContain('cannot be moved to another batch');
  });

  it('confirming emits exactly one start, even on a double click', async () => {
    const fixture = await render();
    loadButton().click();
    fixture.detectChanges();
    const confirm = buttonByText('Yes, load results')!;
    confirm.click();
    confirm.click();
    expect(fixture.componentInstance.started).toEqual(['t28']);
  });

  it('cancelling the confirmation goes back without a start', async () => {
    const fixture = await render();
    loadButton().click();
    fixture.detectChanges();
    buttonByText('Go back')!.click();
    fixture.detectChanges();
    expect(dialog()).toBeNull();
    expect(fixture.componentInstance.started).toEqual([]);
  });

  it('a main batch is named as such', async () => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.targets = [{ ...T28, kind: 'Official timeline' }];
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    loadButton().click();
    fixture.detectChanges();
    expect(dialog()!.textContent).toContain('Main batch');
  });

  it('changing the timeline while asked drops the confirmation', async () => {
    const fixture = await render();
    loadButton().click();
    fixture.detectChanges();
    fixture.debugElement.query(By.directive(LoadDrawer)).componentInstance['selectedId'].set('t27');
    fixture.detectChanges();
    expect(dialog()).toBeNull();
  });

  it('busy: the confirm button is disabled and no second start goes out', async () => {
    const fixture = await render();
    loadButton().click();
    fixture.detectChanges();
    fixture.componentInstance.busy.set(true);
    fixture.detectChanges();
    buttonByText('Yes, load results')!.click();
    expect(fixture.componentInstance.started).toEqual([]);
  });

  it('a page left open follows the clock: the step a sync enters moves when the next step opens', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2026-11-12T08:00:00Z')); // 12 Nov, 09:00 in Rome: step 1 in force
      const twoSteps: Timeline = {
        ...T28,
        steps: [
          { name: 'Assessors review', audience: 'Assessors', start: '10 Nov 2026', end: '12 Nov 2026', batch: true, ran: '' },
          { name: 'Programs respond', audience: 'Assessors', start: '13 Nov 2026', end: '15 Nov 2026', batch: false, ran: '' },
        ],
      };
      const fixture = TestBed.createComponent(Host);
      fixture.componentInstance.targets = [T27, twoSteps];
      fixture.detectChanges();
      await fixture.whenStable();
      const drawer = fixture.debugElement.query(By.directive(LoadDrawer)).componentInstance as LoadDrawer;
      const stepOf = () => drawer['options']().find((o) => o.value === 't28')?.description;
      expect(stepOf()).toContain('Step 1');

      vi.setSystemTime(new Date('2026-11-13T08:00:00Z')); // next day, 09:00 in Rome: step 2 opened
      TestBed.inject(RomeClock).tick();
      expect(stepOf()).toContain('Step 2');
    } finally {
      vi.useRealTimers();
    }
  });
});
