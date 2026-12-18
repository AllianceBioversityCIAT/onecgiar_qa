import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { EarlyReadiness } from '../../../core/api/loads.models';
import { EarlyMove, EarlyReadState } from './early-move';
import { EarlyReadyStrip } from './early-ready-strip';

// @akili-spec changes/move-ahead-early (front contract § 1: the ready strip of the step-2 card)
const readiness = (over: Partial<EarlyReadiness> = {}): EarlyReadiness => ({
  available: true,
  target: { round: 2, stepPosition: 3, stepName: 'QA open for Lead Assessors' },
  cells: [
    { programId: 2, programCode: 'SP02', resultTypeKey: 'policy_change', resubmitted: 1, carried: 0, waiting: 1, moved: 0, ready: false },
    { programId: 3, programCode: 'SP03', resultTypeKey: 'innovation_development', resubmitted: 2, carried: 0, waiting: 0, moved: 0, ready: true },
  ],
  totals: { resubmitted: 3, carried: 0, waiting: 1, moved: 0 },
  ...over,
});

class FakeEarly {
  readonly state = signal<EarlyReadState | null>(null);
  readonly canMove = signal(true);
  ensure = vi.fn(async () => undefined);
  read = vi.fn(async () => undefined);
  openDrawerFor = vi.fn();
  stateOf = () => this.state();
}

