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
import { ReviewRound, ReviewRoundSwitch, RoundSummaries } from './review-round-switch';
import { ReviewStore, canSwitchRound } from './review-store';
import { EARLIER_ROUND_BANNER, toReviewVm } from './review.mapper';

describe('Round 1 / Round 2 switch (LRL-R-4)', () => {
  it('is offered to an Admin on a result with an earlier round, and to nobody else', () => {
    expect(canSwitchRound(true, true)).toBe(true);
    expect(canSwitchRound(false, true)).toBe(false);
    expect(canSwitchRound(true, false)).toBe(false);
  });

  /** The round tabs, in the order drawn. */
  const tabs = (el: HTMLElement) => [...el.querySelectorAll<HTMLButtonElement>('[role="tablist"] > [role="tab"]')];
  /** The tab of a round, found by its name (never by position). */
  const tab = (el: HTMLElement, round: ReviewRound) => tabs(el).find((t) => t.querySelector('[data-round-name]')?.textContent?.trim() === `Round ${round}`)!;
  const stateOf = (t: HTMLElement) => t.querySelector('[data-round-state]')?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  it('draws both rounds and emits the round picked', () => {
    const fixture = TestBed.createComponent(ReviewRoundSwitch);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const picked: number[] = [];
    fixture.componentInstance.roundChange.subscribe((r) => picked.push(r));
    expect(tabs(el).map((t) => t.querySelector('[data-round-name]')?.textContent?.trim())).toEqual(['Round 1', 'Round 2']);
    tab(el, 1).click();
    fixture.detectChanges();
    expect(picked).toEqual([1]);
  });

  // Yeck with Angel (11-dic): "pon más visual este tab de las rondas, porque no es visible". The switch was a small grey
  // pill, the twin of "Act as" below it: Angel never saw that round 1 had more comments (qatest 10182 TL50).
  describe('as the tabs of the result header', () => {
    const escalated = { status: 'escalated', assessedBy: [], finishedAt: '2026-12-01T14:04:56.000Z' } as const;
    const returned = { status: 'returned', assessedBy: [], finishedAt: '2026-11-30T19:50:44.000Z' } as const;
    const mount = (round: ReviewRound, summaries: RoundSummaries = {}) => {
      const fixture = TestBed.createComponent(ReviewRoundSwitch);
      fixture.componentRef.setInput('round', round);
      fixture.componentRef.setInput('summaries', summaries);
      fixture.detectChanges();
      const picks: number[] = [];
      fixture.componentInstance.roundChange.subscribe((r) => picks.push(r));
      return { fixture, el: fixture.nativeElement as HTMLElement, picks };
    };

    it('is a named tablist of the rounds in order; only the round on screen is selected and in the Tab order', () => {
      const { el } = mount(2);
      const list = el.querySelector('[role="tablist"]')!;
      expect(list.getAttribute('aria-label')).toBe('Assessment rounds');
      expect(tabs(el).map((t) => t.getAttribute('aria-selected'))).toEqual(['false', 'true']);
      expect(tabs(el).map((t) => t.tabIndex)).toEqual([-1, 0]);
      expect(tabs(el).every((t) => t.type === 'button')).toBe(true);
    });

    it('marks Round 2 as the latest round, and Round 1 alone', () => {
      const { el } = mount(2);
      expect(tab(el, 2).querySelector('[data-round-latest]')?.textContent?.trim()).toBe('Latest');
      expect(tab(el, 1).querySelector('[data-round-latest]')).toBeNull();
    });

    it('says how each round stands from the views the page read, and never guesses a round it has not read', () => {
      const { fixture, el } = mount(2, { 2: escalated });
      expect(stateOf(tab(el, 2))).toBe('Escalated to TPB on 01 Dec');
      // Round 1 not read yet: what is known for sure (it is the earlier round, and it opens read only).
      expect(stateOf(tab(el, 1))).toBe('Earlier round, opens read only');
      fixture.componentRef.setInput('round', 1);
      fixture.componentRef.setInput('summaries', { 1: returned, 2: escalated });
      fixture.detectChanges();
      expect(stateOf(tab(el, 1))).toBe('Returned to program on 30 Nov'); // 19:50 UTC = 20:50 in Rome, still 30 Nov
      expect(stateOf(tab(el, 2))).toBe('Escalated to TPB on 01 Dec');
      expect(tabs(el).map((t) => t.getAttribute('aria-selected'))).toEqual(['true', 'false']);
    });

    it('QA-02 (a): round 2 ended `escalated` straight to the PPU reads "Sent to PPU", never "Escalated to TPB"', () => {
      const { fixture, el } = mount(2, { 2: escalated });
      fixture.componentRef.setInput('straightToPpu', true);
      fixture.detectChanges();
      expect(stateOf(tab(el, 2))).toBe('Sent to PPU on 01 Dec');
      // Only that end: an open round 2, or round 1, never takes the words.
      fixture.componentRef.setInput('straightToPpu', false);
      fixture.componentRef.setInput('summaries', { 1: returned, 2: { status: 'pending', assessedBy: [], finishedAt: null } });
      fixture.detectChanges();
      expect(stateOf(tab(el, 2))).toBe('In review');
      expect(stateOf(tab(el, 1))).toBe('Returned to program on 30 Nov');
    });

    it('an open round 2 reads "In review"; a round 1 that ended unfinished reads "Not finished"', () => {
      const { fixture, el } = mount(2, { 2: { status: 'pending', assessedBy: [], finishedAt: null } });
      expect(stateOf(tab(el, 2))).toBe('In review');
      fixture.componentRef.setInput('summaries', { 1: null, 2: null });
      fixture.detectChanges();
      expect(stateOf(tab(el, 1))).toBe('Not finished');
      expect(stateOf(tab(el, 2))).toBe('In review');
    });

    it('a status a newer server adds shows as sent, never as "In review"', () => {
      const { el } = mount(2, { 2: { status: 'withdrawn_by_admin' as never, assessedBy: [], finishedAt: '2026-12-01T14:04:56.000Z' } });
      expect(stateOf(tab(el, 2))).toBe('withdrawn_by_admin on 01 Dec');
    });

    it('arrow keys, Home and End move the focus between the tabs without opening a round; a click opens it', () => {
      const { fixture, el, picks } = mount(2);
      document.body.appendChild(el);
      try {
        tab(el, 2).focus();
        tab(el, 2).dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }));
        expect(document.activeElement).toBe(tab(el, 1));
        tab(el, 1).dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }));
        expect(document.activeElement).toBe(tab(el, 2)); // wraps around
        tab(el, 2).dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }));
        expect(document.activeElement).toBe(tab(el, 1));
        tab(el, 1).dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }));
        expect(document.activeElement).toBe(tab(el, 2));
        tab(el, 2).dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
        expect(document.activeElement).toBe(tab(el, 1)); // wraps around
        tab(el, 1).dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
        expect(document.activeElement).toBe(tab(el, 2));
        expect(picks).toEqual([]);
        tab(el, 1).click();
        fixture.detectChanges();
        expect(picks).toEqual([1]);
      } finally {
        el.remove();
      }
    });

    it('while a round loads the list is busy, the picked tab spins, and a second pick sends nothing', () => {
      const { fixture, el, picks } = mount(2);
      tab(el, 1).click();
      fixture.componentRef.setInput('busy', true);
      fixture.detectChanges();
      expect(el.querySelector('[role="tablist"]')!.getAttribute('aria-busy')).toBe('true');
      expect(tabs(el).map((t) => t.getAttribute('aria-disabled'))).toEqual(['true', 'true']);
      expect(tab(el, 1).querySelector('[data-round-busy]')).not.toBeNull();
      expect(tab(el, 2).querySelector('[data-round-busy]')).toBeNull();
      tab(el, 1).click();
      fixture.detectChanges();
      expect(picks).toEqual([1]);
    });
  });

  describe('the option drawn as picked', () => {
    /** The selected tab's name, when its Tab order agrees (the only tab reachable with Tab). */
    const picked = (el: HTMLElement) =>
      tabs(el)
        .flatMap((t) => (t.getAttribute('aria-selected') === 'true' && t.tabIndex === 0 ? [t.querySelector('[data-round-name]')?.textContent?.trim()] : []))
        .join('|');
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
      tab(el, 1).click();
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
      tab(el, 1).click();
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

    it('keeps how each round stands for its tab: round 2 from the first read, round 1 once opened, both on the way back', async () => {
      const ended = { status: 'escalated', assessedBy: [], finishedAt: '2026-12-01T14:04:56.000Z' } as const;
      const back = { status: 'returned', assessedBy: [], finishedAt: '2026-11-30T19:50:44.000Z' } as const;
      const api = {
        view: vi.fn<(t: number, c: number, round?: 1 | 2) => Observable<AssessmentView>>((_t, _c, round) =>
          of(round === 1 ? { ...earlier(), round: 1, assessment: back } : { ...latest(), assessment: ended }),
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
      await store.load('9890', '29');
      expect(store.roundSummaries()).toEqual({ 2: ended });
      await store.selectRound(1);
      expect(store.roundSummaries()).toEqual({ 1: back, 2: ended });
      await store.selectRound(2);
      expect(store.roundSummaries()).toEqual({ 1: back, 2: ended });
      // Another result starts over: nothing of 9890 travels to it.
      api.view.mockImplementation((_t, c) => of({ ...latest(), header: { ...latest().header, resultCode: c }, assessment: null }));
      await store.load('9891', '29');
      expect(store.roundSummaries()).toEqual({ 2: null });
    });

    describe('the round-1 banner (Mariagiulia, 2026-12-18: "pick a role in Act as" on round 1, where no Act as is drawn)', () => {
      const adminRead = { writable: false, readOnlyReason: 'admin_read_only', actingRoles: ['ASSESSOR'], actingRole: null } as const;
      const onRoundOne = async (roundOne: AssessmentView) => {
        const api = {
          view: vi.fn<(t: number, c: number, round?: 1 | 2) => Observable<AssessmentView>>((_t, _c, round) =>
            of(round === 1 ? roundOne : { ...latest(), ...adminRead, actingRoles: ['LEAD_ASSESSOR'] }),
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
        await store.load('9890', '29');
        await store.selectRound(1);
        expect(store.readOnly()).toBe(true); // control: the picker is hidden on round 1
        return store;
      };

      it('an Admin offered roles is sent to Round 2, never to "Act as"; back on Round 2 the round-1 text is gone', async () => {
        const store = await onRoundOne(viewFixture(adminRead));
        expect(store.vm()!.banner).toBe(EARLIER_ROUND_BANNER);
        await store.selectRound(2);
        expect(store.viewingEarlier()).toBe(false);
        expect(store.vm()!.banner).not.toBe(EARLIER_ROUND_BANNER);
      });

      it('a round 1 the API calls writable still says it is read only', async () => {
        const store = await onRoundOne(viewFixture({ writable: true, readOnlyReason: null }));
        expect(store.vm()!.banner).toBe(EARLIER_ROUND_BANNER);
      });

      it('an Admin with no role keeps "not assigned" (Round 2 would not let it review either)', async () => {
        const store = await onRoundOne(viewFixture({ ...adminRead, actingRoles: [] }));
        expect(store.vm()!.banner).toBe('View only for admins: you are not assigned to assess this timeline.');
      });

      it('a finished round 1 keeps its own banner', async () => {
        const store = await onRoundOne(viewFixture({ writable: false, readOnlyReason: 'finished' }));
        expect(store.vm()!.banner).not.toBe(EARLIER_ROUND_BANNER);
        expect(store.vm()!.banner).toContain('Finished by');
      });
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
