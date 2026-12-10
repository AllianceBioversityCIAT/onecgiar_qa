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

  describe('the option drawn as picked', () => {
    /** The checked radio's label, when its `aria-checked` agrees. */
    const picked = (el: HTMLElement) => {
      const labels = [...el.querySelectorAll('label')].map((l) => l.textContent?.trim());
      return [...el.querySelectorAll<HTMLInputElement>('input[type="radio"]')].flatMap((r, i) => (r.checked && r.getAttribute('aria-checked') === 'true' ? [labels[i]] : [])).join('|');
    };
    const mount = () => {
      const fixture = TestBed.createComponent(ReviewRoundSwitch);
      fixture.componentRef.setInput('round', 2);
      fixture.detectChanges();
      return { fixture, el: fixture.nativeElement as HTMLElement };
    };

    // Control: the happy path drew the same with the old binding; the next case is the one that failed without the fix.
    it('moves with the round on screen: picked, loading, landed (control)', async () => {
      const { fixture, el } = mount();
      expect(picked(el)).toBe('Round 2');
      el.querySelectorAll<HTMLInputElement>('input[type="radio"]')[1].click();
      fixture.componentRef.setInput('busy', true);
      fixture.detectChanges();
      await fixture.whenStable();
      expect(picked(el)).toBe('Round 1');
      fixture.componentRef.setInput('round', 1);
      fixture.componentRef.setInput('busy', false);
      fixture.detectChanges();
      await fixture.whenStable();
      expect(picked(el)).toBe('Round 1');
    });

    it('goes back to the round still on screen when the switch fails (the round never changed)', async () => {
      const { fixture, el } = mount();
      el.querySelectorAll<HTMLInputElement>('input[type="radio"]')[1].click();
      fixture.componentRef.setInput('busy', true);
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.componentRef.setInput('busy', false);
      fixture.detectChanges();
      await fixture.whenStable();
      expect(picked(el)).toBe('Round 2');
    });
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

    it.each([null, '1'])(
      'does not show on a round-1 result whose view names a membership of an earlier timeline (no round 2 here; link round %s)',
      async (link) => {
        // qatest 10-dic (8575 TL51, 8565 TL57, 9637 TL55): the latest IS round 1, yet `previousMembershipId` names the
        // membership of an earlier timeline of the cycle. Round 1 has no earlier round: no switch, and no "Round 2" drawn.
        const roundOne = (): AssessmentView => ({ ...viewFixture({ writable: true, readOnlyReason: null }), round: 1, previousMembershipId: 429 });
        const api = {
          view: vi.fn<(t: number, c: number, round?: 1 | 2) => Observable<AssessmentView>>(() => of(roundOne())),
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
        await store.load('9890', '29', link);
        expect(store.view()!.round).toBe(1); // control: the fixture's own round
        // The fix: a round-1 view has no earlier round, whatever `previousMembershipId` names (failed before it).
        expect(store.canSwitchRound()).toBe(false);
        expect(store.shownRound()).toBe(1);
        // Control (held before the fix too: `load` never sets `viewingEarlier`): the page is not forced read only.
        expect(store.viewingEarlier()).toBe(false);
        expect(store.readOnly()).toBe(false);
      },
    );

    // Control: on a result that does have round 1, `shownRound` gives what the old `viewingEarlier ? 1 : 2` gave.
    it('the round it draws as picked is the round on screen: 2 on the latest, 1 once round 1 landed, 2 again (control)', async () => {
      const { store } = await setup('ADMIN', 77);
      expect(store.view()!.round).toBe(2);
      expect(store.shownRound()).toBe(2);
      await store.selectRound(1);
      expect(store.view()!.round ?? 1).toBe(1); // absent = 1
      expect(store.shownRound()).toBe(1);
      await store.selectRound(2);
      expect(store.shownRound()).toBe(2);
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
      // The link names round 2 (a round-2 row): only a round-2 view offers the switch, so the old scenario (a `?round=1`
      // link, then the Admin picks round 2) can no longer happen. What tells the fix apart is the round the re-read asks
      // (the latest, not the link's 2); the `round` checks are controls (both reads answer round 2).
      const api = {
        view: vi.fn<(t: number, c: number, round?: 1 | 2) => Observable<AssessmentView>>((_t, _c, round) => of(round === 1 ? earlier() : latest())),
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
      await store.load('9890', '29', '2');
      expect(api.view).toHaveBeenLastCalledWith(29, 9890, 2);
      await store.selectRound(1);
      await store.selectRound(2);
      expect(store.view()!.round).toBe(2); // control
      await store['reload']();
      expect(api.view).toHaveBeenLastCalledWith(29, 9890, undefined);
      expect(store.view()!.round).toBe(2); // control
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
      // The latest is round 2 and follows a round-1 membership (the switch's earlier round); `?round=1` answers round 1.
      const open = (round?: 1 | 2): AssessmentView => {
        const v = viewFixture({ writable: true, readOnlyReason: null });
        const status = scenario === 'removed' ? 'removed' : v.header.status;
        return { ...v, header: { ...v.header, status }, ...(round === 1 ? { round: 1, previousMembershipId: null } : { round: 2, previousMembershipId: 77 }) };
      };
      TestBed.configureTestingModule({
        providers: [
          ReviewStore,
          {
            provide: AssessmentApi,
            useValue: {
              ...calls,
              view: vi.fn((_t: number, _c: number, round?: 1 | 2) => of(open(round))),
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
