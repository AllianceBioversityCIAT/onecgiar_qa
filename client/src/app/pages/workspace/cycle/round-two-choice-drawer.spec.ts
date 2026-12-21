import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NEVER, Observable, of, throwError } from 'rxjs';
import { LoadsApi } from '../../../core/api/loads-api';
import { EarlyReadiness, EarlyReadinessCell, LoadPreview } from '../../../core/api/loads.models';
import { ApiError } from '../../../core/http/api-envelope';
import { CycleLoads } from './cycle-loads';
import { CycleStore } from './cycle-store';
import { Timeline } from './cycle.mock';
import { unavailableText } from './early-copy';
import { EarlyMove, EarlyReadState } from './early-move';
import { WINDOW_CLOSED_MESSAGE } from './load.copy';
import { RoundTwoChoice } from './round-two-choice';
import { RoundTwoChoiceDrawer } from './round-two-choice-drawer';
import { CHOICE_COPY } from './round-two-choice.copy';

// @akili-spec changes/round-two-bring-in-choices (RBC-R-1..R-5, RBC-N-1, RBC-N-2)

const T58: Timeline = { id: 't58', apiId: 58, name: 'December testing batch', kind: 'Official', status: 'Live', results: null, programs: [], types: [], steps: [] };
const T59: Timeline = { ...T58, id: 't59', apiId: 59, name: 'January batch' };

const cell = (over: Partial<EarlyReadinessCell>): EarlyReadinessCell => ({
  programId: 2,
  programCode: 'SP02',
  resultTypeKey: 'policy_change',
  resubmitted: 0,
  carried: 0,
  waiting: 0,
  moved: 0,
  ready: false,
  ...over,
});

const readiness = (over: Partial<EarlyReadiness> = {}): EarlyReadiness => ({
  available: true,
  target: { round: 2, stepPosition: 3, stepName: 'QA open for Lead Assessors' },
  cells: [],
  totals: { resubmitted: 0, carried: 0, waiting: 0, moved: 0 },
  ...over,
});

/** RBC-R-2: two ready cells with 3 + 1 resubmitted and 1 carried, and 6 waiting. */
const READY = readiness({
  cells: [
    cell({ programId: 2, resultTypeKey: 'policy_change', resubmitted: 3, ready: true }),
    cell({ programId: 3, programCode: 'SP03', resultTypeKey: 'innovation_development', resubmitted: 1, carried: 1, ready: true }),
  ],
  totals: { resubmitted: 4, carried: 1, waiting: 6, moved: 0 },
});

const preview = (toLoad: Partial<LoadPreview['toLoad']> = {}, over: Partial<LoadPreview> = {}): LoadPreview => ({
  phaseYear: 2026,
  window: 'open',
  round: 2,
  stepPosition: 3,
  toLoad: { total: 12, new: 7, resubmitted: 5, carried: 2, byProgram: [], byResultType: [], ...toLoad },
  returnedNotResubmitted: { total: 0, byProgram: [], byResultType: [] },
  kpGroups: { notInQa: 0, autoChecked: 0, review: 0 },
  skipped: [],
  ...over,
});

class FakeEarly {
  readonly states = signal<ReadonlyMap<number, EarlyReadState>>(new Map());
  readonly pending: { apiId: number; resolve: () => void }[] = [];
  readonly canMove = signal(true);
  openDrawerFor = vi.fn();
  /** Like the real reads: a re-read keeps the last answer on screen while it runs. */
  read = vi.fn((apiId: number) => {
    const before = this.states().get(apiId);
    this.put(apiId, { status: 'loading', readiness: before && before.status !== 'error' ? before.readiness : null });
    return new Promise<void>((resolve) => this.pending.push({ apiId, resolve }));
  });
  stateOf = (apiId: number): EarlyReadState | null => this.states().get(apiId) ?? null;
  put(apiId: number, s: EarlyReadState): void {
    this.states.update((m) => new Map(m).set(apiId, s));
  }
  /** The `i`-th read answers with `s` (the nth call of `read`, 0-based). */
  async settle(i: number, s: EarlyReadState): Promise<void> {
    const p = this.pending[i];
    this.put(p.apiId, s);
    p.resolve();
    await Promise.resolve();
  }
}

