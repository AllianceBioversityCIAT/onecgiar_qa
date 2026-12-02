import { TestBed } from '@angular/core/testing';
import { Observable, Subject, of, throwError } from 'rxjs';
import { AiSuggestionsApi } from '../../../../core/api/ai-suggestions-api';
import { AiSuggestionEvent, AiSuggestionView } from '../../../../core/api/ai-suggestions.models';
import { AI_NOT_AVAILABLE, AI_PENDING, AI_PENDING_STALE_REASON } from './ai-chip.vm';
import { AI_POLL_DELAYS_MS, AiSuggestionsStore } from './ai-suggestions-store';

const views: AiSuggestionView[] = [
  {
    status: 'available',
    valueKind: 'level',
    fieldKey: 'general.gender_tag',
    suggestionId: 's-g',
    signal: 'amber',
    suggestedValue: 1,
    explanation: 'Only one activity mentions women.',
    evidenceQuote: '',
    quoteVerified: false,
    evidenceSource: null,
    promptVersion: 'v2-1.0.0',
    modelId: 'm',
  },
  {
    status: 'available',
    valueKind: 'level',
    fieldKey: 'innovation_dev.readiness_level',
    suggestionId: 's-irl',
    signal: 'red',
    suggestedValue: 3,
    explanation: 'Piloted in one site.',
    evidenceQuote: 'piloted in one site',
    quoteVerified: true,
    evidenceSource: null,
    promptVersion: 'v2-1.0.0',
    modelId: 'm',
  },
  { status: 'unavailable', fieldKey: 'general.climate_tag', unavailableReason: 'private_link' },
];

class FakeApi {
  list$: Observable<readonly AiSuggestionView[]> = of(views);
  calls = 0;
  events: { id: string; event: AiSuggestionEvent }[] = [];
  failEvents = false;
  list(): Observable<readonly AiSuggestionView[]> {
    this.calls += 1;
    return this.list$;
  }
  sendEvent(_t: number, _r: number, id: string, event: AiSuggestionEvent): Observable<void> {
    this.events.push({ id, event });
    return this.failEvents ? throwError(() => new Error('down')) : of(undefined);
  }
}

