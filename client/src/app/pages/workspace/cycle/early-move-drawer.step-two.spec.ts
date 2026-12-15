import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { EarlyCellRef, EarlyReadiness } from '../../../core/api/loads.models';
import { StepTwoReadiness } from '../../../core/api/step-two-moves.models';
import { Timeline } from './cycle.mock';
import { EarlyKind } from './early-copy';
import { CONFIRM_ARM_MS, EarlyMoveDrawer } from './early-move-drawer';
import { ReadState } from './early-reads';
import { LoadDrawerNames } from './load-drawer';

// @akili-spec changes/move-ahead-early-step-two (front contract § 1 counts and reasons, § 4 warning, § 5 chain)
const T58: Timeline = { id: 't58', apiId: 58, name: 'December testing batch', kind: 'Official', status: 'Live', results: 43, programs: [], types: [], steps: [] };

/** Step 1 → 2. SP02 is held by 2 not assessed + 1 that would not finish; SP03 is ready (2 + 3 assessed); SP09 is all moved. */
const STEP_TWO: StepTwoReadiness = {
  available: true,
  target: { round: 1, stepPosition: 2, stepName: 'Programs' },
  cells: [
    { programId: 2, programCode: 'SP02', resultTypeKey: 'policy_change', assessed: 1, notAssessed: 2, wouldNotFinish: 1, moved: 0, ready: false },
    { programId: 3, programCode: 'SP03', resultTypeKey: 'innovation_development', assessed: 2, notAssessed: 0, wouldNotFinish: 0, moved: 0, ready: true },
    { programId: 3, programCode: 'SP03', resultTypeKey: 'policy_change', assessed: 3, notAssessed: 0, wouldNotFinish: 0, moved: 1, ready: true },
    { programId: 9, programCode: 'SP09', resultTypeKey: 'innovation_development', assessed: 0, notAssessed: 0, wouldNotFinish: 0, moved: 3, ready: false },
  ],
  totals: { assessed: 6, notAssessed: 2, wouldNotFinish: 1, moved: 4 },
};

/**
 * Step 2 → 3 while step 1 is in force (the by-move window): SP03 is in step 2 by an early move; SP02's cell has a
 * result back but is not all in step 2, so it waits for step 2 to open by date whatever its counts say.
 */
const CHAINED: EarlyReadiness = {
  available: true,
  target: { round: 2, stepPosition: 3, stepName: 'QA open for Lead Assessors' },
  cells: [
    { programId: 2, programCode: 'SP02', resultTypeKey: 'policy_change', resubmitted: 1, carried: 0, waiting: 0, moved: 0, ready: true },
    { programId: 3, programCode: 'SP03', resultTypeKey: 'policy_change', resubmitted: 2, carried: 0, waiting: 0, moved: 0, ready: true, inStepTwo: true },
  ],
  totals: { resubmitted: 3, carried: 0, waiting: 0, moved: 0 },
};

const NAMES: LoadDrawerNames = {
  program: (id, code) => ({ 2: 'SP02 Breeding for Tomorrow', 3: 'SP03 Sustainable Animal and Aquatic Foods', 9: 'SP09 Scaling for Impact' })[id] ?? code ?? `Program ${id}`,
  type: (key) => ({ policy_change: 'Policy change', innovation_development: 'Innovation development' })[key] ?? key,
};

@Component({
  imports: [EarlyMoveDrawer],
  template: `<qa-cycle-early-drawer [kind]="kind()" [(open)]="open" [timeline]="timeline" [state]="state()" [names]="names" (move)="moved.push($event)" />`,
})
class Host {
  readonly kind = signal<EarlyKind>('step-two');
  readonly open = signal(true);
  readonly timeline = T58;
  readonly state = signal<ReadState<EarlyReadiness | StepTwoReadiness> | null>({ status: 'ready', readiness: STEP_TWO });
  readonly names = NAMES;
  readonly moved: EarlyCellRef[][] = [];
}