let early: FakeEarly;
let canWrite: ReturnType<typeof signal<boolean>>;
let running: ReturnType<typeof signal<boolean>>;
let answer: (id: number) => Observable<LoadPreview>;
let api: { preview: ReturnType<typeof vi.fn>; start: ReturnType<typeof vi.fn>; startEarly: ReturnType<typeof vi.fn> };
let fixture: ComponentFixture<RoundTwoChoiceDrawer>;
let choice: RoundTwoChoice;

const body = () => document.body;
const squash = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
const card = (id: 'a' | 'b') => document.querySelector<HTMLElement>(`[data-testid="choice-card-${id}"]`)!;
const button = (id: 'a' | 'b') => document.querySelector<HTMLButtonElement>(`[data-testid="choice-button-${id}"]`)!;
const reasonOf = (id: 'a' | 'b') => squash(card(id).querySelector('[data-testid="choice-reason"]'));
const isOff = (id: 'a' | 'b') => button(id).getAttribute('aria-disabled') === 'true';
const skeleton = (id: 'a' | 'b') => card(id).querySelector('qa-loading[role="status"]');

async function flush(): Promise<void> {
  // Not whenStable: a preview that never answers keeps the app unstable for good.
  for (let i = 0; i < 3; i++) {
    fixture.detectChanges();
    await new Promise<void>((r) => setTimeout(r));
  }
  fixture.detectChanges();
}

async function openFor(apiId = 58): Promise<void> {
  choice.openFor(apiId, null);
  await flush();
}

async function close(): Promise<void> {
  choice.open.set(false);
  await flush();
}

/** Opens and answers card A's read of this open with `r` (a settled, fresh answer). */
async function openAnswered(r: EarlyReadiness | EarlyReadState): Promise<void> {
  await openFor();
  await early.settle(early.pending.length - 1, 'status' in r ? r : { status: 'ready', readiness: r });
  await flush();
}

