// @akili-spec changes/lead-not-implemented-highlight
// Santi (qatest, result 10217): an Admin acting as TPB on a result that went straight to the PPU read "In review" on the
// Round 2 tab and "Step 4 · Third-Party Broker review" in the header, while the status said Pending PPU. The server status
// is the source of truth (front contract § 3): the TPB never reviews a not-implemented-only result.
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Observable, of } from 'rxjs';
import { AssessmentApi } from '../../../core/api/assessment-api';
import { AssessmentView, CommentThread, QuickComment } from '../../../core/api/assessment.models';
import { AuthSession } from '../../../core/auth/auth-session';
import { Toasts } from '../../../core/http/toasts';
import { ReviewRoundSwitch } from './review-round-switch';
import { ReviewStore } from './review-store';
import { readOnlyBanner, toHeaderVm } from './review.mapper';
import { tpbItem, tpbViewFixture } from './review.round2-judge-fixture';

/** What the server answers an Admin acting as TPB on a result the Lead sent straight to the PPU: the TPB's own assessment never started. */
const adminTpbStraightToPpu = (over: Partial<AssessmentView['header']> = {}): AssessmentView => {
  const base = tpbViewFixture();
  return {
    ...base,
    writable: false,
    readOnlyReason: 'step_closed',
    actingRoles: ['TPB'],
    actingRole: 'TPB',
    assessment: { status: 'pending', assessedBy: [], finishedAt: null },
    header: { ...base.header, status: 'pending_ppu', reviewerRole: 'TPB', ...over },
  };
};

describe('Admin acting as TPB on a result sent straight to the PPU', () => {
  let store: ReviewStore;
  const load = async (view: AssessmentView) => {
    const api = {
      view: vi.fn<(t: number, c: number) => Observable<AssessmentView>>(() => of(view)),
      quickComments: vi.fn<(role: string) => Observable<readonly QuickComment[]>>(() => of([])),
      programResponses: vi.fn<(t: number, c: number) => Observable<readonly CommentThread[]>>(() => of([])),
    };
    TestBed.configureTestingModule({
      providers: [
        ReviewStore,
        { provide: AssessmentApi, useValue: api },
        { provide: Toasts, useValue: { error: vi.fn(), success: vi.fn(), info: vi.fn() } },
        { provide: AuthSession, useValue: { user: signal({ id: 1 }) } },
      ],
    });
    store = TestBed.inject(ReviewStore);
    await store.load('9890', '29');
  };

  it('the store marks the round 2 view as straight to the PPU (server status Pending PPU, TPB assessment not started)', async () => {
    await load(adminTpbStraightToPpu());
    expect(store.roundTwoStraightToPpu()).toBe(true);
  });

  it('the Round 2 tab reads "Sent to PPU", never "In review"', async () => {
    await load(adminTpbStraightToPpu());
    const fixture = TestBed.createComponent(ReviewRoundSwitch);
    fixture.componentRef.setInput('round', 2);
    fixture.componentRef.setInput('summaries', store.roundSummaries());
    fixture.componentRef.setInput('straightToPpu', store.roundTwoStraightToPpu());
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const state = [...el.querySelectorAll('[role="tab"]')].find((t) => t.textContent?.includes('Round 2'))!.querySelector('[data-round-state]')!.textContent!.trim();
    expect(state).toBe('Sent to PPU');
  });

  it('the header does not present the TPB step as the one in progress', () => {
    const view = adminTpbStraightToPpu();
    expect(toHeaderVm(view).step).not.toMatch(/Third-Party Broker|TPB/);
    // The banner says why there is nothing to do, never "<TPB step> is closed" nor "Sent to PPU is closed".
    expect(readOnlyBanner('step_closed', view, 'tpb')).toBe('This result went straight to the PPU, so the TPB does not review it. The assessment is read only.');
    expect(readOnlyBanner('step_upcoming', view, 'tpb')).toBe('This result went straight to the PPU, so the TPB does not review it. The assessment is read only.');
    expect(readOnlyBanner('step_closed', view, 'tpb')).not.toMatch(/Third-Party Broker review|is closed/);
  });

  it('a mixed result (escalated, Pending for TPB review) and the TPB who really finished keep the TPB step and "In review"', async () => {
    const mixed = adminTpbStraightToPpu({ status: 'pending_tpb_review' });
    await load(mixed);
    expect(store.roundTwoStraightToPpu()).toBe(false);
    expect(toHeaderVm(mixed).step).toBe('Step 4 · TPB');
    const finished: AssessmentView = { ...adminTpbStraightToPpu(), assessment: { status: 'escalated', assessedBy: [], finishedAt: '2026-12-16T12:00:00.000Z' } };
    expect(toHeaderVm(finished).step).toBe('Step 4 · TPB');
  });

  // Santi (qatest, 10217 after the PPU's Done): the result ends Quality Assessed and the TPB still never reviewed it. The
  // status alone no longer tells a straight-to-PPU result from one the Lead closed itself, so the Lead's rulings decide.
  const niDone = tpbItem({
    state: 'done',
    choices: [],
    decidable: false,
    leadDecision: { decision: 'not_implemented', body: 'Accepted but not changed.', decidedAt: '2026-12-16T11:00:00.000Z' },
    decision: { decision: 'ppu_done', body: null, decidedAt: '2026-12-16T15:00:00.000Z' },
  });
  const adminTpbFinal = (status: AssessmentView['header']['status'], thread = [niDone], reason: AssessmentView['readOnlyReason'] = 'admin_read_only'): AssessmentView => {
    const base = tpbViewFixture(thread);
    return {
      ...base,
      writable: false,
      readOnlyReason: reason,
      actingRoles: ['TPB'],
      actingRole: 'TPB',
      assessment: { status: 'pending', assessedBy: [], finishedAt: null },
      header: { ...base.header, status, reviewerRole: 'TPB' },
    };
  };

  it('after the PPU Done (Quality Assessed) the tab, the header and the banner still say it went straight to the PPU', async () => {
    const view = adminTpbFinal('quality_assessed');
    await load(view);
    expect(store.roundTwoStraightToPpu()).toBe(true);
    expect(toHeaderVm(view).step).not.toMatch(/Third-Party Broker|TPB/);
    expect(readOnlyBanner('admin_read_only', view, 'tpb')).toBe('This result went straight to the PPU, so the TPB does not review it. The assessment is read only.');
    expect(readOnlyBanner('step_closed', view, 'tpb')).toBe('This result went straight to the PPU, so the TPB does not review it. The assessment is read only.');
  });

  it('an Unresolved straight-to-PPU result (PPU step closed) reads the same', async () => {
    const view = adminTpbFinal('unresolved');
    await load(view);
    expect(store.roundTwoStraightToPpu()).toBe(true);
    expect(toHeaderVm(view).step).not.toMatch(/Third-Party Broker|TPB/);
  });

  it('a Quality Assessed result whose Lead escalated (it went through the TPB) or ruled nothing keeps the TPB step', async () => {
    const throughTpb = adminTpbFinal('quality_assessed', [tpbItem({ state: 'done', choices: [], decidable: false })]);
    await load(throughTpb);
    expect(store.roundTwoStraightToPpu()).toBe(false);
    expect(toHeaderVm(throughTpb).step).toBe('Step 4 · TPB');
    const leadClosedIt = adminTpbFinal('quality_assessed', []);
    expect(toHeaderVm(leadClosedIt).step).toBe('Step 4 · TPB');
    expect(readOnlyBanner('admin_read_only', leadClosedIt, 'tpb')).toBe('View only. To act as a reviewer on this result, pick a role in "Act as".');
  });
});
