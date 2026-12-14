// @akili-spec move-ahead-early/worklist
import { roundTwoViewFixture } from './review.round2-fixture';
import { tpbViewFixture } from './review.round2-judge-fixture';
import { toReviewVm, withdrawOpen } from './review.mapper';

/**
 * Front contract § 4: a result moved early reaches the Lead (step 3) and the TPB (step 4) before their step opens.
 * The review gates its controls on the assessment GET alone (`writable` / `readOnlyReason`); no step state read by the
 * front may lock a moved result while its step is still `upcoming`.
 */
describe('review on a result moved early, the step still upcoming (move-ahead-early § 4)', () => {
  it('Lead: a moved result (writable, no reason) opens with every write control and no banner', () => {
    const view = roundTwoViewFixture({ writable: true, readOnlyReason: null });
    const vm = toReviewVm(view, true, 1053, 'lead');
    expect(vm.banner).toBeNull();
    expect(vm.writable).toBe(true);
    expect(vm.canFinish).toBe(true);
    expect(vm.header).toBeTruthy();
    // The Lead may withdraw on a moved result while step 3 is upcoming.
    expect(withdrawOpen(view)).toBe(true);
  });

  it('Lead: an unmoved result on the same timeline (step_upcoming) opens read only with the step banner', () => {
    const view = roundTwoViewFixture({ writable: false, readOnlyReason: 'step_upcoming' });
    const vm = toReviewVm(view, true, 1053, 'lead');
    expect(vm.banner).toBe('Step 3 · Lead assessors has not opened yet. You can read the assessment.');
    expect(vm.canFinish).toBe(false);
    expect(vm.canValidate).toBe(false);
    expect(withdrawOpen(view)).toBe(false);
  });

  it('TPB: a moved result (writable, no reason) opens with no banner and Finish offered; an unmoved one stays read only', () => {
    const moved = toReviewVm(tpbViewFixture(undefined, { writable: true, readOnlyReason: null }), true, 1053, 'tpb');
    expect(moved.banner).toBeNull();
    expect(moved.canFinish).toBe(true);
    const unmoved = toReviewVm(tpbViewFixture(undefined, { writable: false, readOnlyReason: 'step_upcoming' }), true, 1053, 'tpb');
    expect(unmoved.banner).toBe('Step 4 · TPB has not opened yet. You can read the assessment.');
    expect(unmoved.canFinish).toBe(false);
  });
});