let fixture: ComponentFixture<Host>;
const settle = async () => {
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
};
const armed = async () => {
  await new Promise((ok) => setTimeout(ok, CONFIRM_ARM_MS + 30));
  await settle();
};
const squash = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
const byTestId = (id: string, within: ParentNode = document) => within.querySelector(`[data-testid="${id}"]`);
const rows = () => [...document.querySelectorAll<HTMLElement>('[data-testid="early-group"]')];
const row = (name: RegExp) => rows().find((r) => name.test(r.textContent ?? ''))!;
const switchIn = (el: Element) => el.querySelector<HTMLButtonElement>('[role="switch"]')!;
const button = (name: RegExp) => [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => name.test(b.textContent?.trim() ?? '')) ?? null;
const mode = async (label: RegExp) => {
  const radio = [...document.querySelectorAll<HTMLLabelElement>('qa-segmented label')].find((l) => label.test(l.textContent ?? ''))!;
  radio.click();
  await settle();
};
/** The drawer renders in an overlay, outside the host element: read the whole page. */
const drawerText = () => squash(document.body);

describe('EarlyMoveDrawer, step 1 → 2', () => {
  beforeEach(async () => {
    fixture = TestBed.createComponent(Host);
    await settle();
  });

  it('says where the results leave from and whom they go to', () => {
    expect(drawerText()).toContain('From step 1');
    expect(drawerText()).toContain('to their science program now');
    expect(drawerText()).not.toContain('Lead assessors');
  });

  it('lists the programs by what was assessed; only ready groups can be picked', () => {
    expect(squash(row(/SP03/))).toContain('5 assessed');
    expect(squash(row(/SP03/))).toContain('Ready');
    expect(switchIn(row(/SP03/)).disabled).toBe(false);
    expect(switchIn(row(/SP02/)).disabled).toBe(true);
    // All its results already moved: shown as Moved, never pickable.
    expect(squash(row(/SP09/))).toContain('3 in step 2');
    expect(switchIn(row(/SP09/)).disabled).toBe(true);
    expect(drawerText()).not.toContain('resubmitted');
  });

  it('the counts are disjoint: "not assessed" and "would not finish" each show their own number, never added', () => {
    const sp02 = row(/SP02/);
    expect(squash(sp02)).toContain('1 assessed');
    expect(squash(byTestId('early-waiting', sp02))).toBe('2 not assessed');
    expect(squash(byTestId('early-would-not-finish', sp02))).toBe('1 would not finish');
    expect(squash(sp02)).not.toContain('3 not assessed');
  });

  it('a group held only by results that would not finish says so, with no "0 not assessed"', async () => {
    const cells = STEP_TWO.cells.map((c) => (c.programId === 2 ? { ...c, notAssessed: 0 } : c));
    fixture.componentInstance.state.set({ status: 'ready', readiness: { ...STEP_TWO, cells } });
    await settle();
    expect(byTestId('early-waiting', row(/SP02/))).toBeNull();
    expect(squash(byTestId('early-would-not-finish', row(/SP02/)))).toBe('1 would not finish');
    expect(switchIn(row(/SP02/)).disabled).toBe(true);
  });

  it('the hero is the sum of "assessed" over the chosen cells, and names the step the results enter', async () => {
    expect(squash(byTestId('early-hero'))).toContain('0 results selected');
    switchIn(row(/SP03/)).click();
    await settle();
    expect(squash(byTestId('early-total'))).toBe('5');
    expect(squash(byTestId('early-target'))).toBe('QA round 1 · Step 2 · Programs');
    // The other candidates of the timeline (6 assessed + 2 not assessed + 1 would not finish, minus the 5 chosen).
    expect(squash(byTestId('early-hero'))).toContain('The other 4 stay in step 1 until it closes');
    expect(squash(byTestId('early-hero'))).toContain('Assessors can no longer work on these results');
  });

  it('shows the irreversible warning before the move, with the hero count; nothing is sent until the admin says yes', async () => {
    switchIn(row(/SP03/)).click();
    await settle();
    expect(byTestId('early-confirm')).toBeNull();
    button(/^Move 5 results$/)!.click();
    await settle();
    expect(document.querySelector('[role="alertdialog"]')).not.toBeNull();
    expect(squash(byTestId('early-confirm'))).toBe('These 5 results close for the assessors and are sent to the program. This cannot be undone.');
    expect(fixture.componentInstance.moved).toEqual([]);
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

  it('"Go back" on the warning sends nothing', async () => {
    switchIn(row(/SP03/)).click();
    await settle();
    button(/^Move 5 results$/)!.click();
    await settle();
    await armed();
    button(/^Go back$/)!.click();
    await settle();
    expect(byTestId('early-confirm')).toBeNull();
    expect(fixture.componentInstance.moved).toEqual([]);
  });

  it('one result: the warning reads in the singular', async () => {
    const cells = STEP_TWO.cells.map((c) => (c.programId === 3 && c.resultTypeKey === 'innovation_development' ? { ...c, assessed: 1 } : c));
    fixture.componentInstance.state.set({ status: 'ready', readiness: { ...STEP_TWO, cells } });
    await settle();
    await mode(/Program and type/);
    switchIn(byTestId('early-cell-3|innovation_development')!).click();
    await settle();
    button(/^Move 1 result$/)!.click();
    await settle();
    expect(squash(byTestId('early-confirm'))).toBe('This 1 result closes for the assessors and is sent to the program. This cannot be undone.');
  });

  it.each([
    ['STEP_NOT_ASSESSORS', /only while step 1 is in progress/i],
    ['NO_PROGRAMS_STEP', /no programs step/i],
    ['WINDOW_CLOSED', /last step of this timeline has closed/i],
    ['CYCLE_CLOSED', /cycle is closed/i],
    ['A_REASON_ADDED_LATER', /cannot move early right now/i],
  ] as const)('available:false with %s: the reason shows as text and the move is hidden', async (reason, words) => {
    fixture.componentInstance.state.set({ status: 'ready', readiness: { ...STEP_TWO, available: false, reason: reason as StepTwoReadiness['reason'] } });
    await settle();
    expect(squash(byTestId('early-unavailable'))).toMatch(words);
    expect(drawerText()).not.toContain(reason);
    expect(document.querySelector('[role="switch"]')).toBeNull();
    expect(button(/^Move/)).toBeNull();
    expect(button(/^Close$/)).not.toBeNull();
  });

  it('program × type: a switch only on ready cells; a dashed cell says what holds it, each count apart', async () => {
    await mode(/Program and type/);
    const table = document.querySelector('table')!;
    expect(table.querySelectorAll('[role="switch"]').length).toBe(2);
    const held = byTestId('early-cell-2|policy_change')!;
    // 1 assessed of its 4 candidates.
    expect(squash(held)).toContain('1/4');
    expect(squash(held)).toContain('1 assessed, 2 not assessed, 1 would not finish');
    expect(squash(byTestId('early-cell-9|innovation_development'))).toContain('3 already in step 2');
    switchIn(byTestId('early-cell-3|policy_change')!).click();
    await settle();
    expect(squash(byTestId('early-total'))).toBe('3');
  });

  // A phone (or large text) has no room for one column per result type: the matrix stacks by its own width, and then
  // the column headers are out of sight, so every cell names its result type itself.
  it('program × type can stack on a narrow drawer: each cell carries its result type, and empty cells step aside', async () => {
    await mode(/Program and type/);
    const table = document.querySelector('table')!;
    expect(table.closest('[data-testid="early-matrix"]')?.classList.contains('@container')).toBe(true);
    // No fixed width that a phone cannot give.
    expect(table.className).not.toMatch(/(^|\s)min-w-\[560px\]/);
    const cell = (key: string) => byTestId('early-cell-' + key)!.closest('td')!;
    expect(squash(byTestId('early-cell-type', cell('2|policy_change')))).toBe('Policy change');
    expect(squash(byTestId('early-cell-type', cell('3|innovation_development')))).toBe('Innovation development');
    // Stacked, the column headers are not rendered, so the label is what a screen reader hears too: never aria-hidden.
    expect(byTestId('early-cell-type', cell('2|policy_change'))?.hasAttribute('aria-hidden')).toBe(false);
    // SP02 has no innovation_development results: stacked, that cell is not listed.
    const empty = [...table.querySelectorAll('td')].filter((td) => /No results/.test(td.textContent ?? ''));
    expect(empty.length).toBe(2);
    for (const td of empty) expect(td.dataset['empty']).toBe('true');
    // Still a table for assistive tech, whatever the layout.
    expect(table.getAttribute('role')).toBe('table');
    expect(table.querySelectorAll('[role="columnheader"]').length).toBe(3);
    expect(table.querySelectorAll('[role="rowheader"]').length).toBe(3);
  });

  it('drops the pick when a chosen cell is no longer ready after the matrix is read again (409 re-read)', async () => {
    switchIn(row(/SP03/)).click();
    await settle();
    expect(squash(byTestId('early-total'))).toBe('5');
    const cells = STEP_TWO.cells.map((c) => (c.programId === 3 && c.resultTypeKey === 'policy_change' ? { ...c, assessed: 2, notAssessed: 1, ready: false } : c));
    fixture.componentInstance.state.set({ status: 'ready', readiness: { ...STEP_TWO, cells } });
    await settle();
    expect(squash(byTestId('early-hero'))).toContain('0 results selected');
  });

  it('explains how the move ends round 1 for what it takes', () => {
    expect(drawerText()).toContain('returned to the program when they have a comment, quality assessed when they do not');
  });
});

describe('EarlyMoveDrawer, step 2 → 3 while step 1 is in force (by-move window)', () => {
  beforeEach(async () => {
    fixture = TestBed.createComponent(Host);
    fixture.componentInstance.kind.set('step-three');
    fixture.componentInstance.state.set({ status: 'ready', readiness: CHAINED });
    await settle();
  });

  it('a group not in step 2 yet shows as not movable, whatever its counts say; the one in step 2 is ready', () => {
    expect(squash(byTestId('early-held', row(/SP02/)))).toBe('Waits for step 2');
    expect(squash(row(/SP02/))).not.toContain('Ready');
    expect(switchIn(row(/SP02/)).disabled).toBe(true);
    expect(squash(row(/SP03/))).toContain('Ready');
    expect(switchIn(row(/SP03/)).disabled).toBe(false);
  });

  it('program × type: no switch on the cell that waits for step 2, and it says so', async () => {
    await mode(/Program and type/);
    expect(document.querySelectorAll('table [role="switch"]').length).toBe(1);
    const held = byTestId('early-cell-2|policy_change')!;
    expect(switchIn(held)).toBeNull();
    // Its one result is back (1/1), so the count alone would read as ready: the cell says what it waits for, in sight.
    expect(squash(byTestId('early-cell-held', held))).toContain('Waits for step 2');
    expect(held.querySelector('[aria-hidden="true"]')?.textContent ?? '').not.toContain('1/1');
    // And in full for a screen reader.
    expect(squash(held)).toContain('SP02, Policy change: 1 resubmitted, waits for step 2 to open');
    expect(switchIn(byTestId('early-cell-3|policy_change')!)).not.toBeNull();
  });

  it('the result type holding a cell that waits for step 2 is not a ready group; only the cell in step 2 moves', async () => {
    await mode(/Result type/);
    expect(switchIn(row(/Policy change/)).disabled).toBe(true);
    await mode(/Program and type/);
    switchIn(byTestId('early-cell-3|policy_change')!).click();
    await settle();
    expect(squash(byTestId('early-total'))).toBe('2');
    button(/^Move 2 results$/)!.click();
    await settle();
    // The step 2 → 3 question keeps its own words.
    expect(squash(byTestId('early-confirm'))).toBe('Move 2 results to step 3 now? Programs can no longer respond on them. This cannot be undone.');
    await armed();
    button(/^Yes, move results$/)!.click();
    await settle();
    expect(fixture.componentInstance.moved).toEqual([[{ programId: 3, resultTypeKey: 'policy_change' }]]);
  });

  it('outside the window (no cell carries inStepTwo) nothing is held: both groups are ready as before', async () => {
    const cells = CHAINED.cells.map(({ inStepTwo: _drop, ...c }) => c);
    fixture.componentInstance.state.set({ status: 'ready', readiness: { ...CHAINED, cells } });
    await settle();
    expect(byTestId('early-held')).toBeNull();
    expect(switchIn(row(/SP02/)).disabled).toBe(false);
    expect(switchIn(row(/SP03/)).disabled).toBe(false);
  });
});
