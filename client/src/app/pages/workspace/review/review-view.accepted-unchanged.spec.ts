// QA-02 (c), MG's mail of 14-dic-2026: the Lead in round 2 sees a warning icon on a core field whose round-1 comment the
// program accepted while the value did not change. The rule is the mapper's (review.accepted-unchanged.spec.ts); here,
// what the page draws: a warning icon in the `--warning` token, never colour alone (an accessible name and a tooltip).
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Observable, of } from 'rxjs';
import { AiSuggestionsApi } from '../../../core/api/ai-suggestions-api';
import { AiSuggestionView } from '../../../core/api/ai-suggestions.models';
import { AssessmentApi } from '../../../core/api/assessment-api';
import { AssessmentField, AssessmentView, CommentThread, QuickComment, WorklistTimelines } from '../../../core/api/assessment.models';
import { AuthSession } from '../../../core/auth/auth-session';
import { Toasts } from '../../../core/http/toasts';
import { field } from './review.api-fixture';
import { toTocVm } from './review.mapper';
import { threadItem, withField } from './review.round2-fixture';
import { ReviewStore } from './review-store';
import { ReviewTocSection } from './review-toc-section';
import { ReviewView } from './review-view';

const ME = 14;
const LABEL = 'Accepted, but the value did not change';
const accept = { id: 71, kind: 'accept' as const, body: null, respondedBy: { name: 'Pepa Program' }, respondedAt: '2026-11-18T14:00:00.000Z' };

/** Round 2 read as the Lead (the server names the reader), the description's comment accepted, `updated` as given. */
const leadView = (updated: boolean, reviewerRole: 'LEAD_ASSESSOR' | 'TPB' | null = 'LEAD_ASSESSOR'): AssessmentView => {
  const view = withField('general.description', (f) => ({ ...f, updated, thread: [threadItem({ state: 'accepted', response: accept, valueCopy: { value: f.value } })] }));
  return { ...view, header: { ...view.header, reviewerRole } };
};

class FakeApi {
  beat = vi.fn(() => of({ present: [], changes: [] }));
  leave = vi.fn(() => of(undefined));
  view = vi.fn<(timelineId: number, code: number, round?: 1 | 2) => Observable<AssessmentView>>(() => of(leadView(false)));
  timelines = vi.fn<() => Observable<WorklistTimelines>>(() => of({ timelines: [], defaultTimelineId: 29, timeZone: 'Europe/Rome' }));
  quickComments = vi.fn<(role: string) => Observable<readonly QuickComment[]>>(() => of([]));
  programResponses = vi.fn<(timelineId: number, code: number) => Observable<readonly CommentThread[]>>(() => of([]));
}

describe('ReviewView: the accepted-but-unchanged warning on a core field (QA-02 c)', () => {
  let api: FakeApi;
  let harness: RouterTestingHarness;

  const settle = async () => {
    for (let i = 0; i < 4; i++) {
      await Promise.resolve();
      harness.detectChanges();
    }
    await harness.fixture.whenStable();
    harness.detectChanges();
  };
  const open = async () => {
    harness = await RouterTestingHarness.create('/results/9890?timeline=29');
    await settle();
    return harness.routeNativeElement as HTMLElement;
  };
  const card = (el: Element, key: string) => el.querySelector<HTMLElement>(`[id="review-field-${key}"]`)!;
  const icon = (el: Element) => el.querySelector<HTMLElement>('[data-testid="accepted-unchanged"]');

  beforeEach(() => {
    api = new FakeApi();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'results', children: [] },
          { path: 'results/:code', component: ReviewView },
        ]),
        { provide: AssessmentApi, useValue: api },
        { provide: AiSuggestionsApi, useValue: { list: vi.fn<() => Observable<readonly AiSuggestionView[]>>(() => of([])), sendEvent: vi.fn(() => of(undefined)) } },
        { provide: AuthSession, useValue: { user: signal({ id: ME }) } },
        { provide: Toasts, useValue: { error: vi.fn(), success: vi.fn(), info: vi.fn(), bottomOffset: signal(null) } },
      ],
    });
  });

  it('accepted and not changed: the card head carries the warning icon, named, in the warning token; the other cards none', async () => {
    const el = await open();
    const warn = icon(card(el, 'general.description'));
    expect(warn).not.toBeNull();
    // Never colour alone: a name a screen reader says, the triangle drawn aria-hidden beside it.
    expect(warn!.getAttribute('aria-label')).toBe(LABEL);
    expect(warn!.className).toContain('text-(--warning)');
    expect(warn!.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    // In the head, beside the field's name (not buried in the thread).
    expect(warn!.closest('[data-testid="review-card-head"]')).not.toBeNull();
    expect(icon(card(el, 'general.title'))).toBeNull();
    expect(icon(card(el, 'geo.regions'))).toBeNull();
  });

  it('accepted and changed: no icon (Before / Now already tells it)', async () => {
    api.view.mockReturnValue(of(leadView(true)));
    expect(icon(await open())).toBeNull();
  });

  it('the TPB reading the same field: no icon', async () => {
    api.view.mockReturnValue(of(leadView(false, 'TPB')));
    expect(icon(await open())).toBeNull();
  });

  it('an Admin without Act as (no reviewer role) reading the same field: no icon', async () => {
    api.view.mockReturnValue(of(leadView(false, null)));
    expect(icon(await open())).toBeNull();
  });
});

describe('ReviewTocSection: the accepted-but-unchanged warning on a ToC core field (QA-02 c)', () => {
  const tocEntries = (over: Partial<AssessmentField>): AssessmentField =>
    field({
      key: 'toc.entries',
      label: 'ToC contributions',
      type: 'list',
      core: true,
      value: [{ level: 2, toc_result: 801, target: 10, contribution_to_target: 4 }],
      labels: { toc_levels: { '2': 'Outcome' }, toc_results: { '801': 'Seed policy adopted' } },
      actionable: true,
      effectiveValidated: false,
      carried: false,
      thread: [threadItem({ commentId: 61, state: 'accepted', response: accept, valueCopy: { value: [{ level: 2, toc_result: 801, target: 10, contribution_to_target: 4 }] } })],
      ...over,
    });
  // The thread block of the card reads the page store; nothing is written here, so a stub with what it reads is enough.
  beforeEach(() =>
    TestBed.configureTestingModule({ providers: [{ provide: ReviewStore, useValue: { decisionErrors: signal(new Map()), deciding: signal(null) } }] }),
  );
  const render = (f: AssessmentField, roundTwoLead = true): HTMLElement => {
    const fixture = TestBed.createComponent(ReviewTocSection);
    const vm = toTocVm([f], false, () => ({ mode: 'lead', decide: false, othersGreen: false, roundTwoLead }));
    fixture.componentRef.setInput('groups', vm.groups);
    fixture.componentRef.setInput('removed', vm.removed);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  it('accepted and not changed: the icon with its name on the field card', () => {
    const warn = render(tocEntries({ updated: false })).querySelector('[data-testid="accepted-unchanged"]');
    expect(warn?.getAttribute('aria-label')).toBe(LABEL);
  });

  it('changed, or not the Lead of round 2: none', () => {
    expect(render(tocEntries({ updated: true })).querySelector('[data-testid="accepted-unchanged"]')).toBeNull();
    expect(render(tocEntries({ updated: false }), false).querySelector('[data-testid="accepted-unchanged"]')).toBeNull();
  });
});
