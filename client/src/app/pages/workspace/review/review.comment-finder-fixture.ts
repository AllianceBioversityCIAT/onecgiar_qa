// F-051 by round. Test fixture: result 10182 on timeline 50 as qatest answered it (GET only, 11-Dec-2026), trimmed to
// the fields that hold comments. Round 1: 7 comments of the QA Tester (author 1047). Round 2 read as Lead: the 2
// escalated round-1 comments in the card's thread (33, 39) and 1 round-2 comment (68, «test», author 1060). The
// Results row of the same result says `comments: 8`. Used by the specs only.
import { AssessmentComment, AssessmentField, AssessmentView, ThreadItem, WorklistRow } from '../../../core/api/assessment.models';
import { comment, field, viewFixture } from './review.api-fixture';
import { threadItem } from './review.round2-fixture';

export const TESTER = { id: 1047, nickname: 'QA Tester' } as const;
/** Wrote the round-2 comment (68): the Admin acting as Lead on qatest. */
export const ROUND_TWO_AUTHOR = { id: 1060, nickname: 'Assessor MC' } as const;

/** The Results row of 10182 (timeline 50) as `GET …/worklist` answers it: the column «Comments». */
export const ROW_10182: Pick<WorklistRow, 'resultCode' | 'round' | 'comments'> = { resultCode: 10182, round: 2, comments: 8 };

/** The page order of round 1: one id per field, as the round-1 view lists them. */
export const ROUND_ONE_ORDER = [33, 34, 39, 36, 35, 37, 38] as const;

const tester = (id: number, fieldKey: string, body: string, createdAt: string, state: AssessmentComment['state'] = 'open'): AssessmentComment =>
  comment({ id, fieldKey, author: TESTER, body, createdAt, state, stepPosition: 1, round: 1 });

/** A round-1 comment as the Lead reads it in the card in round 2: decided at the end of the review, nothing to decide now. */
const escalated = (commentId: number, body: string, createdAt: string, state: ThreadItem['state']): ThreadItem => {
  const { response: _none, ...item } = threadItem({ commentId, author: TESTER, body, createdAt, state, decidable: false, choices: [] });
  return item;
};

const assessed = (over: Partial<AssessmentField> & Pick<AssessmentField, 'key' | 'label'>): AssessmentField => field({ mode: 'assessed', ...over });

const HEADER = {
  ...viewFixture().header,
  resultCode: 10182,
  title: 'TEST QA Dec batch - Innovation Use 02 - Bilateral projects using the Demand Intelligence Platform',
  resultType: { key: 'innovation_use', label: 'Innovation use' },
  timeline: { id: 50, name: 'First Complementary batch - 2026' },
};

/** `GET …/results/10182/assessment?round=1` (an Admin reads it read only): the 7 comments in the drawer of their field. */
export function roundOne10182(over: Partial<AssessmentView> = {}): AssessmentView {
  return {
    ...viewFixture(),
    round: 1,
    previousMembershipId: null,
    header: { ...HEADER, step: { position: 1, name: 'QA Platform open for assessors' }, status: 'returned_to_program' },
    sections: [
      {
        key: 'general_information',
        label: 'General information',
        fields: [
          assessed({ key: 'general.result_level', label: 'Result level', type: 'single_select', core: true, comments: [tester(33, 'general.result_level', 'Test -Core', '2026-11-30T19:47:06.000Z', 'lead_sided_program')] }),
          assessed({ key: 'general.description', label: 'Description of Result', comments: [tester(34, 'general.description', 'More detail pls', '2026-11-30T19:48:45.000Z')] }),
        ],
      },
      {
        key: 'theory_of_change',
        label: 'Theory of Change',
        fields: [assessed({ key: 'toc.planned_result', label: 'Can this result be mapped to a ToC KPI?', type: 'boolean', core: true, value: true, comments: [tester(39, 'toc.planned_result', 'no', '2026-11-30T19:49:45.000Z', 'tpb_sided_program')] })],
      },
      {
        key: 'geographic_location',
        label: 'Geographic location',
        fields: [assessed({ key: 'geo.scope', label: 'What is the geographic focus of the result?', type: 'single_select', comments: [tester(36, 'geo.scope', 'national', '2026-11-30T19:49:14.000Z')] })],
      },
      {
        key: 'iu_linked_result',
        label: 'Linked innovation development result',
        fields: [
          assessed({
            key: 'innovation_use.linked_result.has_innovation_link',
            label: 'Are you reporting the use of an innovation that has already been reported and quality assessed?',
            type: 'boolean',
            value: true,
            comments: [tester(35, 'innovation_use.linked_result.has_innovation_link', 'google.com', '2026-11-30T19:49:00.000Z')],
          }),
        ],
      },
      {
        key: 'iu_use_level',
        label: 'Use level',
        fields: [
          assessed({
            key: 'innovation_use.use_level.innovation_use_level',
            label: 'How would you assess the current use level of the innovation?',
            type: 'single_select',
            comments: [tester(37, 'innovation_use.use_level.innovation_use_level', 'farmers', '2026-11-30T19:49:24.000Z')],
          }),
        ],
      },
      {
        key: 'evidence',
        label: 'Evidence',
        fields: [assessed({ key: 'evidence.items', label: 'Evidence', type: 'list', core: true, value: [], comments: [tester(38, 'evidence.items', 'test - core - evidence', '2026-11-30T19:49:37.000Z')] })],
      },
    ],
    other: [],
    writable: false,
    readOnlyReason: 'admin_read_only',
    ...over,
  };
}

/** `GET …/results/10182/assessment` read as Lead: round 2, the 2 escalated round-1 comments in the card + comment 68. */
export function roundTwo10182(over: Partial<AssessmentView> = {}): AssessmentView {
  return {
    ...viewFixture(),
    round: 2,
    previousMembershipId: 439,
    leadScope: 'core',
    header: { ...HEADER, step: { position: 3, name: 'Lead assessors' }, status: 'pending' },
    sections: [
      {
        key: 'general_information',
        label: 'General information',
        fields: [
          assessed({
            key: 'general.result_level',
            label: 'Result level',
            type: 'single_select',
            core: true,
            validated: true,
            effectiveValidated: true,
            actionable: true,
            updated: false,
            thread: [escalated(33, 'Test -Core', '2026-11-30T19:47:06.000Z', 'lead_sided_program')],
            comments: [comment({ id: 68, fieldKey: 'general.result_level', author: ROUND_TWO_AUTHOR, body: 'test', stepPosition: 3, round: 2, createdAt: '2026-12-01T14:04:29.000Z' })],
          }),
          assessed({ key: 'general.description', label: 'Description of Result', actionable: true, updated: false, thread: [] }),
        ],
      },
      {
        key: 'theory_of_change',
        label: 'Theory of Change',
        fields: [
          assessed({
            key: 'toc.planned_result',
            label: 'Can this result be mapped to a ToC KPI?',
            type: 'boolean',
            core: true,
            value: true,
            actionable: true,
            updated: false,
            thread: [escalated(39, 'no', '2026-11-30T19:49:45.000Z', 'tpb_sided_program')],
          }),
        ],
      },
    ],
    other: [],
    writable: false,
    readOnlyReason: 'finished',
    actingRoles: ['LEAD_ASSESSOR'],
    actingRole: 'LEAD_ASSESSOR',
    ...over,
  };
}
