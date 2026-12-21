import { computed, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Cycle } from '../../../core/api/cycles.models';
import { Toasts } from '../../../core/http/toasts';
import { CycleLoads } from './cycle-loads';
import { CycleStore, TimelineSaveOutcome } from './cycle-store';
import { CycleView } from './cycle-view';
import { EarlyMove } from './early-move';
import { RoundTwoChoice } from './round-two-choice';
import { EarlyMoveDrawer } from './early-move-drawer';
import { StepTwoMove } from './step-two-move';

// @akili-spec changes/cycle-reporting-phase
/** Only what the view reads; the PRMS phase call is the one the tests steer. */
class FakeStore {
  readonly state = signal<'ready' | 'no-cycle'>('ready');
  readonly cycle = signal<Cycle | null>(null);
  readonly reportingPhaseId = computed(() => this.cycle()?.reportingPhaseId ?? null);
  readonly reportingIpsrPhaseId = computed(() => this.cycle()?.reportingIpsrPhaseId ?? null);
  readonly draft = signal<Cycle | null>(null);
  readonly canWrite = signal(true);
  readonly timelines = signal([]);
  readonly official = signal(null);
  readonly subTimelines = signal([]);
  readonly missingCatalogs = signal([]);
  readonly catalogs = signal({ programs: [], types: [] });
  readonly newCycleYear = signal(2026);
  readonly listed = signal(0);
  readonly starting = signal(false);
  readonly startError = signal('');
  readonly loadError = signal('');
  readonly defaults = signal([]);
  readonly programOptions = signal([]);
  readonly typeOptions = signal([]);
  load = vi.fn(async () => true);
  setReportingPhase = vi.fn(async (_v: number | null): Promise<TimelineSaveOutcome> => ({ ok: true }));
  setReportingIpsrPhase = vi.fn(async (_v: number | null): Promise<TimelineSaveOutcome> => ({ ok: true }));
}

class FakeLoads {
  readonly active = signal(null);
  readonly finished = signal(null);
  readonly starting = signal(false);
  readonly running = signal(false);
  readonly earlyTimelines = signal<ReadonlySet<number>>(new Set());
  readonly roundTwoLoaded = signal<ReadonlyMap<number, number>>(new Map());
  resume = vi.fn();
}

/** The early-move store, idle: nothing open, nothing read. */
class FakeEarly {
  readonly open = signal(false);
  readonly timeline = signal(null);
  readonly catchUp = signal(false);
  readonly moving = signal(false);
  readonly error = signal(null);
  readonly canMove = signal(true);
  readonly movedTimelines = signal<ReadonlySet<number>>(new Set());
  stateOf = vi.fn(() => null);
  ensure = vi.fn();
  read = vi.fn();
  move = vi.fn();
  openDrawerFor = vi.fn();
}

const cycle = (reportingPhaseId: number | null): Cycle => ({ id: 1, name: '2026 cycle', status: 'active', reportingPhaseId }) as Cycle;