describe('EarlyReadyStrip', () => {
  let early: FakeEarly;
  let fixture: ComponentFixture<EarlyReadyStrip>;
  const el = () => fixture.nativeElement as HTMLElement;
  const text = () => el().textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const squashText = (n: Element | null) => n?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
  const button = (name: RegExp) => [...el().querySelectorAll('button')].find((b) => name.test(b.textContent ?? '')) ?? null;

  async function render(state: EarlyReadState | null): Promise<void> {
    early.state.set(state);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  beforeEach(() => {
    early = new FakeEarly();
    TestBed.configureTestingModule({ providers: [{ provide: EarlyMove, useValue: early }] });
    fixture = TestBed.createComponent(EarlyReadyStrip);
    fixture.componentRef.setInput('apiId', 58);
  });

  it('reads the matrix when the step-2 card shows', async () => {
    await render(null);
    expect(early.ensure).toHaveBeenCalledWith(58);
  });

  it('shows a skeleton in the shape of the strip while it loads', async () => {
    await render({ status: 'loading', readiness: null });
    const loading = el().querySelector('qa-loading[role="status"]');
    expect(loading?.textContent).toMatch(/checking which groups are ready/i);
    expect(el().querySelector('[data-testid="early-strip-skeleton"]')).not.toBeNull();
    expect(button(/move ahead early/i)).toBeNull();
  });

  it('says how many groups are ready and how many are not resubmitted, and opens the drawer', async () => {
    await render({ status: 'ready', readiness: readiness() });
    // SP03 x innovation is the only ready cell, and it is SP03 whole and innovation whole: one group, not two (Santi 14-dic).
    expect(text()).toContain('1 group ready');
    expect(text()).not.toContain('2 groups ready');
    expect(squashText(el().querySelector('[data-testid="early-strip-whole"]'))).toBe('1 whole program · 1 whole result type');
    // The strip's "not resubmitted" is the whole timeline's; per group it is in the drawer (Santi, 14-dic).
    expect(text()).toContain('1 not resubmitted in this timeline');
    const move = button(/move ahead early/i)!;
    expect(move.disabled).toBe(false);
    move.click();
    expect(early.openDrawerFor).toHaveBeenCalledWith(58);
  });

  it('while a load runs or the cycle is read only, the button says it is unavailable but keeps the focus, and opens nothing', async () => {
    // An accepted move starts a load, then the drawer closes and hands the focus back to this button: a natively
    // disabled button cannot take it and the focus fell to <body> (review 14-dic). aria-disabled keeps it focusable.
    early.canMove.set(false);
    await render({ status: 'ready', readiness: readiness() });
    const move = button(/move ahead early/i)!;
    move.focus();
    expect(document.activeElement).toBe(move);
    expect(move.getAttribute('aria-disabled')).toBe('true');
    move.click();
    expect(early.openDrawerFor).not.toHaveBeenCalled();
  });

  it('the button is announced as available again once the move can run', async () => {
    early.canMove.set(false);
    await render({ status: 'ready', readiness: readiness() });
    early.canMove.set(true);
    await render({ status: 'ready', readiness: readiness() });
    expect(button(/move ahead early/i)!.hasAttribute('aria-disabled')).toBe(false);
  });

  it('shows the reason and hides the move when it is not available', async () => {
    await render({ status: 'ready', readiness: readiness({ available: false, reason: 'ROUND_ONE_OPEN', roundOneOpen: 3 }) });
    expect(text()).toContain('Step 1 is still closing 3 results');
    expect(button(/move ahead early/i)).toBeNull();
  });

  it('says nothing is ready yet without offering the move', async () => {
    const notReady = readiness({ cells: [readiness().cells[0]], totals: { resubmitted: 1, carried: 0, waiting: 1, moved: 0 } });
    await render({ status: 'ready', readiness: notReady });
    expect(text()).toMatch(/no group is fully resubmitted yet/i);
    expect(text()).toContain('1 not resubmitted in this timeline');
    expect(button(/move ahead early/i)).toBeNull();
  });

  it('says nothing is left to move when every candidate already moved (never "no group resubmitted")', async () => {
    const allMoved = readiness({
      cells: [{ programId: 3, programCode: 'SP03', resultTypeKey: 'policy_change', resubmitted: 0, carried: 0, waiting: 0, moved: 3, ready: false }],
      totals: { resubmitted: 0, carried: 0, waiting: 0, moved: 3 },
    });
    await render({ status: 'ready', readiness: allMoved });
    expect(text()).toContain('3 moved ahead to step 3');
    expect(text()).toMatch(/nothing left to move/i);
    expect(text()).not.toMatch(/no group is fully resubmitted/i);
    expect(button(/move ahead early/i)).toBeNull();
  });

  it('says nothing is left to move when the matrix has no cells', async () => {
    await render({ status: 'ready', readiness: readiness({ cells: [], totals: { resubmitted: 0, carried: 0, waiting: 0, moved: 0 } }) });
    expect(text()).toMatch(/nothing left to move/i);
    expect(text()).not.toMatch(/no group is fully resubmitted/i);
  });

  it.each([
    ['no group ready', () => readiness({ cells: [readiness().cells[0]], totals: { resubmitted: 1, carried: 0, waiting: 1, moved: 0 } })],
    ['the move not available', () => readiness({ available: false, reason: 'ROUND_ONE_OPEN', roundOneOpen: 3 })],
    ['nothing left to move', () => readiness({ cells: [], totals: { resubmitted: 0, carried: 0, waiting: 0, moved: 0 } })],
  ])('with %s, a Refresh link reads the matrix again', async (_label, state) => {
    await render({ status: 'ready', readiness: state() });
    const refresh = button(/^refresh$/i)!;
    expect(refresh).not.toBeNull();
    refresh.click();
    expect(early.read).toHaveBeenCalledWith(58);
  });

  it('Refresh spins while the re-read runs, with the last answer kept on screen', async () => {
    const notReady = readiness({ cells: [readiness().cells[0]], totals: { resubmitted: 1, carried: 0, waiting: 1, moved: 0 } });
    await render({ status: 'loading', readiness: notReady });
    expect(el().querySelector('[data-testid="early-strip-skeleton"]')).toBeNull();
    expect(text()).toMatch(/no group is fully resubmitted yet/i);
    expect(el().querySelector('[aria-busy="true"]')).not.toBeNull();
    const refresh = button(/^refresh$/i)!;
    expect(refresh.disabled).toBe(true);
    expect(refresh.getAttribute('aria-busy')).toBe('true');
  });

  it('offers no Refresh when the move itself is offered', async () => {
    await render({ status: 'ready', readiness: readiness() });
    expect(button(/^refresh$/i)).toBeNull();
  });

  it('counts what already moved ahead to step 3', async () => {
    await render({ status: 'ready', readiness: readiness({ totals: { resubmitted: 3, carried: 0, waiting: 1, moved: 4 } }) });
    expect(text()).toContain('4 moved ahead to step 3');
  });

  it('shows a read error as an alert with a retry that reads again', async () => {
    await render({ status: 'error', message: 'Readiness is unavailable: the Reporting Tool is not answering.', retry: true });
    const alert = el().querySelector('[role="alert"]');
    expect(alert?.textContent).toContain('Readiness is unavailable');
    button(/try again/i)!.click();
    expect(early.read).toHaveBeenCalledWith(58);
  });

  it('offers no retry when retrying cannot help (catalog missing)', async () => {
    await render({ status: 'error', message: 'No QA fields', retry: false });
    expect(el().querySelector('[role="alert"]')?.textContent).toContain('No QA fields');
    expect(button(/try again/i)).toBeNull();
    expect(button(/move ahead early/i)).toBeNull();
  });
});

// @akili-spec changes/round-two-move-existing-only (RTM-R-5, RTM-R-6, RTM-R-7, DD-8)
describe('EarlyReadyStrip, catch-up on the Lead card', () => {
  /** SP03 x policy change: 2 back, 1 waiting, server ready (RTM-R-6 scenario); SP03 x innovation: nothing back. */
  const CATCH_UP = readiness({
    cells: [
      { programId: 3, programCode: 'SP03', resultTypeKey: 'policy_change', resubmitted: 2, carried: 0, waiting: 1, moved: 0, ready: true },
      { programId: 3, programCode: 'SP03', resultTypeKey: 'innovation_development', resubmitted: 0, carried: 0, waiting: 1, moved: 0, ready: false },
    ],
    totals: { resubmitted: 2, carried: 0, waiting: 2, moved: 0 },
  });
  let early: FakeEarly;
  let fixture: ComponentFixture<EarlyReadyStrip>;
  let landRead: () => void;
  const el = () => fixture.nativeElement as HTMLElement;
  const text = () => el().textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const button = (name: RegExp) => [...el().querySelectorAll('button')].find((b) => name.test(b.textContent ?? '')) ?? null;
  const settle = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };

  beforeEach(() => {
    early = new FakeEarly();
    // The fresh read of this mount: it lands only when the test says so.
    early.read = vi.fn(() => new Promise<undefined>((ok) => (landRead = () => ok(undefined))));
    TestBed.configureTestingModule({ providers: [{ provide: EarlyMove, useValue: early }] });
    fixture = TestBed.createComponent(EarlyReadyStrip);
    fixture.componentRef.setInput('apiId', 58);
    fixture.componentRef.setInput('kind', 'catch-up');
  });

  it('reads fresh on mount (read, never ensure) and shows the skeleton over a cached answer until it lands', async () => {
    // The step-2 strip's answer is already cached for this timeline.
    early.state.set({ status: 'ready', readiness: CATCH_UP });
    await settle();
    expect(early.read).toHaveBeenCalledWith(58);
    expect(early.ensure).not.toHaveBeenCalled();
    expect(el().querySelector('[data-testid="early-strip-skeleton"]')).not.toBeNull();
    expect(text()).not.toContain('group ready');
    expect(button(/bring into round 2/i)).toBeNull();
    landRead();
    await settle();
    expect(el().querySelector('[data-testid="early-strip-skeleton"]')).toBeNull();
    expect(text()).toContain('1 group ready');
  });

  it('"Bring into round 2" opens the step-three mover with the catch-up flag, and the line of whole groups is hidden', async () => {
    early.state.set({ status: 'ready', readiness: CATCH_UP });
    await settle();
    landRead();
    await settle();
    expect(button(/move ahead early/i)).toBeNull();
    expect(el().querySelector('[data-testid="early-strip-whole"]')).toBeNull();
    expect(text()).not.toMatch(/whole program|whole result type/i);
    button(/bring into round 2/i)!.click();
    expect(early.openDrawerFor).toHaveBeenCalledWith(58, true);
  });

  it('says nothing has resubmitted yet with Refresh, from the catch-up copy', async () => {
    const nothingBack = readiness({
      cells: [{ programId: 3, programCode: 'SP03', resultTypeKey: 'policy_change', resubmitted: 0, carried: 0, waiting: 2, moved: 0, ready: false }],
      totals: { resubmitted: 0, carried: 0, waiting: 2, moved: 0 },
    });
    early.state.set({ status: 'ready', readiness: nothingBack });
    await settle();
    landRead();
    await settle();
    expect(text()).toContain('No group has resubmitted results yet');
    expect(button(/^refresh$/i)).not.toBeNull();
    expect(button(/bring into round 2/i)).toBeNull();
  });

  it('the step-three strip still opens the drawer without the flag and keeps its whole-groups line', async () => {
    const step3 = TestBed.createComponent(EarlyReadyStrip);
    step3.componentRef.setInput('apiId', 58);
    early.state.set({ status: 'ready', readiness: readiness() });
    step3.detectChanges();
    await step3.whenStable();
    step3.detectChanges();
    const root = step3.nativeElement as HTMLElement;
    expect(root.querySelector('[data-testid="early-strip-whole"]')).not.toBeNull();
    [...root.querySelectorAll('button')].find((b) => /move ahead early/i.test(b.textContent ?? ''))!.click();
    expect(early.openDrawerFor).toHaveBeenCalledWith(58);
    expect(early.openDrawerFor).not.toHaveBeenCalledWith(58, true);
  });
});
