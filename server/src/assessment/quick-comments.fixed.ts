// @akili-spec assessment/step-1-assessment
import { RoleCode } from '../users/permissions.js';

// F-006: the fixed quick comments of the old QA platform, served with every
// role's list (Ángel + Juanda, 25-nov-2026: the old texts as a fixed list now,
// admin-editable later). Source: the old platform's yearly process file
// `QA/server/sql/2025/QA_PROCCES_2025/9.QUICK_COMMENTS.txt` (same text in the
// 2023 and 2024 folders), which fed its `qa_quick_comments` table.
//
// They live in code, not in `quick_comments`: a row there needs a `created_by`
// user and its unique key is per saved text, while this list belongs to the
// platform. Ids are negative and stable so they never meet an autoincrement id.

/** The day the old platform created `qa_quick_comments` (migration 1635340500958). */
const FIXED_SINCE = '2021-10-27T00:00:00.000Z';

interface FixedQuickComment {
  readonly id: number;
  readonly body: string;
}

/** "Assessors quick comments" of the old platform. */
const ASSESSOR_TEXTS: readonly FixedQuickComment[] = [
  { id: -1, body: 'One of the links is not working - [link]' },
  { id: -2, body: 'Check typo - [specify]' },
  { id: -3, body: 'Please spell out acronyms' },
  { id: -4, body: 'Please include updated reference link' },
  { id: -5, body: 'Please provide reason or justification' },
  { id: -6, body: 'Please provide publicly available evidence' },
  { id: -7, body: 'Please provide quantitative information' },
  { id: -8, body: 'This information/link to evidence is required' },
  {
    id: -9,
    body: 'Policy recommendations by CGIAR are not to be considered as Policy change, but could be reported as Innovation use',
  },
  { id: -10, body: 'It is/is not part of Web of Science (WOS) core collection' },
  { id: -11, body: 'It is/is not an open access journal article' },
  { id: -12, body: 'Please provide evidence for the Impact Area score 2' },
  {
    id: -13,
    body: 'Please make the title more informative and add the following aspects (select): “what it is”, “what it does”, “for what/whom” and “from/by whom”. Suggested title: (specify)',
  },
  {
    id: -14,
    body: 'The description is not clear enough to a non-specialist audience, please specify/clarify...',
  },
];

/** "TPB quick comments" of the old platform ("resported" typo of the source fixed). */
const TPB_TEXTS: readonly FixedQuickComment[] = [
  { id: -101, body: 'The already reported data is correct - nothing to change' },
  { id: -102, body: 'Please implement the changes suggested by the assessor' },
];

/**
 * Role → its fixed texts. The old platform had only assessors (Lead, TPB and
 * PPU were flags on an assessor), so the Lead, who reviews the same fields,
 * keeps the assessor texts; the TPB keeps its own section. The old platform had
 * no PPU texts, so the PPU has none.
 */
const FIXED_BY_ROLE: Readonly<Record<string, readonly FixedQuickComment[]>> = {
  [RoleCode.ASSESSOR]: ASSESSOR_TEXTS,
  [RoleCode.LEAD_ASSESSOR]: ASSESSOR_TEXTS,
  [RoleCode.TPB]: TPB_TEXTS,
  [RoleCode.PPU]: [],
};

/** The fixed quick comments of a role, in the old platform's order. */
export function fixedQuickComments(
  role: string,
): { id: number; body: string; createdAt: string }[] {
  return (FIXED_BY_ROLE[role] ?? []).map((text) => ({
    id: text.id,
    body: text.body,
    createdAt: FIXED_SINCE,
  }));
}
