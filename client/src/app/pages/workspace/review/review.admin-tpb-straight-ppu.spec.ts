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
import { tpbViewFixture } from './review.round2-judge-fixture';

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
});