describe('CycleView PRMS phase', () => {
  let store: FakeStore;
  let toast: { error: ReturnType<typeof vi.fn> };
  let fixture: ComponentFixture<CycleView>;

  const q = (id: string) => fixture.nativeElement.querySelector(`[data-testid=${id}]`) as HTMLElement | null;
  const input = () => q('cycle-reporting-phase-input') as HTMLInputElement;
  const settle = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  async function mount(c: Cycle | null, draft: Cycle | null = null): Promise<void> {
    store.cycle.set(c);
    store.draft.set(draft);
    store.state.set(c ? 'ready' : 'no-cycle');
    fixture = TestBed.createComponent(CycleView);
    await settle();
  }
  async function type(value: string): Promise<void> {
    input().value = value;
    input().dispatchEvent(new Event('input'));
    await settle();
  }
  async function press(id: string): Promise<void> {
    q(id)!.click();
    await settle();
  }

  beforeEach(() => {
    store = new FakeStore();
    toast = { error: vi.fn() };
    TestBed.overrideComponent(CycleView, {
      set: { providers: [{ provide: CycleStore, useValue: store }, { provide: CycleLoads, useClass: FakeLoads }, { provide: EarlyMove, useClass: FakeEarly }, { provide: StepTwoMove, useClass: FakeEarly }, RoundTwoChoice] },
    });
    TestBed.configureTestingModule({ providers: [{ provide: Toasts, useValue: toast }] });
  });

  it('shows the stored phase and an Edit button', async () => {
    await mount(cycle(36));
    expect(q('cycle-reporting-phase-value')!.textContent).toContain('36');
    expect(q('cycle-reporting-phase-edit')!.textContent).toContain('Edit');
  });

  it('shows "Not set" when the cycle has no phase', async () => {
    await mount(cycle(null));
    expect(q('cycle-reporting-phase-value')!.textContent).toContain('Not set');
  });

  it('Edit opens a labelled input described by the help text', async () => {
    await mount(cycle(null));
    await press('cycle-reporting-phase-edit');
    const label = fixture.nativeElement.querySelector('label[for=cycle-phase-input]') as HTMLElement;
    expect(label.textContent).toContain('PRMS phase');
    const help = fixture.nativeElement.querySelector(`#${input().getAttribute('aria-describedby')!.split(' ')[0]}`) as HTMLElement;
    expect(help.textContent).toContain('The number after phase= in the PRMS address of a result.');
  });

  it('keeps only digits in the input', async () => {
    await mount(cycle(null));
    await press('cycle-reporting-phase-edit');
    await type('ab');
    expect(input().value).toBe('');
    await type('3x7');
    expect(input().value).toBe('37');
  });

  it('Save sends the number, closes the form and shows the new value', async () => {
    await mount(cycle(36));
    store.setReportingPhase.mockImplementation(async (v) => {
      store.cycle.set(cycle(v));
      return { ok: true };
    });
    await press('cycle-reporting-phase-edit');
    await type('37');
    await press('cycle-reporting-phase-save');
    expect(store.setReportingPhase).toHaveBeenCalledExactlyOnceWith(37);
    expect(q('cycle-reporting-phase-input')).toBeNull();
    expect(q('cycle-reporting-phase-value')!.textContent).toContain('37');
  });

  it('Save while pending is disabled and sends nothing twice', async () => {
    await mount(cycle(null));
    let release!: (o: TimelineSaveOutcome) => void;
    store.setReportingPhase.mockImplementation(() => new Promise((r) => (release = r)));
    await press('cycle-reporting-phase-edit');
    await type('37');
    await press('cycle-reporting-phase-save');
    expect((q('cycle-reporting-phase-save') as HTMLButtonElement).disabled).toBe(true);
    await press('cycle-reporting-phase-save');
    expect(store.setReportingPhase).toHaveBeenCalledTimes(1);
    release({ ok: true });
    await settle();
  });

  it('Clear sends null and shows "Not set"', async () => {
    await mount(cycle(36));
    store.setReportingPhase.mockImplementation(async (v) => {
      store.cycle.set(cycle(v));
      return { ok: true };
    });
    await press('cycle-reporting-phase-edit');
    await press('cycle-reporting-phase-clear');
    expect(store.setReportingPhase).toHaveBeenCalledExactlyOnceWith(null);
    expect(q('cycle-reporting-phase-value')!.textContent).toContain('Not set');
  });

  it('Cancel makes no call and keeps the previous value', async () => {
    await mount(cycle(36));
    await press('cycle-reporting-phase-edit');
    await type('99');
    await press('cycle-reporting-phase-cancel');
    expect(store.setReportingPhase).not.toHaveBeenCalled();
    expect(q('cycle-reporting-phase-value')!.textContent).toContain('36');
  });

  it('a field refusal shows under the input, keeps the typed value and raises no toast', async () => {
    await mount(cycle(36));
    store.setReportingPhase.mockResolvedValue({
      ok: false,
      message: 'Validation failed.',
      fields: [{ field: 'reportingPhaseId', code: 'INVALID', message: 'Enter a whole number above 0.' }],
    });
    await press('cycle-reporting-phase-edit');
    await type('0');
    await press('cycle-reporting-phase-save');
    expect(q('cycle-reporting-phase-error')!.textContent).toContain('Enter a whole number above 0.');
    expect(input().value).toBe('0');
    expect(input().getAttribute('aria-invalid')).toBe('true');
    expect(input().getAttribute('aria-describedby')).toContain(q('cycle-reporting-phase-error')!.id);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('a server error without fields raises the toast and keeps the stored value', async () => {
    await mount(cycle(36));
    store.setReportingPhase.mockResolvedValue({ ok: false, message: 'Server down.', fields: [] });
    await press('cycle-reporting-phase-edit');
    await type('37');
    await press('cycle-reporting-phase-save');
    expect(toast.error).toHaveBeenCalledWith('Server down.');
    expect(q('cycle-reporting-phase-error')).toBeNull();
    expect(q('cycle-reporting-phase-value')!.textContent).toContain('36');
    expect(q('cycle-reporting-phase-input')).toBeNull();
  });

  it('shows no phase row without an active cycle, even with a draft', async () => {
    await mount(null, { id: 2, name: '2027 cycle', status: 'draft', reportingPhaseId: 40 } as Cycle);
    expect(q('cycle-reporting-phase')).toBeNull();
  });
});

// @akili-spec bugfix/open-in-reporting-ipsr
const ipsrCycle = (reportingPhaseId: number | null, reportingIpsrPhaseId: number | null): Cycle =>
  ({ id: 1, name: '2026 cycle', status: 'active', reportingPhaseId, reportingIpsrPhaseId }) as Cycle;

describe('CycleView PRMS IPSR phase', () => {
  let store: FakeStore;
  let toast: { error: ReturnType<typeof vi.fn> };
  let fixture: ComponentFixture<CycleView>;

  const q = (id: string) => fixture.nativeElement.querySelector(`[data-testid=${id}]`) as HTMLElement | null;
  const input = () => q('cycle-reporting-ipsr-phase-input') as HTMLInputElement;
  const settle = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  async function mount(c: Cycle | null): Promise<void> {
    store.cycle.set(c);
    store.state.set(c ? 'ready' : 'no-cycle');
    fixture = TestBed.createComponent(CycleView);
    await settle();
  }
  async function type(value: string): Promise<void> {
    input().value = value;
    input().dispatchEvent(new Event('input'));
    await settle();
  }
  async function press(id: string): Promise<void> {
    q(id)!.click();
    await settle();
  }

  beforeEach(() => {
    store = new FakeStore();
    toast = { error: vi.fn() };
    TestBed.overrideComponent(CycleView, {
      set: { providers: [{ provide: CycleStore, useValue: store }, { provide: CycleLoads, useClass: FakeLoads }, { provide: EarlyMove, useClass: FakeEarly }, { provide: StepTwoMove, useClass: FakeEarly }, RoundTwoChoice] },
    });
    TestBed.configureTestingModule({ providers: [{ provide: Toasts, useValue: toast }] });
  });

  it('shows the IPSR phase beside the PRMS phase, each with its own value', async () => {
    await mount(ipsrCycle(36, 9));
    expect(q('cycle-reporting-phase-value')!.textContent).toContain('36');
    expect(q('cycle-reporting-ipsr-phase-value')!.textContent).toContain('9');
    expect(q('cycle-reporting-ipsr-phase-value')!.textContent).not.toContain('36');
    expect(q('cycle-reporting-ipsr-phase-edit')!.textContent).toContain('Edit');
  });

  it('shows "Not set" when the cycle has no IPSR phase', async () => {
    await mount(ipsrCycle(36, null));
    expect(q('cycle-reporting-ipsr-phase-value')!.textContent).toContain('Not set');
  });

  it('Edit opens a labelled input described by the help text', async () => {
    await mount(ipsrCycle(36, null));
    await press('cycle-reporting-ipsr-phase-edit');
    const label = fixture.nativeElement.querySelector('label[for=cycle-ipsr-phase-input]') as HTMLElement;
    expect(label.textContent).toContain('PRMS IPSR phase');
    const help = fixture.nativeElement.querySelector(`#${input().getAttribute('aria-describedby')!.split(' ')[0]}`) as HTMLElement;
    expect(help.textContent).toContain('The phase= number of Innovation Packages in PRMS (IPSR)');
  });

  it('keeps only digits in the input', async () => {
    await mount(ipsrCycle(null, null));
    await press('cycle-reporting-ipsr-phase-edit');
    await type('ab');
    expect(input().value).toBe('');
    await type('3x7');
    expect(input().value).toBe('37');
  });

  it('an empty input is blocked with a message and sends nothing', async () => {
    await mount(ipsrCycle(null, null));
    await press('cycle-reporting-ipsr-phase-edit');
    await press('cycle-reporting-ipsr-phase-save');
    expect(store.setReportingIpsrPhase).not.toHaveBeenCalled();
    expect(q('cycle-reporting-ipsr-phase-error')!.textContent).toContain('Enter the PRMS IPSR phase number');
  });

  it('Save sends the number, closes the form and shows the new value', async () => {
    await mount(ipsrCycle(36, 9));
    store.setReportingIpsrPhase.mockImplementation(async (v) => {
      store.cycle.set(ipsrCycle(36, v));
      return { ok: true };
    });
    await press('cycle-reporting-ipsr-phase-edit');
    await type('12');
    await press('cycle-reporting-ipsr-phase-save');
    expect(store.setReportingIpsrPhase).toHaveBeenCalledExactlyOnceWith(12);
    expect(q('cycle-reporting-ipsr-phase-input')).toBeNull();
    expect(q('cycle-reporting-ipsr-phase-value')!.textContent).toContain('12');
    expect(q('cycle-reporting-phase-value')!.textContent).toContain('36');
  });

  it('Save while pending is disabled and sends nothing twice', async () => {
    await mount(ipsrCycle(null, null));
    let release!: (o: TimelineSaveOutcome) => void;
    store.setReportingIpsrPhase.mockImplementation(() => new Promise((r) => (release = r)));
    await press('cycle-reporting-ipsr-phase-edit');
    await type('12');
    await press('cycle-reporting-ipsr-phase-save');
    expect((q('cycle-reporting-ipsr-phase-save') as HTMLButtonElement).disabled).toBe(true);
    await press('cycle-reporting-ipsr-phase-save');
    expect(store.setReportingIpsrPhase).toHaveBeenCalledTimes(1);
    release({ ok: true });
    await settle();
  });

  it('Clear sends null and shows "Not set"', async () => {
    await mount(ipsrCycle(36, 9));
    store.setReportingIpsrPhase.mockImplementation(async (v) => {
      store.cycle.set(ipsrCycle(36, v));
      return { ok: true };
    });
    await press('cycle-reporting-ipsr-phase-edit');
    await press('cycle-reporting-ipsr-phase-clear');
    expect(store.setReportingIpsrPhase).toHaveBeenCalledExactlyOnceWith(null);
    expect(q('cycle-reporting-ipsr-phase-value')!.textContent).toContain('Not set');
  });

  it('Cancel makes no call and keeps the previous value', async () => {
    await mount(ipsrCycle(36, 9));
    await press('cycle-reporting-ipsr-phase-edit');
    await type('99');
    await press('cycle-reporting-ipsr-phase-cancel');
    expect(store.setReportingIpsrPhase).not.toHaveBeenCalled();
    expect(q('cycle-reporting-ipsr-phase-value')!.textContent).toContain('9');
  });

  it('a field refusal shows under the input, keeps the typed value and raises no toast', async () => {
    await mount(ipsrCycle(36, 9));
    store.setReportingIpsrPhase.mockResolvedValue({
      ok: false,
      message: 'Validation failed.',
      fields: [{ field: 'reportingIpsrPhaseId', code: 'INVALID', message: 'Enter a whole number above 0.' }],
    });
    await press('cycle-reporting-ipsr-phase-edit');
    await type('0');
    await press('cycle-reporting-ipsr-phase-save');
    expect(q('cycle-reporting-ipsr-phase-error')!.textContent).toContain('Enter a whole number above 0.');
    expect(input().value).toBe('0');
    expect(input().getAttribute('aria-invalid')).toBe('true');
    expect(input().getAttribute('aria-describedby')).toContain(q('cycle-reporting-ipsr-phase-error')!.id);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('a server error without fields raises the toast and keeps the stored value', async () => {
    await mount(ipsrCycle(36, 9));
    store.setReportingIpsrPhase.mockResolvedValue({ ok: false, message: 'Server down.', fields: [] });
    await press('cycle-reporting-ipsr-phase-edit');
    await type('12');
    await press('cycle-reporting-ipsr-phase-save');
    expect(toast.error).toHaveBeenCalledWith('Server down.');
    expect(q('cycle-reporting-ipsr-phase-error')).toBeNull();
    expect(q('cycle-reporting-ipsr-phase-value')!.textContent).toContain('9');
    expect(q('cycle-reporting-ipsr-phase-input')).toBeNull();
  });

  it('shows no IPSR row without an active cycle', async () => {
    await mount(null);
    expect(q('cycle-reporting-ipsr-phase')).toBeNull();
  });
});

// @akili-spec changes/move-ahead-early-step-two (front contract § 1-2: the step-1 strip's drawer; § 5: the chain)
describe('CycleView: the two early moves', () => {
  let store: FakeStore;
  let early: FakeEarly;
  let stepTwo: FakeEarly;
  let fixture: ComponentFixture<CycleView>;
  const T58 = { id: 't58', apiId: 58, name: 'December batch' };
  const CELLS = [{ programId: 3, resultTypeKey: 'policy_change' }];
  const drawers = () => fixture.debugElement.queryAll(By.directive(EarlyMoveDrawer)).map((d) => d.componentInstance as EarlyMoveDrawer);
  const drawerOf = (kind: string) => drawers().find((d) => d.kind() === kind)!;
  const settle = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };

  beforeEach(async () => {
    store = new FakeStore();
    early = new FakeEarly();
    stepTwo = new FakeEarly();
    stepTwo.timeline.set(T58 as never);
    stepTwo.move.mockResolvedValue(true);
    TestBed.overrideComponent(CycleView, {
      set: { providers: [{ provide: CycleStore, useValue: store }, { provide: CycleLoads, useClass: FakeLoads }, { provide: EarlyMove, useValue: early }, { provide: StepTwoMove, useValue: stepTwo }, RoundTwoChoice] },
    });
    TestBed.configureTestingModule({ providers: [{ provide: Toasts, useValue: { error: vi.fn() } }] });
    store.cycle.set(cycle(null));
    fixture = TestBed.createComponent(CycleView);
    await settle();
  });

  it('has one drawer per move: step 2 → 3 and step 1 → 2, each on its own service', () => {
    expect(drawers().map((d) => d.kind()).sort()).toEqual(['step-three', 'step-two']);
    expect(drawerOf('step-two').timeline()).toEqual(T58);
    expect(drawerOf('step-three').timeline()).toBeNull();
  });

  it('the step 1 → 2 drawer moves through StepTwoMove, never through the load of step 3', async () => {
    drawerOf('step-two').move.emit(CELLS);
    await settle();
    expect(stepTwo.move).toHaveBeenCalledWith(CELLS);
    expect(early.move).not.toHaveBeenCalled();
  });

  it('a move to step 2 that went through reads the step 2 → 3 matrix again when that timeline already showed it', async () => {
    early.stateOf.mockReturnValue({ status: 'ready' } as never);
    drawerOf('step-two').move.emit(CELLS);
    await settle();
    expect(early.read).toHaveBeenCalledWith(58);
  });

  it('it reads nothing of step 2 → 3 when that matrix was never read, nor when the move was refused', async () => {
    drawerOf('step-two').move.emit(CELLS);
    await settle();
    expect(early.read).not.toHaveBeenCalled();
    early.stateOf.mockReturnValue({ status: 'ready' } as never);
    stepTwo.move.mockResolvedValue(false);
    drawerOf('step-two').move.emit(CELLS);
    await settle();
    expect(early.read).not.toHaveBeenCalled();
  });

  it('"Try again" in the step 1 → 2 drawer reads its own matrix', async () => {
    drawerOf('step-two').retry.emit();
    await settle();
    expect(stepTwo.read).toHaveBeenCalledWith(58);
    expect(early.read).not.toHaveBeenCalled();
  });
});

// @akili-spec changes/round-two-sync-guard (RSG-R-1, DD-6)
describe('CycleView: roundTwoEmpty', () => {
  let early: FakeEarly;
  let loads: FakeLoads;
  let store: FakeStore;
  let view: { roundTwoEmpty(t: unknown): boolean };
  const T = { id: 't58', apiId: 58, name: 'December batch', roundTwoHasResults: false };

  beforeEach(async () => {
    early = new FakeEarly();
    loads = new FakeLoads();
    store = new FakeStore();
    TestBed.overrideComponent(CycleView, {
      set: { providers: [{ provide: CycleStore, useValue: store }, { provide: CycleLoads, useValue: loads }, { provide: EarlyMove, useValue: early }, { provide: StepTwoMove, useValue: new FakeEarly() }, RoundTwoChoice] },
    });
    TestBed.configureTestingModule({ providers: [{ provide: Toasts, useValue: { error: vi.fn() } }] });
    const fixture = TestBed.createComponent(CycleView);
    await fixture.whenStable();
    view = fixture.componentInstance as unknown as typeof view;
  });

  it('is true when the server says Round 2 is empty and nothing moved or runs', () => {
    expect(view.roundTwoEmpty(T)).toBe(true);
  });

  it('is false while the field is absent or true (unknown is never empty)', () => {
    expect(view.roundTwoEmpty({ ...T, roundTwoHasResults: undefined })).toBe(false);
    expect(view.roundTwoEmpty({ ...T, roundTwoHasResults: true })).toBe(false);
  });

  it('is false once the timeline is early-open, keyed by its API id', () => {
    early.movedTimelines.set(new Set([58]));
    expect(view.roundTwoEmpty(T)).toBe(false);
    loads.earlyTimelines.set(new Set([58]));
    early.movedTimelines.set(new Set());
    expect(view.roundTwoEmpty(T)).toBe(false);
  });

  it('is false while a load of that timeline runs, true while another timeline loads', () => {
    loads.active.set({ timelineId: 't58' } as never);
    expect(view.roundTwoEmpty(T)).toBe(false);
    loads.active.set({ timelineId: 't99' } as never);
    expect(view.roundTwoEmpty(T)).toBe(true);
  });

  it('is false after a round-2 load into it ended, until the list lands again (the quiet refresh may fail)', () => {
    loads.roundTwoLoaded.set(new Map([[58, 0]]));
    expect(view.roundTwoEmpty(T)).toBe(false);
    expect(view.roundTwoEmpty({ ...T, id: 't59', apiId: 59 })).toBe(true);
    // The list landed again: its answer is newer than the load, so it is trusted.
    store.listed.set(1);
    expect(view.roundTwoEmpty(T)).toBe(true);
  });
});
