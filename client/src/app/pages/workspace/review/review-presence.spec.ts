// @akili-spec changes/review-live-presence
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Observable, Subject, of, throwError } from 'rxjs';
import { AssessmentApi } from '../../../core/api/assessment-api';
import { PresenceAnswer } from '../../../core/api/assessment.models';
import { ReviewPresence } from './review-presence';
import { ReviewStore } from './review-store';

const person = (id: number, nickname: string) => ({ id, nickname });
const B = person(2, 'bea');
const C = person(3, 'carl');
const answer = (over: Partial<PresenceAnswer> = {}): PresenceAnswer => ({ present: [], changes: [], ...over });

/** The page's public signals, as presence reads them (the real store is not needed to drive them). */
const makeStore = () => ({
  timelineId: signal<number | null>(29),
  resultCode: signal<number | null>(8605),
  view: signal<{ round?: 1 | 2; readAt?: string } | null>({ readAt: 'read-1' }),
  outdated: signal(false),
});

describe('ReviewPresence (review-live-presence T-5)', () => {
  let store: ReturnType<typeof makeStore>;
  /** Every beat is answered by hand, later than it was asked: the answers can land after a switch. */
  let pending: { args: readonly unknown[]; answer: Subject<PresenceAnswer> }[];
  let api: {
    beat: ReturnType<typeof vi.fn<(t: number, c: number, round: 1 | 2, since?: string) => Observable<PresenceAnswer>>>;
    leave: ReturnType<typeof vi.fn<(t: number, c: number, round: 1 | 2) => Observable<void>>>;
  };
  let visibility: 'visible' | 'hidden';
  let presence: ReviewPresence;

  const setVisibility = (state: 'visible' | 'hidden') => {
    visibility = state;
    document.dispatchEvent(new Event('visibilitychange'));
  };
  const ms = (n: number) => vi.advanceTimersByTime(n);
  const last = () => pending[pending.length - 1];

  beforeEach(() => {
    vi.useFakeTimers();
    visibility = 'visible';
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
    pending = [];
    store = makeStore();
    api = {
      beat: vi.fn((...args: [number, number, 1 | 2, string?]) => {
        const subject = new Subject<PresenceAnswer>();
        pending.push({ args, answer: subject });
        return subject;
      }),
      leave: vi.fn(() => of(undefined)),
    };
    TestBed.configureTestingModule({
      providers: [ReviewPresence, { provide: ReviewStore, useValue: store }, { provide: AssessmentApi, useValue: api }],
    });
    presence = TestBed.inject(ReviewPresence);
    TestBed.tick();
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    delete (document as unknown as Record<string, unknown>)['visibilityState'];
    vi.useRealTimers();
  });

  it('beats at once, then every 20 s, with the read time as `since` (FR-1)', () => {
    expect(api.beat).toHaveBeenCalledTimes(1);
    expect(api.beat).toHaveBeenLastCalledWith(29, 8605, 1, 'read-1');
    ms(19_999);
    expect(api.beat).toHaveBeenCalledTimes(1);
    ms(1);
    expect(api.beat).toHaveBeenCalledTimes(2);
    ms(20_000);
    expect(api.beat).toHaveBeenCalledTimes(3);
  });

  it('always sends the round: 1 for a view with no round, 2 for a round-2 view (forward pointer T-3)', () => {
    expect(api.beat.mock.calls[0][2]).toBe(1);
    expect(store.view()?.round).toBeUndefined();
    ms(5_000);
    store.view.set({ round: 2, readAt: 'read-2' });
    TestBed.tick();
    expect(api.beat).toHaveBeenLastCalledWith(29, 8605, 2, 'read-2');
    expect(api.leave).toHaveBeenCalledWith(29, 8605, 1);
  });

  it('shows who is here and the change notice flag from the answer (FR-1, FR-2)', () => {
    last().answer.next(answer({ present: [B], changes: [{ author: C, at: '2026-12-12T10:00:00.000Z' }] }));
    expect(presence.present()).toEqual([B]);
    expect(presence.changes()).toHaveLength(1);
    expect(store.outdated()).toBe(true);
    ms(20_000);
    last().answer.next(answer({ present: [B] }));
    expect(store.outdated()).toBe(false);
  });

  describe('hidden tab (FR-1)', () => {
    it('sends nothing while hidden and beats at once when visible again', () => {
      TestBed.resetTestingModule();
      api.beat.mockClear();
      visibility = 'hidden';
      TestBed.configureTestingModule({
        providers: [ReviewPresence, { provide: ReviewStore, useValue: store }, { provide: AssessmentApi, useValue: api }],
      });
      TestBed.inject(ReviewPresence);
      TestBed.tick();
      ms(120_000);
      expect(api.beat).not.toHaveBeenCalled();
      setVisibility('visible');
      expect(api.beat).toHaveBeenCalledTimes(1);
    });

    it('stops beating once the tab is hidden', () => {
      setVisibility('hidden');
      ms(120_000);
      expect(api.beat).toHaveBeenCalledTimes(1);
    });

    it('the beat on becoming visible is not held back by the 5 s spacing', () => {
      ms(1_000);
      setVisibility('hidden');
      ms(1_000);
      setVisibility('visible');
      expect(api.beat).toHaveBeenCalledTimes(2);
    });
  });

  describe('another result or round (FR-1, FR-4)', () => {
    it('leaves the old result, clears what it showed and beats for the new one', () => {
      last().answer.next(answer({ present: [B], changes: [{ author: C, at: '2026-12-12T10:00:00.000Z' }] }));
      ms(6_000);
      store.resultCode.set(8568);
      TestBed.tick();
      expect(api.leave).toHaveBeenCalledWith(29, 8605, 1);
      expect(presence.present()).toEqual([]);
      expect(presence.changes()).toEqual([]);
      expect(store.outdated()).toBe(false);
      expect(api.beat).toHaveBeenLastCalledWith(29, 8568, 1, 'read-1');
    });

    it('a round switch is another key: leaves round 1 and beats round 2', () => {
      ms(6_000);
      store.view.set({ round: 2, readAt: 'read-1' });
      TestBed.tick();
      expect(api.leave).toHaveBeenCalledWith(29, 8605, 1);
      expect(api.beat).toHaveBeenLastCalledWith(29, 8605, 2, 'read-1');
    });

    it('drops an answer for 8605 that lands after switching to 8568', () => {
      const old = last();
      ms(6_000);
      store.resultCode.set(8568);
      TestBed.tick();
      old.answer.next(answer({ present: [B], changes: [{ author: C, at: '2026-12-12T10:00:00.000Z' }] }));
      expect(presence.present()).toEqual([]);
      expect(presence.changes()).toEqual([]);
      expect(store.outdated()).toBe(false);
      last().answer.next(answer({ present: [C] }));
      expect(presence.present()).toEqual([C]);
    });

    it('drops an answer even before the switch has been flushed to the service', () => {
      const old = last();
      store.resultCode.set(8568);
      old.answer.next(answer({ present: [B] }));
      expect(presence.present()).toEqual([]);
    });
  });

  describe('a new read (FR-2)', () => {
    it('clears the changes and beats again; an answer for the previous read is dropped', () => {
      last().answer.next(answer({ changes: [{ author: C, at: '2026-12-12T10:00:00.000Z' }] }));
      expect(store.outdated()).toBe(true);
      ms(20_000);
      const inFlight = last();
      ms(1_000);
      store.view.set({ readAt: 'read-2' });
      TestBed.tick();
      expect(presence.changes()).toEqual([]);
      expect(store.outdated()).toBe(false);
      inFlight.answer.next(answer({ changes: [{ author: C, at: '2026-12-12T10:00:00.000Z' }] }));
      expect(store.outdated()).toBe(false);
      ms(4_000);
      expect(api.beat).toHaveBeenLastCalledWith(29, 8605, 1, 'read-2');
    });
  });

  describe('failures (FR-5)', () => {
    it('two failed beats in a row clear the line and the notice; one does not', () => {
      last().answer.next(answer({ present: [B], changes: [{ author: C, at: '2026-12-12T10:00:00.000Z' }] }));
      ms(20_000);
      last().answer.error(new Error('500'));
      expect(presence.present()).toEqual([B]);
      expect(store.outdated()).toBe(true);
      ms(20_000);
      last().answer.error(new Error('timeout'));
      expect(presence.present()).toEqual([]);
      expect(presence.changes()).toEqual([]);
      expect(store.outdated()).toBe(false);
    });

    it('a good beat between two failures starts the count again', () => {
      last().answer.next(answer({ present: [B] }));
      ms(20_000);
      last().answer.error(new Error('500'));
      ms(20_000);
      last().answer.next(answer({ present: [B] }));
      ms(20_000);
      last().answer.error(new Error('500'));
      expect(presence.present()).toEqual([B]);
    });
  });

  describe('spacing (NFR-2)', () => {
    it('immediate beats are at least 5 s apart: a quick switch waits for the 5 s mark', () => {
      ms(1_000);
      store.resultCode.set(8568);
      TestBed.tick();
      expect(api.beat).toHaveBeenCalledTimes(1);
      ms(3_999);
      expect(api.beat).toHaveBeenCalledTimes(1);
      ms(1);
      expect(api.beat).toHaveBeenCalledTimes(2);
      expect(api.beat).toHaveBeenLastCalledWith(29, 8568, 1, 'read-1');
    });

    it('a re-read right after a beat waits for the 5 s mark too', () => {
      ms(2_000);
      store.view.set({ readAt: 'read-2' });
      TestBed.tick();
      expect(api.beat).toHaveBeenCalledTimes(1);
      ms(3_000);
      expect(api.beat).toHaveBeenCalledTimes(2);
    });
  });

  it('on destroy it stops beating and leaves the result (FR-4)', () => {
    TestBed.resetTestingModule();
    expect(api.leave).toHaveBeenCalledWith(29, 8605, 1);
    ms(120_000);
    expect(api.beat).toHaveBeenCalledTimes(1);
  });

  it('a view that is gone (load failed) leaves and stops', () => {
    store.view.set(null);
    TestBed.tick();
    expect(api.leave).toHaveBeenCalledWith(29, 8605, 1);
    ms(120_000);
    expect(api.beat).toHaveBeenCalledTimes(1);
  });

  it('a failing leave is ignored', () => {
    api.leave.mockReturnValue(throwError(() => new Error('offline')));
    store.resultCode.set(8568);
    expect(() => TestBed.tick()).not.toThrow();
  });
});