describe('AiSuggestionsStore', () => {
  let api: FakeApi;
  let store: AiSuggestionsStore;

  beforeEach(() => {
    api = new FakeApi();
    TestBed.configureTestingModule({
      providers: [AiSuggestionsStore, { provide: AiSuggestionsApi, useValue: api }],
    });
    store = TestBed.inject(AiSuggestionsStore);
  });

  it('maps every view to a chip by field', async () => {
    await store.load(3, 5001);
    expect(store.state()).toBe('ready');
    expect(store.byField().get('general.gender_tag')).toMatchObject({
      kind: 'available',
      label: 'Check',
    });
    expect(store.byField().get('general.climate_tag')).toMatchObject({ kind: 'unavailable' });
    expect(store.chipFor('general.title')).toBeNull();
  });

  it('degrades to "Suggestion not available" when the read fails, never throws', async () => {
    api.list$ = throwError(() => new Error('503'));
    await store.load(3, 5001);
    expect(store.failed()).toBe(true);
    expect(store.chipFor('general.gender_tag', true)).toMatchObject({
      kind: 'unavailable',
      label: AI_NOT_AVAILABLE,
    });
    expect(store.chipFor('general.title')).toBeNull();
  });

  it('ignores the answer of an older load', async () => {
    const slow = new Subject<readonly AiSuggestionView[]>();
    api.list$ = slow;
    const first = store.load(3, 5001);
    api.list$ = of([]);
    await store.load(3, 5002);
    slow.next(views);
    slow.complete();
    await first;
    expect(store.byField().size).toBe(0);
  });

  it('reports shown once per suggestion, only for available ones', async () => {
    await store.load(3, 5001);
    store.markShown('general.gender_tag');
    store.markShown('general.gender_tag');
    store.markShown('general.climate_tag');
    expect(api.events).toEqual([{ id: 's-g', event: { action: 'shown' } }]);
  });

  it('copy returns the explanation and posts copied once; comment_saved only after a copy', async () => {
    await store.load(3, 5001);
    store.commentSaved('general.gender_tag', 10);
    expect(store.copied('general.gender_tag')).toBe('Only one activity mentions women.');
    store.copied('general.gender_tag');
    store.commentSaved('general.gender_tag', 11);
    expect(api.events).toEqual([
      { id: 's-g', event: { action: 'copied' } },
      { id: 's-g', event: { action: 'comment_saved', commentId: '11' } },
    ]);
    expect(store.copied('general.climate_tag')).toBeNull();
  });

  it('a copy marks only the next comment of that field, on that result (no comment_saved for result B)', async () => {
    await store.load(3, 5001);
    store.copied('general.gender_tag');
    store.commentSaved('general.gender_tag', 11);
    // A second comment, typed by hand, is not the AI's.
    store.commentSaved('general.gender_tag', 12);
    // A new copy, then the page reloads the same result after a write: the copy stays for the next comment.
    store.copied('general.gender_tag');
    await store.load(3, 5001);
    store.commentSaved('general.gender_tag', 13);
    // Another result with the same field key: a copy on result A does not travel.
    store.copied('general.gender_tag');
    await store.load(3, 5002);
    store.commentSaved('general.gender_tag', 14);
    expect(api.events).toEqual([
      { id: 's-g', event: { action: 'copied' } },
      { id: 's-g', event: { action: 'comment_saved', commentId: '11' } },
      { id: 's-g', event: { action: 'comment_saved', commentId: '13' } },
    ]);
  });

  it('a failing event never throws', async () => {
    await store.load(3, 5001);
    api.failEvents = true;
    expect(() => store.markShown('general.gender_tag')).not.toThrow();
    await expect(
      store.validatedAbove('innovation_dev.readiness_level', 6, 'Field visit'),
    ).resolves.toBe(false);
  });

  it('posts validated_above_ai with the stored AI level', async () => {
    await store.load(3, 5001);
    await expect(
      store.validatedAbove(
        'innovation_dev.readiness_level',
        6,
        'Second pilot reported in the annex',
      ),
    ).resolves.toBe(true);
    expect(api.events).toEqual([
      {
        id: 's-irl',
        event: {
          action: 'validated_above_ai',
          aiLevel: 3,
          validatedLevel: 6,
          reason: 'Second pilot reported in the annex',
        },
      },
    ]);
  });

  // F-027 (prod, 2-dic-2026): a field the server answers `pending` was read once and showed
  // "Suggestion in progress" forever. It is re-read with a bounded backoff and ends in a clear state.
  describe('pending fields (F-027)', () => {
    const pending: AiSuggestionView[] = [{ status: 'pending', fieldKey: 'general.gender_tag' }];
    const total = AI_POLL_DELAYS_MS.reduce((a: number, b: number) => a + b, 0);

    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('re-reads a pending field and shows the suggestion once the server has it', async () => {
      api.list$ = of(pending);
      await store.load(3, 5001);
      expect(store.chipFor('general.gender_tag')).toMatchObject({
        kind: 'pending',
        label: AI_PENDING,
      });
      api.list$ = of(views);
      await vi.advanceTimersByTimeAsync(AI_POLL_DELAYS_MS[0]);
      expect(store.chipFor('general.gender_tag')).toMatchObject({ kind: 'available' });
      const calls = api.calls;
      await vi.advanceTimersByTimeAsync(total);
      expect(api.calls).toBe(calls);
    });

    it('stops after the last wait and says the suggestion is not available, with a way to check again', async () => {
      api.list$ = of(pending);
      await store.load(3, 5001);
      await vi.advanceTimersByTimeAsync(total);
      expect(api.calls).toBe(1 + AI_POLL_DELAYS_MS.length);
      expect(store.chipFor('general.gender_tag')).toEqual({
        kind: 'unavailable',
        fieldKey: 'general.gender_tag',
        label: AI_NOT_AVAILABLE,
        reason: AI_PENDING_STALE_REASON,
        retry: true,
      });
      await vi.advanceTimersByTimeAsync(total * 2);
      expect(api.calls).toBe(1 + AI_POLL_DELAYS_MS.length);
    });

    it('a failed re-read keeps the backoff going and still ends', async () => {
      api.list$ = of(pending);
      await store.load(3, 5001);
      api.list$ = throwError(() => new Error('503'));
      await vi.advanceTimersByTimeAsync(total);
      expect(store.chipFor('general.gender_tag', true)).toMatchObject({
        kind: 'unavailable',
        reason: AI_PENDING_STALE_REASON,
      });
    });

    it('a reload of the same result (after a write) does not restart the wait', async () => {
      api.list$ = of(pending);
      await store.load(3, 5001);
      await vi.advanceTimersByTimeAsync(total);
      await store.load(3, 5001);
      expect(store.chipFor('general.gender_tag')).toMatchObject({
        kind: 'unavailable',
        retry: true,
      });
    });

    it('check again reads once more and waits again', async () => {
      api.list$ = of(pending);
      await store.load(3, 5001);
      await vi.advanceTimersByTimeAsync(total);
      api.list$ = of(views);
      await store.checkAgain();
      expect(store.chipFor('general.gender_tag')).toMatchObject({ kind: 'available' });
    });

    it('another result starts its own wait and the old timer does nothing', async () => {
      api.list$ = of(pending);
      await store.load(3, 5001);
      await vi.advanceTimersByTimeAsync(total);
      await store.load(3, 5002);
      expect(store.chipFor('general.gender_tag')).toMatchObject({ kind: 'pending' });
    });
  });
});
