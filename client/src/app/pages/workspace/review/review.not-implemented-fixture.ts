// @akili-spec changes/lead-not-implemented-highlight
// Test fixture (QA-02 a): thread items and views with the Lead's "Not implemented" as each reader gets them from
// `GET …/assessment` (front contract of `changes/lead-not-implemented-highlight` § 1, § 3). Used by specs only.
import { AssessmentView, ThreadItem } from '../../../core/api/assessment.models';
import { roundTwoViewFixture, threadItem, withField } from './review.round2-fixture';

export const NI_AT = '2026-12-16T10:00:00.000Z';
export const NI = { decision: 'not_implemented' as const, body: 'Accepted, but the value is the same.', decidedAt: NI_AT };
export const ESCALATE = { decision: 'escalate' as const, body: 'TPB should look.', decidedAt: NI_AT };
const accept = { id: 71, kind: 'accept' as const, body: null, respondedBy: { name: 'Pepa Program' }, respondedAt: '2026-11-18T14:00:00.000Z' };

/** A round-1 comment the program accepted, as the Lead reads it on a timeline with a PPU step. */
export const acceptedItem = (over: Partial<ThreadItem> = {}): ThreadItem =>
  threadItem({ state: 'accepted', response: accept, decidable: true, choices: ['escalate', 'not_implemented'], decisionRequired: false, ...over });

/** The Lead's view with the description's thread replaced (its own round-2 comment taken out: it is not this story's). */
export const leadView = (thread: readonly ThreadItem[], over: Partial<AssessmentView> = {}): AssessmentView =>
  withField('general.description', (f) => ({ ...f, thread, comments: [] }), roundTwoViewFixture(over));

/** A not-implemented comment as a TPB reads it in a mixed result: context only. */
export const tpbContextItem = (over: Partial<ThreadItem> = {}): ThreadItem =>
  threadItem({ commentId: 43, state: 'not_implemented', response: accept, round: 1, decidable: false, choices: [], leadDecision: NI, ...over });

/** A not-implemented case as the PPU reads it: straight from the Lead, no TPB decision. */
export const ppuNiItem = (over: Partial<ThreadItem> = {}): ThreadItem =>
  threadItem({ commentId: 43, state: 'not_implemented', response: accept, round: 1, decidable: true, choices: ['ppu_done'], leadDecision: NI, ...over });
