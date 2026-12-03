// @akili-spec escalation/round-2-live-result-list
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Observable, of } from 'rxjs';
import { AssessmentApi } from '../../../core/api/assessment-api';
import { AssessmentView, CommentThread, QuickComment } from '../../../core/api/assessment.models';
import { AuthSession } from '../../../core/auth/auth-session';
import { Toasts } from '../../../core/http/toasts';
import { viewFixture } from './review.api-fixture';
import { roundTwoViewFixture } from './review.round2-fixture';
import { ReviewRoundSwitch } from './review-round-switch';
import { ReviewStore, canSwitchRound } from './review-store';
import { toReviewVm } from './review.mapper';

describe('Round 1 / Round 2 switch (LRL-R-4)', () => {
  it('is offered to an Admin on a result with an earlier round, and to nobody else', () => {
    expect(canSwitchRound(true, true)).toBe(true);
    expect(canSwitchRound(false, true)).toBe(false);
    expect(canSwitchRound(true, false)).toBe(false);
  });

  it('draws both rounds and emits the round picked', () => {
    const fixture = TestBed.createComponent(ReviewRoundSwitch);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const picked: number[] = [];
    fixture.componentInstance.roundChange.subscribe((r) => picked.push(r));
    expect([...el.querySelectorAll('label')].map((l) => l.textContent?.trim())).toEqual(['Round 2', 'Round 1']);
    el.querySelectorAll<HTMLInputElement>('input[type="radio"]')[1].click();
    fixture.detectChanges();
    expect(picked).toEqual([1]);
  });

  describe('in the store', () => {
    const latest = (): AssessmentView => ({ ...roundTwoViewFixture(), previousMembershipId: 77 });
    const earlier = (): AssessmentView => viewFixture({ writable: true, readOnlyReason: null });
    const setup = async (role: 'ADMIN' | 'ASSESSOR', previous: number | null) => {
      const api = {
        view: vi.fn<(t: number, c: number, round?: 1 | 2) => Observable<AssessmentView>>((_t, _c, round) =>
          of(round === 1 ? earlier() : { ...latest(), previousMembershipId: previous }),
        ),
        quickComments: vi.fn<(role: string) => Observable<readonly QuickComment[]>>(() => of([])),
        programResponses: vi.fn<(t: number, c: number) => Observable<readonly CommentThread[]>>(() => of([])),
      };
      TestBed.configureTestingModule({
        providers: [
          ReviewStore,
          { provide: AssessmentApi, useValue: api },
          { provide: Toasts, useValue: { error: vi.fn(), success: vi.fn(), info: vi.fn() } },
          { provide: AuthSession, useValue: { user: signal({ id: 1, assignments: [{ role }] }) } },
        ],
      });
      const store = TestBed.inject(ReviewStore);
      await store.load('9890', '29');
      return { api, store };
    };

    it('shows for an Admin with previousMembershipId', async () => {
      expect((await setup('ADMIN', 77)).store.canSwitchRound()).toBe(true);
    });

    it('does not show for a non-admin, nor without a previous round', async () => {
      expect((await setup('ASSESSOR', 77)).store.canSwitchRound()).toBe(false);
      TestBed.resetTestingModule();
      expect((await setup('ADMIN', null)).store.canSwitchRound()).toBe(false);
    });

    it('opens round 1 with ?round=1, read only even if the API says writable, and keeps the switch', async () => {
      const { api, store } = await setup('ADMIN', 77);
      await store.selectRound(1);
      expect(api.view).toHaveBeenLastCalledWith(29, 9890, 1);
      expect(store.view()!.writable).toBe(true); // what the API said
      expect(store.viewingEarlier()).toBe(true);
      expect(store.canSwitchRound()).toBe(true);
      const vm = store.vm()!;
      expect(vm.canFinish).toBe(false);
      expect(vm.sections.flatMap((s) => s.fields).every((f) => !f.actions || !f.actions.approve)).toBe(true);
      await store.selectRound(2);
      expect(api.view).toHaveBeenLastCalledWith(29, 9890, undefined);
      expect(store.viewingEarlier()).toBe(false);
    });

    it('after the Admin picks a round, a re-read stays on that round, not on the ?round of the link', async () => {
      const api = {
        view: vi.fn<(t: number, c: number, round?: 1 | 2) => Observable<AssessmentView>>((_t, _c, round) =>
          of(round === 1 ? { ...earlier(), previousMembershipId: 77 } : latest()),
        ),
        quickComments: vi.fn<(role: string) => Observable<readonly QuickComment[]>>(() => of([])),
        programResponses: vi.fn<(t: number, c: number) => Observable<readonly CommentThread[]>>(() => of([])),
      };
      TestBed.configureTestingModule({
        providers: [
          ReviewStore,
          { provide: AssessmentApi, useValue: api },
          { provide: Toasts, useValue: { error: vi.fn(), success: vi.fn(), info: vi.fn() } },
          { provide: AuthSession, useValue: { user: signal({ id: 1, assignments: [{ role: 'ADMIN' }] }) } },
        ],
      });
      const store = TestBed.inject(ReviewStore);
      await store.load('9890', '29', '1');
      await store.selectRound(1);
      await store.selectRound(2);
      expect(store.view()!.round).toBe(2);
      await store['reload']();
      expect(api.view).toHaveBeenLastCalledWith(29, 9890, undefined);
      expect(store.view()!.round).toBe(2);
    });
  });

  it('a removed result opens read only, no write control, whatever writable says', () => {
    for (const status of ['removed', 'removed_not_submitted'] as const) {
      const base = viewFixture({ writable: true, readOnlyReason: null });
      const vm = toReviewVm({ ...base, header: { ...base.header, status } });
      expect(vm.canFinish).toBe(false);
      expect(vm.sections.flatMap((s) => s.fields).every((f) => !f.actions?.approve)).toBe(true);
    }
  });

  it('the store sends no write call while read only: round 1 opened by the Admin, or a removed result', async () => {
    const writes = () => ({
      setValidations: vi.fn(() => of({})),
      addComment: vi.fn(() => of({})),
      withdrawComment: vi.fn(() => of({})),
      answerClarification: vi.fn(() => of({})),
      finish: vi.fn(() => of({})),
      decide: vi.fn(() => of({})),
      clearDecision: vi.fn(() => of({})),
      deleteComment: vi.fn(() => of({})),
      saveQuickComment: vi.fn(() => of({})),
    });
    for (const scenario of ['removed', 'round-1'] as const) {
      TestBed.resetTestingModule();
      const calls = writes();
      const open = (): AssessmentView => {
        const v = viewFixture({ writable: true, readOnlyReason: null });
        return { ...v, header: { ...v.header, status: scenario === 'removed' ? 'removed' : v.header.status }, previousMembershipId: 77 };
      };
      TestBed.configureTestingModule({
        providers: [
          ReviewStore,
          {
            provide: AssessmentApi,
            useValue: {
              ...calls,
              view: vi.fn(() => of(open())),
              quickComments: vi.fn(() => of([])),
              programResponses: vi.fn(() => of([])),
            },
          },
          { provide: Toasts, useValue: { error: vi.fn(), success: vi.fn(), info: vi.fn() } },
          { provide: AuthSession, useValue: { user: signal({ id: 1, assignments: [{ role: 'ADMIN' }] }) } },
        ],
      });
      const store = TestBed.inject(ReviewStore);
      await store.load('9890', '29');
      if (scenario === 'round-1') await store.selectRound(1);
      expect(store.readOnly()).toBe(true);
      await store.setValidated('general.title', true);
      await store.setAllValidated(true);
      await store.addComment('general.title', 'text');
      await store.withdrawComment(1);
      await store.answerClarification(1, 'text');
      await store.finish();
      await store.decide(1, 'escalate' as never, 'text');
      await store.clearDecision(1);
      await store.deleteComment(1);
      await store.saveQuickComment('text');
      for (const [name, spy] of Object.entries(calls)) expect(spy, `${scenario}: ${name}`).not.toHaveBeenCalled();
    }
  });
});
