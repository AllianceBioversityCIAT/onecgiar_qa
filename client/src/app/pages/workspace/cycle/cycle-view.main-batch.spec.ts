import { signal } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Cycle } from '../../../core/api/cycles.models';
import { Toasts } from '../../../core/http/toasts';
import { CycleLoads } from './cycle-loads';
import { CycleStore } from './cycle-store';
import { CycleView } from './cycle-view';
import { EarlyMove } from './early-move';
import { OFFICIAL_TIMELINE, Timeline, TimelineStatus } from './cycle.mock';

// UX sweep 15-Dec: a main batch that has not started folds its steps (UI state only); once it runs, they always show.
class FakeStore {
  readonly state = signal<'ready' | 'no-cycle'>('ready');
  readonly cycle = signal<Cycle | null>({ id: 1, name: '2026 cycle', status: 'active', reportingPhaseId: 36 } as Cycle);
  readonly reportingPhaseId = signal(36);
  readonly reportingIpsrPhaseId = signal(null);
  readonly draft = signal<Cycle | null>(null);
  readonly canWrite = signal(true);
  readonly timelines = signal<Timeline[]>([]);
  readonly official = signal<Timeline | null>(null);
  readonly subTimelines = signal<Timeline[]>([]);
  readonly missingCatalogs = signal([]);
  readonly catalogs = signal({ programs: [], types: [] });
  readonly newCycleYear = signal(2026);
  readonly starting = signal(false);
  readonly startError = signal('');
  readonly loadError = signal('');
  readonly defaults = signal([]);
  readonly programOptions = signal([]);
  readonly typeOptions = signal([]);
  load = vi.fn(async () => true);
}

class FakeLoads {
  readonly active = signal(null);
  readonly finished = signal(null);
  readonly starting = signal(false);
  readonly running = signal(false);
  readonly earlyTimelines = signal<ReadonlySet<number>>(new Set());
  resume = vi.fn();
}

class FakeEarly {
  readonly open = signal(false);
  readonly timeline = signal(null);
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

describe('CycleView main batch fold', () => {
  let store: FakeStore;
  let fixture: ComponentFixture<CycleView>;

  const section = () => fixture.nativeElement.querySelector('section[aria-labelledby=cycle-ot-title]') as HTMLElement;
  const toggle = () => section().querySelector<HTMLButtonElement>('#cycle-ot-title button[aria-expanded]');
  const steps = () => section().querySelector('qa-cycle-timeline-steps');
  const settle = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  async function mount(status: TimelineStatus): Promise<void> {
    store.official.set({ ...OFFICIAL_TIMELINE, status });
    store.timelines.set([store.official()!]);
    fixture = TestBed.createComponent(CycleView);
    await settle();
  }

  beforeEach(() => {
    store = new FakeStore();
    // `add`, not `set`: the fakes win over the view's own providers, and any provider the view gains later
    // (e.g. StepTwoMove on dev) still builds on the testing HTTP backend without touching a server.
    TestBed.overrideComponent(CycleView, {
      add: { providers: [{ provide: CycleStore, useValue: store }, { provide: CycleLoads, useClass: FakeLoads }, { provide: EarlyMove, useClass: FakeEarly }] },
    });
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), { provide: Toasts, useValue: { error: vi.fn() } }] });
  });

  it('Scheduled: the steps start folded behind a button that says so and points at them', async () => {
    await mount('Scheduled');
    const btn = toggle()!;
    expect(btn).toBeTruthy();
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    expect(steps()).toBeNull();
    // Folded, the header still says which step comes next.
    expect(section().querySelector('[data-testid=timeline-now]')).toBeTruthy();

    btn.click();
    await settle();
    expect(btn.getAttribute('aria-expanded')).toBe('true');
    const panel = fixture.nativeElement.querySelector(`#${btn.getAttribute('aria-controls')}`) as HTMLElement;
    expect(panel).toBeTruthy();
    expect(panel.querySelector('qa-cycle-timeline-steps')).toBeTruthy();
    expect(btn.className).toContain('focus-visible:shadow-(--focus-ring)');

    btn.click();
    await settle();
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    expect(steps()).toBeNull();
  });

  it('running: the steps always show and there is no fold button', async () => {
    await mount('Live');
    expect(toggle()).toBeNull();
    expect(steps()).toBeTruthy();
  });
});