describe('RoundTwoChoiceDrawer', () => {
  beforeEach(() => {
    early = new FakeEarly();
    canWrite = signal(true);
    running = signal(false);
    answer = () => of(preview());
    api = {
      preview: vi.fn((id: number) => answer(id)),
      start: vi.fn(),
      startEarly: vi.fn(),
    };
    TestBed.configureTestingModule({
      providers: [
        RoundTwoChoice,
        { provide: EarlyMove, useValue: early },
        { provide: CycleStore, useValue: { timelines: signal([T58, T59]), canWrite } },
        { provide: CycleLoads, useValue: { running } },
        { provide: LoadsApi, useValue: api },
      ],
    });
    choice = TestBed.inject(RoundTwoChoice);
    fixture = TestBed.createComponent(RoundTwoChoiceDrawer);
  });

  afterEach(() => {
    choice.open.set(false);
    fixture.destroy();
  });

  describe('RBC-R-1: the drawer', () => {
    it('opens with both cards, names the timeline and starts nothing by itself', async () => {
      await openFor();
      expect(squash(document.querySelector('h2'))).toBe('Bring results into round 2');
      expect(body().textContent).toContain(CHOICE_COPY.subtitle);
      expect(squash(document.querySelector('[data-testid="choice-timeline"]'))).toBe('December testing batch · QA round 2');
      expect(card('a')).not.toBeNull();
      expect(card('b')).not.toBeNull();
      expect(api.start).not.toHaveBeenCalled();
      expect(api.startEarly).not.toHaveBeenCalled();
    });

    it('each card is a region labelled by its own heading', async () => {
      await openFor();
      for (const [id, heading] of [['a', 'Bring back resubmitted results'], ['b', 'Load from the Reporting Tool']] as const) {
        const section = card(id);
        expect(section.tagName).toBe('SECTION');
        const label = document.getElementById(section.getAttribute('aria-labelledby')!);
        expect(squash(label)).toBe(heading);
      }
    });

    it('lays the cards in one column and two from sm', async () => {
      await openFor();
      expect(card('a').parentElement!.className).toMatch(/grid-cols-1/);
      expect(card('a').parentElement!.className).toMatch(/sm:grid-cols-2/);
    });
  });

  describe('RBC-R-3: card A, one case per state (8 rows)', () => {
    it('row 1: no answer from this open yet shows the skeleton, no text, a disabled button', async () => {
      await openFor();
      expect(skeleton('a')).not.toBeNull();
      expect(card('a').querySelector('[data-testid="choice-reason"]')).toBeNull();
      expect(card('a').querySelector('[data-testid="choice-count"]')).toBeNull();
      expect(isOff('a')).toBe(true);
      expect(button('a').hasAttribute('aria-describedby')).toBe(false);
    });

    it('row 2: a failed read shows the read error and Try again, which reads again', async () => {
      await openAnswered({ status: 'error', message: 'We could not check which groups are ready.', retry: true });
      expect(reasonOf('a')).toBe('We could not check which groups are ready.');
      expect(card('a').querySelector('[data-testid="choice-reason"]')?.getAttribute('role')).toBe('alert');
      expect(isOff('a')).toBe(true);
      const retry = [...card('a').querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Try again')!;
      expect(retry).toBeDefined();
      retry.click();
      await flush();
      expect(early.read).toHaveBeenCalledTimes(2);
      expect(skeleton('a')).not.toBeNull();
    });

    it('row 2: a read error that cannot be retried has no Try again', async () => {
      await openAnswered({ status: 'error', message: 'Catalog missing.', retry: false });
      expect(reasonOf('a')).toBe('Catalog missing.');
      expect(card('a').querySelector('[data-testid="choice-reason"]')?.getAttribute('role')).toBe('alert');
      expect([...card('a').querySelectorAll('button')].some((b) => b.textContent?.trim() === 'Try again')).toBe(false);
    });

    it('row 3: readiness not available says today catch-up text', async () => {
      const r = readiness({ available: false, reason: 'ROUND_ONE_OPEN', roundOneOpen: 2, target: null });
      await openAnswered(r);
      expect(reasonOf('a')).toBe(unavailableText('catch-up', r));
      expect(reasonOf('a')).not.toBe('');
      expect(isOff('a')).toBe(true);
    });

    it('row 4: cycle closed', async () => {
      canWrite.set(false);
      await openAnswered(READY);
      expect(reasonOf('a')).toBe('This cycle is closed, so no results can be brought in.');
      expect(isOff('a')).toBe(true);
    });

    it('row 5: a load is running', async () => {
      running.set(true);
      await openAnswered(READY);
      expect(reasonOf('a')).toBe('Another load is running. Wait for it to finish.');
      expect(isOff('a')).toBe(true);
    });

    it('row 6: everything already brought in (3 moved) reads "No resubmitted results to bring back." and not the waiting sentence', async () => {
      await openAnswered(readiness({ cells: [cell({ moved: 3 })], totals: { resubmitted: 0, carried: 0, waiting: 0, moved: 3 } }));
      expect(reasonOf('a')).toBe('No resubmitted results to bring back.');
      expect(isOff('a')).toBe(true);
      expect(card('a').textContent).not.toContain('not resubmitted yet');
    });

    it('row 6: no candidate at all reads the same', async () => {
      await openAnswered(readiness());
      expect(reasonOf('a')).toBe('No resubmitted results to bring back.');
    });

    it('row 7: nothing resubmitted (4 waiting) reads the none-ready sentence and the waiting line, and card B is not disabled by it', async () => {
      await openAnswered(readiness({ cells: [cell({ waiting: 4 })], totals: { resubmitted: 0, carried: 0, waiting: 4, moved: 0 } }));
      expect(reasonOf('a')).toBe('Nothing to bring back yet: no result with core comments has been resubmitted.');
      expect(squash(card('a').querySelector('[data-testid="choice-waiting"]'))).toBe('4 not resubmitted yet stay out');
      expect(isOff('a')).toBe(true);
      // Card B is independent of A (RBC-R-3, BUT).
      expect(isOff('b')).toBe(false);
      expect(reasonOf('b')).toBe('');
    });

    it('row 8: some group ready enables the button with the strip counts and the waiting line', async () => {
      await openAnswered(READY);
      expect(squash(card('a').querySelector('[data-testid="choice-count"]'))).toBe('5 results ready in 2 groups');
      expect(squash(card('a').querySelector('[data-testid="choice-waiting"]'))).toBe('6 not resubmitted yet stay out');
      expect(isOff('a')).toBe(false);
      expect(card('a').querySelector('[data-testid="choice-reason"]')).toBeNull();
    });

    it('uses the singular for 1 result in 1 group and omits the waiting line at 0', async () => {
      await openAnswered(
        readiness({ cells: [cell({ resubmitted: 1, ready: true })], totals: { resubmitted: 1, carried: 0, waiting: 0, moved: 0 } }),
      );
      expect(squash(card('a').querySelector('[data-testid="choice-count"]'))).toBe('1 result ready in 1 group');
      expect(card('a').querySelector('[data-testid="choice-waiting"]')).toBeNull();
    });
  });

  describe('RBC-R-3: stale answer', () => {
    it('shows the skeleton and a disabled button over a cached readiness until this open read lands', async () => {
      early.put(58, { status: 'ready', readiness: READY });
      await openFor();
      expect(skeleton('a')).not.toBeNull();
      expect(isOff('a')).toBe(true);
      expect(card('a').textContent).not.toContain('5 results ready');
      await early.settle(0, { status: 'ready', readiness: READY });
      await flush();
      expect(skeleton('a')).toBeNull();
      expect(isOff('a')).toBe(false);
      expect(card('a').textContent).toContain('5 results ready in 2 groups');
    });

    it('a second open of the same timeline waits for its own read, again over the cached answer', async () => {
      await openAnswered(READY);
      expect(isOff('a')).toBe(false);
      await close();
      await openFor();
      expect(early.read).toHaveBeenCalledTimes(2);
      expect(skeleton('a')).not.toBeNull();
      expect(isOff('a')).toBe(true);
      await early.settle(1, { status: 'ready', readiness: READY });
      await flush();
      expect(isOff('a')).toBe(false);
    });

    it('a slow read of open 1 that lands after open 2 started does not mark open 2 fresh', async () => {
      await openFor();
      expect(early.pending).toHaveLength(1);
      await close();
      await openFor();
      expect(early.pending).toHaveLength(2);
      // Open 1's read lands late with a ready answer: open 2 is still waiting for its own read.
      await early.settle(0, { status: 'ready', readiness: READY });
      await flush();
      expect(skeleton('a')).not.toBeNull();
      expect(isOff('a')).toBe(true);
      expect(card('a').textContent).not.toContain('5 results ready');
      await early.settle(1, { status: 'ready', readiness: READY });
      await flush();
      expect(skeleton('a')).toBeNull();
      expect(isOff('a')).toBe(false);
    });
  });

  describe('RBC-R-5: card B, one case per state (8 rows)', () => {
    it('row 1: preview not answered shows the skeleton, no text, a disabled button', async () => {
      answer = () => NEVER;
      await openFor();
      expect(skeleton('b')).not.toBeNull();
      expect(card('b').querySelector('[data-testid="choice-reason"]')).toBeNull();
      expect(isOff('b')).toBe(true);
    });

    it('row 2: a failed preview shows the server text and Try again, which reads the preview again', async () => {
      answer = () => throwError(() => new ApiError({ status: 503, code: 'SERVICE_UNAVAILABLE', message: 'The service is temporarily unavailable.' }));
      await openFor();
      expect(reasonOf('b')).toBe('The service is temporarily unavailable.');
      expect(isOff('b')).toBe(true);
      const retry = [...card('b').querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Try again')!;
      expect(retry).toBeDefined();
      answer = () => of(preview());
      retry.click();
      await flush();
      expect(api.preview).toHaveBeenCalledTimes(2);
      expect(isOff('b')).toBe(false);
    });

    it('row 2: catalog missing says today text and never offers Try again; card A is unaffected', async () => {
      answer = () => throwError(() => new ApiError({ status: 409, code: 'LOADS_CATALOG_MISSING', message: 'server text' }));
      await openAnswered(READY);
      expect(reasonOf('b')).not.toBe('');
      expect(reasonOf('b')).not.toBe('server text');
      expect(card('b').querySelector('[data-testid="choice-reason"]')?.getAttribute('role')).toBe('alert');
      expect([...card('b').querySelectorAll('button')].some((b) => b.textContent?.trim() === 'Try again')).toBe(false);
      expect(isOff('a')).toBe(false);
    });

    it('row 3: cycle closed', async () => {
      canWrite.set(false);
      await openFor();
      expect(reasonOf('b')).toBe('This cycle is closed, so no results can be brought in.');
      expect(isOff('b')).toBe(true);
    });

    it('row 4: window closed says today text', async () => {
      answer = () => of(preview({}, { window: 'closed' }));
      await openFor();
      expect(reasonOf('b')).toBe(WINDOW_CLOSED_MESSAGE);
      expect(isOff('b')).toBe(true);
    });

    it('row 5: round 1 still open (3), and the singular for 1', async () => {
      answer = () => of(preview({}, { roundOneOpen: 3 }));
      await openFor();
      expect(reasonOf('b')).toBe('3 round-1 results have not been closed by step 1 yet, so round 2 cannot load.');
      expect(isOff('b')).toBe(true);
      await close();
      answer = () => of(preview({}, { roundOneOpen: 1 }));
      await openFor();
      expect(reasonOf('b')).toBe('1 round-1 result has not been closed by step 1 yet, so round 2 cannot load.');
    });

    it('row 6: a load is running', async () => {
      running.set(true);
      await openFor();
      expect(reasonOf('b')).toBe('Another load is running. Wait for it to finish.');
      expect(isOff('b')).toBe(true);
    });

    it('row 7: nothing to load', async () => {
      answer = () => of(preview({ total: 0, new: 0, resubmitted: 0, carried: 0 }));
      await openFor();
      expect(reasonOf('b')).toBe("Nothing to load right now: no submitted result in this timeline's scope qualifies.");
      expect(isOff('b')).toBe(true);
    });

    it('row 8: otherwise enables the button; the count splits new − carried and the note is always visible', async () => {
      await openFor();
      expect(squash(card('b').querySelector('[data-testid="choice-count"]'))).toBe('12 results: 5 new · 5 resubmitted · 2 carried');
      expect(squash(card('b').querySelector('[data-testid="choice-note"]'))).toBe('This also loads resubmitted results that only had comments on non-core fields.');
      expect(isOff('b')).toBe(false);
      expect(card('b').querySelector('[data-testid="choice-reason"]')).toBeNull();
    });

    it('keeps the note while the card is off', async () => {
      running.set(true);
      await openFor();
      expect(card('b').querySelector('[data-testid="choice-note"]')).not.toBeNull();
    });

    it('card B stays enabled while card A is disabled by its own state', async () => {
      await openAnswered(readiness());
      expect(isOff('a')).toBe(true);
      expect(isOff('b')).toBe(false);
    });
  });

  describe('RBC-N-1: one preview read per open, none while closed', () => {
    it('reads nothing while closed, even with a timeline left from an earlier open', async () => {
      choice.timeline.set(T58);
      await flush();
      expect(api.preview).not.toHaveBeenCalled();
      // Other state moving while closed reads nothing either.
      running.set(true);
      canWrite.set(false);
      await flush();
      expect(api.preview).not.toHaveBeenCalled();
    });

    it('reads once per open and once more on a reopen', async () => {
      await openFor();
      expect(api.preview).toHaveBeenCalledTimes(1);
      expect(api.preview).toHaveBeenCalledWith(58);
      running.set(true);
      await flush();
      expect(api.preview).toHaveBeenCalledTimes(1);
      await close();
      await flush();
      expect(api.preview).toHaveBeenCalledTimes(1);
      await openFor();
      expect(api.preview).toHaveBeenCalledTimes(2);
    });
  });

  describe('RBC-R-2 / RBC-R-4 / RBC-N-2: buttons', () => {
    it('each ready button hands off with its own way and starts no load', async () => {
      const handOff = vi.spyOn(choice, 'handOff').mockImplementation(() => undefined);
      await openAnswered(READY);
      button('a').click();
      expect(handOff).toHaveBeenLastCalledWith('catch-up');
      button('b').click();
      expect(handOff).toHaveBeenLastCalledWith('sync');
      expect(handOff).toHaveBeenCalledTimes(2);
      expect(api.start).not.toHaveBeenCalled();
      expect(api.startEarly).not.toHaveBeenCalled();
    });

    it('a click on an aria-disabled button (a key press does the same) hands off nothing and starts nothing', async () => {
      const handOff = vi.spyOn(choice, 'handOff').mockImplementation(() => undefined);
      running.set(true);
      await openAnswered(READY);
      expect(isOff('a')).toBe(true);
      expect(isOff('b')).toBe(true);
      button('a').click();
      button('b').click();
      expect(handOff).not.toHaveBeenCalled();
      expect(api.start).not.toHaveBeenCalled();
      expect(api.startEarly).not.toHaveBeenCalled();
    });

    it('an off button stays focusable: aria-disabled, never disabled', async () => {
      running.set(true);
      await openAnswered(READY);
      for (const id of ['a', 'b'] as const) {
        expect(button(id).disabled).toBe(false);
        expect(button(id).hasAttribute('disabled')).toBe(false);
        button(id).focus();
        expect(document.activeElement).toBe(button(id));
      }
    });

    it('aria-describedby points at the reason line that holds the reason text', async () => {
      running.set(true);
      await openAnswered(READY);
      for (const id of ['a', 'b'] as const) {
        const target = document.getElementById(button(id).getAttribute('aria-describedby')!);
        expect(target).not.toBeNull();
        expect(squash(target)).toBe('Another load is running. Wait for it to finish.');
        expect(card(id).contains(target)).toBe(true);
      }
    });

    it('an enabled card has no aria-disabled and no reason to point at', async () => {
      await openAnswered(READY);
      for (const id of ['a', 'b'] as const) {
        expect(button(id).hasAttribute('aria-disabled')).toBe(false);
        expect(button(id).hasAttribute('aria-describedby')).toBe(false);
      }
    });

    it('Cancel closes without handing off', async () => {
      const handOff = vi.spyOn(choice, 'handOff');
      await openAnswered(READY);
      [...body().querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Cancel')!.click();
      await flush();
      expect(choice.open()).toBe(false);
      expect(handOff).not.toHaveBeenCalled();
    });
  });

  it('names the timeline it was opened for', async () => {
    await openFor(59);
    expect(squash(document.querySelector('[data-testid="choice-timeline"]'))).toBe('January batch · QA round 2');
    expect(early.read).toHaveBeenCalledWith(59);
    expect(api.preview).toHaveBeenCalledWith(59);
  });
});
