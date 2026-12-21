import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { LoadsApi } from '../../../core/api/loads-api';
import { EarlyReadiness } from '../../../core/api/loads.models';
import { Toasts } from '../../../core/http/toasts';
import { CycleLoads, EndedLoad } from './cycle-loads';
import { CycleStore } from './cycle-store';
import { Timeline } from './cycle.mock';
import { EarlyMove } from './early-move';
import { RoundTwoChoice } from './round-two-choice';

// @akili-spec changes/round-two-bring-in-choices (RBC-N-2 service part, DD-3, DD-10, P-16)
const T58: Timeline = { id: 't58', apiId: 58, name: 'December batch', kind: 'Official', status: 'Live', results: 43, programs: [], types: [], steps: [] };

const readiness = (): EarlyReadiness => ({
  available: true,
  target: { round: 2, stepPosition: 3, stepName: 'QA open for Lead Assessors' },
  cells: [{ programId: 3, programCode: 'SP03', resultTypeKey: 'policy_change', resubmitted: 2, carried: 0, waiting: 0, moved: 0, ready: true }],
  totals: { resubmitted: 2, carried: 0, waiting: 0, moved: 0 },
});

describe('RoundTwoChoice', () => {
  let loads: { running: ReturnType<typeof signal<boolean>>; ended: ReturnType<typeof signal<EndedLoad | null>>; track: ReturnType<typeof vi.fn>; resume: ReturnType<typeof vi.fn> };
  let store: { canWrite: ReturnType<typeof signal<boolean>>; timelines: ReturnType<typeof signal<readonly Timeline[]>>; load: ReturnType<typeof vi.fn> };
  let choice: RoundTwoChoice;
  let early: EarlyMove;
  let opener: HTMLButtonElement;
  let title: HTMLElement;
  let syncOpens: string[];

  /** The microtask `closed()` schedules has run once this resolves (it was queued earlier). */
  const microtask = () => Promise.resolve();

  beforeEach(() => {
    loads = { running: signal(false), ended: signal<EndedLoad | null>(null), track: vi.fn(), resume: vi.fn(async () => undefined) };
    store = { canWrite: signal(true), timelines: signal<readonly Timeline[]>([T58]), load: vi.fn(async () => true) };
    TestBed.configureTestingModule({
      providers: [
        EarlyMove,
        RoundTwoChoice,
        { provide: LoadsApi, useValue: { earlyReadiness: vi.fn(() => of(readiness())), startEarly: vi.fn() } },
        { provide: CycleLoads, useValue: loads },
        { provide: CycleStore, useValue: store },
        { provide: Toasts, useValue: { error: vi.fn(), success: vi.fn() } },
      ],
    });
    choice = TestBed.inject(RoundTwoChoice);
    early = TestBed.inject(EarlyMove);
    syncOpens = [];
    choice.openLoad.subscribe((id) => syncOpens.push(id));
    // Both elements live in the document: focus assertions are meaningless on detached nodes.
    document.body.innerHTML = '<h1 id="mainTitle" tabindex="-1">Cycle</h1><button id="strip-button" type="button">Bring into round 2</button>';
    title = document.getElementById('mainTitle')!;
    opener = document.getElementById('strip-button') as HTMLButtonElement;
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('openFor opens the choice for the timeline and counts the open', () => {
    choice.openFor(58, opener);
    expect(choice.open()).toBe(true);
    expect(choice.timeline()).toBe(T58);
    expect(choice.session()).toBe(1);
    choice.open.set(false);
    choice.openFor(58, opener);
    expect(choice.session()).toBe(2);
  });

  it('(a) handOff focuses the connected opener before the choice starts closing', () => {
    const focusSeen: { open: boolean; active: Element | null }[] = [];
    opener.addEventListener('focus', () => focusSeen.push({ open: choice.open(), active: document.activeElement }));
    choice.openFor(58, opener);
    choice.handOff('catch-up');
    expect(focusSeen).toEqual([{ open: true, active: opener }]);
    expect(document.activeElement).toBe(opener);
    expect(choice.open()).toBe(false);
  });

  it('(a) handOff focuses the page title when the opener left the page, still before the close', () => {
    const focusSeen: boolean[] = [];
    title.addEventListener('focus', () => focusSeen.push(choice.open()));
    choice.openFor(58, opener);
    opener.remove();
    expect(opener.isConnected).toBe(false);
    choice.handOff('sync');
    expect(focusSeen).toEqual([true]);
    expect(document.activeElement).toBe(title);
    expect(choice.open()).toBe(false);
  });

  it('(b) catch-up: nothing opens inside closed(); the matrix drawer opens after the microtask', async () => {
    choice.openFor(58, opener);
    choice.handOff('catch-up');
    choice.closed();
    expect(early.open()).toBe(false);
    await microtask();
    expect(early.open()).toBe(true);
    expect(early.catchUp()).toBe(true);
    expect(early.timeline()).toBe(T58);
    expect(syncOpens).toEqual([]);
  });

  it('(b) sync: nothing is emitted inside closed(); the load drawer is asked for after the microtask, with the view id', async () => {
    choice.openFor(58, opener);
    choice.handOff('sync');
    choice.closed();
    expect(syncOpens).toEqual([]);
    await microtask();
    expect(syncOpens).toEqual(['t58']);
    expect(early.open()).toBe(false);
  });

  it('(c) a plain close (Cancel, Esc, X) opens nothing', async () => {
    choice.openFor(58, opener);
    choice.open.set(false);
    choice.closed();
    await microtask();
    expect(early.open()).toBe(false);
    expect(syncOpens).toEqual([]);
  });

  it('(c) a hand-off opens its target once: a second closed() opens nothing more', async () => {
    choice.openFor(58, opener);
    choice.handOff('sync');
    choice.closed();
    choice.closed();
    await microtask();
    expect(syncOpens).toEqual(['t58']);
  });

  it('(d) a second handOff during the exit is ignored: only the first way opens', async () => {
    choice.openFor(58, opener);
    choice.handOff('catch-up');
    choice.handOff('sync');
    choice.closed();
    await microtask();
    expect(early.open()).toBe(true);
    expect(syncOpens).toEqual([]);
  });

  it('(e) openFor while the sheet exits does nothing: the exiting sheet cannot shut a reopened drawer, the picked way still opens', async () => {
    choice.openFor(58, opener);
    const session = choice.session();
    choice.handOff('sync');
    choice.openFor(58, opener);
    expect(choice.open()).toBe(false);
    expect(choice.session()).toBe(session);
    choice.closed();
    await microtask();
    expect(syncOpens).toEqual(['t58']);
    expect(early.open()).toBe(false);
    // Once the sheet is gone, the strip button opens the choice again.
    choice.openFor(58, opener);
    expect(choice.open()).toBe(true);
  });

  it('(f) a load that started during the exit stops both targets', async () => {
    choice.openFor(58, opener);
    choice.handOff('catch-up');
    choice.closed();
    loads.running.set(true);
    await microtask();
    expect(early.open()).toBe(false);

    loads.running.set(false);
    choice.openFor(58, opener);
    choice.handOff('sync');
    choice.closed();
    loads.running.set(true);
    await microtask();
    expect(syncOpens).toEqual([]);
  });

  it('(f) a cycle that closed during the exit stops both targets', async () => {
    choice.openFor(58, opener);
    choice.handOff('catch-up');
    choice.closed();
    store.canWrite.set(false);
    await microtask();
    expect(early.open()).toBe(false);

    store.canWrite.set(true);
    choice.openFor(58, opener);
    choice.handOff('sync');
    choice.closed();
    store.canWrite.set(false);
    await microtask();
    expect(syncOpens).toEqual([]);
  });

  it('(g) a timeline that is not in the list opens nothing, even through a hand-off', async () => {
    choice.openFor(999, opener);
    expect(choice.open()).toBe(false);
    expect(choice.timeline()).toBeNull();
    expect(choice.session()).toBe(0);
    choice.handOff('catch-up');
    choice.closed();
    await microtask();
    expect(early.open()).toBe(false);
    expect(syncOpens).toEqual([]);
  });
});
