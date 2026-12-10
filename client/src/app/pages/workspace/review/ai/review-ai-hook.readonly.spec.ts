// @akili-spec escalation/round-2-live-result-list (LRL-R-4, LRL-R-6)
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Observable, of } from 'rxjs';
import { AiSuggestionsApi } from '../../../../core/api/ai-suggestions-api';
import type { AiSuggestionEvent, AiSuggestionView } from '../../../../core/api/ai-suggestions.models';
import { AssessmentApi } from '../../../../core/api/assessment-api';
import type { AssessmentView, CommentThread, QuickComment } from '../../../../core/api/assessment.models';
import { AuthSession } from '../../../../core/auth/auth-session';
import { Toasts } from '../../../../core/http/toasts';
import { field, viewFixture } from '../review.api-fixture';
import { ReviewStore } from '../review-store';
import { REVIEW_AI_PROVIDERS, ReviewAiHook } from './review-ai-hook';

const GENDER: AiSuggestionView = {
  status: 'available',
  fieldKey: 'general.gender_tag',
  suggestionId: 'g1',
  signal: 'red',
  valueKind: 'level',
  suggestedValue: 0,
  explanation: 'The evidence does not mention gender.',
  evidenceQuote: 'trained farmers',
  quoteVerified: true,
  evidenceSource: null,
  promptVersion: 'v2-1.0.0',
  modelId: 'anthropic.claude-haiku-5-5',
};

/** A view the API says is writable, with the AI field; `status` and `previousMembershipId` vary per case. */
const writableView = (over: Partial<AssessmentView> = {}, status: AssessmentView['header']['status'] = 'pending'): AssessmentView => {
  const base = viewFixture({
    writable: true,
    readOnlyReason: null,
    sections: [{ key: 'general_information', label: 'General information', fields: [field({ key: 'general.gender_tag', label: 'Gender tag', value: 1 })] }],
    ...over,
  });
  return { ...base, header: { ...base.header, status } };
};

async function setup(first: AssessmentView, earlier: AssessmentView = writableView()) {
  const events: AiSuggestionEvent[] = [];
  const api = {
    view: vi.fn<(t: number, c: number, round?: 1 | 2) => Observable<AssessmentView>>((_t, _c, round) => of(round === 1 ? earlier : first)),
    quickComments: vi.fn<(role: string) => Observable<readonly QuickComment[]>>(() => of([])),
    programResponses: vi.fn<(t: number, c: number) => Observable<readonly CommentThread[]>>(() => of([])),
  };
  TestBed.configureTestingModule({
    providers: [
      ...REVIEW_AI_PROVIDERS,
      ReviewStore,
      { provide: AssessmentApi, useValue: api },
      { provide: Toasts, useValue: { error: vi.fn(), success: vi.fn(), info: vi.fn() } },
      { provide: AuthSession, useValue: { user: signal({ id: 1, assignments: [{ role: 'ADMIN' }] }) } },
      {
        provide: AiSuggestionsApi,
        useValue: { list: () => of([GENDER]), sendEvent: (_t: number, _r: number, _id: string, e: AiSuggestionEvent) => (events.push(e), of(undefined)) },
      },
    ],
  });
  const store = TestBed.inject(ReviewStore);
  const hook = TestBed.inject(ReviewAiHook);
  await store.load('9890', '29');
  TestBed.tick();
  for (let i = 0; i < 4; i++) await Promise.resolve();
  return { store, hook, events };
}

describe('AI "Use as comment" on a read-only page (LRL-R-4, LRL-R-6)', () => {
  it('control: a writable pending result offers it and records `copied`', async () => {
    const { hook, events } = await setup(writableView());
    expect(hook.readOnlyFor('general.gender_tag')).toBe(false);
    expect(hook.copy('general.gender_tag')).toContain('The evidence does not mention gender.');
    expect(events).toEqual([{ action: 'copied' }]);
  });

  it.each(['removed', 'removed_not_submitted'] as const)('a %s result, though the API says writable, offers nothing and sends no event', async (status) => {
    const { hook, events } = await setup(writableView({}, status));
    expect(hook.readOnlyFor('general.gender_tag')).toBe(true);
    expect(hook.copy('general.gender_tag')).toBeNull();
    expect(events).toEqual([]);
  });

  it('round 1 opened by the Admin, though the API says writable, offers nothing and sends no event', async () => {
    // The latest is round 2 and follows a round-1 membership: the Admin's switch reads round 1.
    const { store, hook, events } = await setup(writableView({ round: 2, previousMembershipId: 77 }));
    await store.selectRound(1);
    expect(store.viewingEarlier()).toBe(true);
    expect(hook.readOnlyFor('general.gender_tag')).toBe(true);
    expect(hook.copy('general.gender_tag')).toBeNull();
    expect(events).toEqual([]);
  });
});
