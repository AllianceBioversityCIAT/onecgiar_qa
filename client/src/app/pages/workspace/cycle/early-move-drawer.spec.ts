import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { EarlyCellRef, EarlyReadiness } from '../../../core/api/loads.models';
import { Timeline } from './cycle.mock';
import { EarlyReadState } from './early-move';
import { CONFIRM_ARM_MS, EarlyMoveDrawer } from './early-move-drawer';
import { LoadDrawerNames } from './load-drawer';

// @akili-spec changes/move-ahead-early (front contract § 1-2, mockup state 2)
const T58: Timeline = { id: 't58', apiId: 58, name: 'December testing batch', kind: 'Official', status: 'Live', results: 43, programs: [], types: [], steps: [] };

const READY: EarlyReadiness = {
  available: true,
  target: { round: 2, stepPosition: 3, stepName: 'QA open for Lead Assessors' },
  cells: [
    { programId: 2, programCode: 'SP02', resultTypeKey: 'policy_change', resubmitted: 1, carried: 0, waiting: 1, moved: 0, ready: false },
    { programId: 3, programCode: 'SP03', resultTypeKey: 'innovation_development', resubmitted: 2, carried: 0, waiting: 0, moved: 0, ready: true },
    { programId: 3, programCode: 'SP03', resultTypeKey: 'policy_change', resubmitted: 0, carried: 1, waiting: 0, moved: 0, ready: true },
    { programId: 9, programCode: 'SP09', resultTypeKey: 'innovation_development', resubmitted: 0, carried: 0, waiting: 0, moved: 3, ready: false },
  ],
  totals: { resubmitted: 3, carried: 1, waiting: 1, moved: 3 },
};

const NAMES: LoadDrawerNames = {
  program: (id, code) => ({ 2: 'SP02 Breeding for Tomorrow', 3: 'SP03 Sustainable Animal and Aquatic Foods', 9: 'SP09 Scaling for Impact' })[id] ?? code ?? `Program ${id}`,
  type: (key) => ({ policy_change: 'Policy change', innovation_development: 'Innovation development' })[key] ?? key,
};

@Component({
  imports: [EarlyMoveDrawer],
  template: `<qa-cycle-early-drawer [(open)]="open" [timeline]="timeline" [state]="state()" [names]="names" [busy]="busy()" [error]="error()" [canMove]="canMove()" (move)="moved.push($event)" (retry)="retries = retries + 1" />`,
})
class Host {
  readonly open = signal(true);
  readonly timeline = T58;
  readonly state = signal<EarlyReadState | null>({ status: 'ready', readiness: READY });
  readonly names = NAMES;
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly canMove = signal(true);
  readonly moved: EarlyCellRef[][] = [];
  retries = 0;
}

let fixture: ComponentFixture<Host>;
const settle = async () => {
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
};
/** "Yes, move results" accepts a tap only after the question has been on screen for a moment. */
const armed = async () => {
  await new Promise((ok) => setTimeout(ok, CONFIRM_ARM_MS + 30));
  await settle();
};
const squash = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
const byTestId = (id: string) => document.querySelector(`[data-testid="${id}"]`);
const rows = () => [...document.querySelectorAll<HTMLElement>('[data-testid="early-group"]')];
const row = (name: RegExp) => rows().find((r) => name.test(r.textContent ?? ''))!;
const switchIn = (el: Element) => el.querySelector<HTMLButtonElement>('[role="switch"]')!;
const button = (name: RegExp) => [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => name.test(b.textContent?.trim() ?? '')) ?? null;
const mode = async (label: RegExp) => {
  const radio = [...document.querySelectorAll<HTMLLabelElement>('qa-segmented label')].find((l) => label.test(l.textContent ?? ''))!;
  radio.click();
  await settle();
};

describe('EarlyMoveDrawer', () => {
  beforeEach(async () => {
    fixture = TestBed.createComponent(Host);
    await settle();
  });

  it('lists the programs with resubmitted and "not resubmitted" counts; only ready groups can be picked', async () => {
    expect(rows().map((r) => squash(r.querySelector('[data-testid="early-group-name"]')))).toEqual([
      'SP02 Breeding for Tomorrow',
      'SP03 Sustainable Animal and Aquatic Foods',
      'SP09 Scaling for Impact',
    ]);
    expect(squash(row(/SP02/))).toContain('1 not resubmitted');
    expect(switchIn(row(/SP02/)).disabled).toBe(true);
    expect(squash(row(/SP03/))).toContain('Ready');
    expect(squash(row(/SP03/))).toContain('3 resubmitted');
    expect(switchIn(row(/SP03/)).disabled).toBe(false);
    // All its results already moved: shown as Moved, never pickable.
    expect(squash(row(/SP09/))).toContain('Moved');
    expect(squash(row(/SP09/))).toContain('3 in step 3');
    expect(switchIn(row(/SP09/)).disabled).toBe(true);
    // Never a native checkbox (form controls ratchet).
    expect(document.querySelector('input[type="checkbox"]')).toBeNull();
  });

  it('the group list and the matrix never shrink in the drawer column (they clip their rows; the panel scrolls)', async () => {
    // QA Test 14-dic, 390 px: the drawer body is a flex column; an overflow box in it shrank to a sliver and hid the groups.
    expect(document.querySelector('ul[aria-label="Science programs"]')!.classList).toContain('flex-none');
    await mode(/Program and type/);
    expect(document.querySelector('table')!.parentElement!.classList).toContain('flex-none');
  });

  it('the switch column of a group row follows the switch (it grows in rem with large text)', () => {
    for (const r of rows()) expect([...r.classList].some((c) => /grid-cols-\[\d+px/.test(c))).toBe(false);
  });

  it('every switch has an accessible name', () => {
    const switches = document.querySelectorAll('[role="switch"]');
    expect(switches.length).toBe(3);
    for (const s of switches) {
      const named = s.getAttribute('aria-label') || s.getAttribute('aria-labelledby');
      expect(named).toBeTruthy();
    }
  });

  it('picking a ready group fills the hero with its resubmitted + carried and names the target step', async () => {
    expect(squash(byTestId('early-hero'))).toContain('0 results selected');
    expect(button(/^Move results$/)!.disabled).toBe(true);
    switchIn(row(/SP03/)).click();
    await settle();
    expect(squash(byTestId('early-total'))).toBe('3');
    expect(squash(byTestId('early-target'))).toBe('QA round 2 · Step 3 · QA open for Lead Assessors');
    expect(button(/^Move 3 results$/)!.disabled).toBe(false);
  });

  it('asks to confirm, then moves exactly the ready cells of the chosen group', async () => {
    switchIn(row(/SP03/)).click();
    await settle();
    button(/^Move 3 results$/)!.click();
    await settle();
    const confirm = document.querySelector('[role="alertdialog"]');
    expect(squash(confirm)).toContain('Move 3 results to step 3 now?');
    await armed();
    button(/^Yes, move results$/)!.click();
    await settle();
    expect(fixture.componentInstance.moved).toEqual([
      [
        { programId: 3, resultTypeKey: 'innovation_development' },
        { programId: 3, resultTypeKey: 'policy_change' },
      ],
    ]);
  });

  it('asking to confirm puts focus on "Go back", in the spot of the move button (a double click cannot confirm)', async () => {
    switchIn(row(/SP03/)).click();
    await settle();
    const ask = button(/^Move 3 results$/)!;
    ask.focus();
    ask.click();
    await settle();
    const confirm = document.querySelector('[role="alertdialog"]')!;
    const buttons = [...confirm.querySelectorAll('button')].map((b) => squash(b));
    // The last (right-most) button of the footer was "Move 3 results": now it is the safe one.
    expect(buttons.at(-1)).toBe('Go back');
    expect(squash(document.activeElement)).toBe('Go back');
    expect(confirm.getAttribute('aria-describedby')).toBeTruthy();
    expect(document.getElementById(confirm.getAttribute('aria-describedby')!)?.textContent).toContain('Move 3 results to step 3 now?');
  });

  it('"Yes, move results" is disabled for a moment after the question shows, whatever the layout (large text grows the buttons)', async () => {
    switchIn(row(/SP03/)).click();
    await settle();
    button(/^Move 3 results$/)!.click();
    await settle();
    const yes = button(/^Yes, move results$/)!;
    expect(yes.disabled).toBe(true);
    yes.click();
    await settle();
    expect(fixture.componentInstance.moved).toHaveLength(0);
    await armed();
    expect(button(/^Yes, move results$/)!.disabled).toBe(false);
  });

  it('"Go back" brings focus back to the move button', async () => {
    switchIn(row(/SP03/)).click();
    await settle();
    button(/^Move 3 results$/)!.click();
    await settle();
    button(/^Go back$/)!.click();
    await settle();
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
    expect(squash(document.activeElement)).toBe('Move 3 results');
  });

  it('while the move runs, the confirm button spins and a second tap sends nothing', async () => {
    switchIn(row(/SP03/)).click();
    await settle();
    button(/^Move 3 results$/)!.click();
    await armed();
    const yes = button(/^Yes, move results$/)!;
    yes.click();
    yes.click();
    await settle();
    expect(fixture.componentInstance.moved).toHaveLength(1);
    fixture.componentInstance.busy.set(true);
    await settle();
    expect(button(/^Yes, move results$/)!.disabled).toBe(true);
  });

  it('while the move runs, Esc does not close the drawer (the answer stays where the admin looks)', async () => {
    fixture.componentInstance.busy.set(true);
    await settle();
    document.querySelector('[role="dialog"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await settle();
    expect(fixture.componentInstance.open()).toBe(true);
    fixture.componentInstance.busy.set(false);
    await settle();
    document.querySelector('[role="dialog"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await settle();
    expect(fixture.componentInstance.open()).toBe(false);
  });

  it('groups by result type', async () => {
    await mode(/Result type/);
    expect(rows().map((r) => squash(r.querySelector('[data-testid="early-group-name"]')))).toEqual(['Policy change', 'Innovation development']);
    expect(switchIn(row(/Policy change/)).disabled).toBe(true);
    // SP09's cell holds only moved results: the type is still ready with SP03's cell.
    expect(switchIn(row(/Innovation development/)).disabled).toBe(false);
    switchIn(row(/Innovation development/)).click();
    await settle();
    expect(squash(byTestId('early-total'))).toBe('2');
  });

  it('program × type: a switch only on ready cells; the others show what they wait for', async () => {
    await mode(/Program and type/);
    const table = document.querySelector('table')!;
    expect(table.querySelectorAll('[role="switch"]').length).toBe(2);
    expect(squash(table)).toContain('Moved');
    const waiting = byTestId('early-cell-2|policy_change');
    expect(squash(waiting)).toContain('1 not resubmitted');
    switchIn(byTestId('early-cell-3|policy_change')!).click();
    await settle();
    expect(squash(byTestId('early-total'))).toBe('1');
  });

  it('drops a chosen cell that is no longer ready after the matrix is read again', async () => {
    switchIn(row(/SP03/)).click();
    await settle();
    expect(squash(byTestId('early-total'))).toBe('3');
    const cells = READY.cells.map((c) => (c.programId === 3 && c.resultTypeKey === 'policy_change' ? { ...c, carried: 0, waiting: 1, ready: false } : c));
    fixture.componentInstance.state.set({ status: 'ready', readiness: { ...READY, cells } });
    await settle();
    expect(squash(byTestId('early-hero'))).toContain('0 results selected');
  });

  it('shows a skeleton in the shape of the panel while the matrix loads', async () => {
    fixture.componentInstance.state.set({ status: 'loading', readiness: null });
    await settle();
    expect(byTestId('early-move-skeleton')).not.toBeNull();
    expect(document.querySelector('[role="switch"]')).toBeNull();
  });

  it('a read error is an alert with a retry', async () => {
    fixture.componentInstance.state.set({ status: 'error', message: 'Readiness is unavailable.', retry: true });
    await settle();
    expect(squash(document.querySelector('[role="alert"]'))).toContain('Readiness is unavailable.');
    button(/^Try again$/)!.click();
    expect(fixture.componentInstance.retries).toBe(1);
    expect(button(/^Move/)).toBeNull();
  });

  it('not available: shows the reason and hides the move', async () => {
    fixture.componentInstance.state.set({ status: 'ready', readiness: { ...READY, available: false, reason: 'NO_LEAD_STEP', target: null } });
    await settle();
    expect(squash(document.querySelector('[data-testid="early-unavailable"]'))).toContain('no Lead assessors step');
    expect(document.querySelector('[role="switch"]')).toBeNull();
    expect(button(/^Move/)).toBeNull();
  });

  it('a refused move shows as an alert', async () => {
    fixture.componentInstance.error.set('Some chosen groups are no longer ready.');
    await settle();
    expect(squash(document.querySelector('[data-testid="early-error"]'))).toContain('no longer ready');
    expect(document.querySelector('[data-testid="early-error"]')?.getAttribute('role')).toBe('alert');
  });

  it('a refused move shows next to the buttons, never below the fold of a long list', async () => {
    fixture.componentInstance.error.set('We could not reach the QA service.');
    await settle();
    expect(document.querySelector('[data-drawer-footer] [data-testid="early-error"]')).not.toBeNull();
  });

  // QA Test, timeline 58 (14-dic): only SP02 x knowledge_product is ready. SP03 has no knowledge_product, so under Q1
  // the knowledge_product type group is whole and the panel opens on result types.
  const QATEST_58: EarlyReadiness = {
    ...READY,
    cells: [
      { programId: 442, programCode: 'SP02', resultTypeKey: 'capacity_sharing', resubmitted: 0, carried: 0, waiting: 0, moved: 1, ready: false },
      { programId: 442, programCode: 'SP02', resultTypeKey: 'innovation_use', resubmitted: 0, carried: 0, waiting: 1, moved: 0, ready: false },
      { programId: 442, programCode: 'SP02', resultTypeKey: 'knowledge_product', resubmitted: 1, carried: 0, waiting: 0, moved: 0, ready: true },
      { programId: 443, programCode: 'SP03', resultTypeKey: 'capacity_sharing', resubmitted: 0, carried: 3, waiting: 4, moved: 0, ready: false },
    ],
    totals: { resubmitted: 1, carried: 3, waiting: 5, moved: 1 },
  };

  // A fresh panel opened on this matrix (the sheet's close animation keeps the old content for a moment).
  async function reopenWith(readiness: EarlyReadiness) {
    fixture.destroy();
    fixture = TestBed.createComponent(Host);
    fixture.componentInstance.state.set({ status: 'ready', readiness });
    await settle();
  }

  it('QA Test timeline 58: opens on result types, where the one ready group is', async () => {
    await reopenWith(QATEST_58);
    expect(document.querySelector('table')).toBeNull();
    const kp = [...document.querySelectorAll('[data-testid="early-group"]')].find((li) => /knowledge_product|Knowledge product/i.test(li.textContent ?? ''))!;
    expect(kp).toBeTruthy();
    expect(switchIn(kp as HTMLElement).disabled).toBe(false);
    switchIn(kp as HTMLElement).click();
    await settle();
    expect(squash(byTestId('early-total'))).toBe('1');
  });

  it('with only single cells ready and no whole group, opens on program × type', async () => {
    const cells = [...QATEST_58.cells, { programId: 443, programCode: 'SP03', resultTypeKey: 'knowledge_product', resubmitted: 0, carried: 0, waiting: 2, moved: 0, ready: false }];
    await reopenWith({ ...QATEST_58, cells });
    const table = document.querySelector('table')!;
    expect(table).not.toBeNull();
    expect(table.querySelectorAll('[role="switch"]').length).toBe(1);
    switchIn(byTestId('early-cell-442|knowledge_product')!).click();
    await settle();
    expect(squash(byTestId('early-total'))).toBe('1');
  });

  it('cannot move while another load runs', async () => {
    fixture.componentInstance.canMove.set(false);
    await settle();
    expect(switchIn(row(/SP03/)).disabled).toBe(true);
    expect(button(/^Move results$/)!.disabled).toBe(true);
  });
});
