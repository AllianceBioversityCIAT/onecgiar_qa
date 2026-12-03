// @akili-spec bugfix/round-2-review-labels
// DD-11 in SQL: the state the program reads for a comment row of `assessment_comments`.
// Shared by the SP view store and the QA worklist store (FR-2), so the two lists
// cannot drift. Lives outside both stores: neither imports the other for it.
import { sql, type SQL } from 'drizzle-orm';
import { REVIEW_STATES, STATE_OF_KIND } from './sp-view/sp-state.js';

const id = (name: string) => sql.identifier(name);

/** DD-11 in SQL: the state the program reads for the comment row (same table as `programSideState`). */
export function programStateSql(): SQL<string> {
  const latestOf = (column: string) =>
    sql`(SELECT ${id('sp_comment_responses')}.${id(column)} FROM ${id('sp_comment_responses')} WHERE ${id('sp_comment_responses')}.${id('comment_id')} = ${id('assessment_comments')}.${id('id')} ORDER BY ${id('sp_comment_responses')}.${id('id')} DESC LIMIT 1)`;
  // A clarification request the assessor already answered reads `open`.
  const answered = sql`EXISTS (SELECT 1 FROM ${id('comment_clarification_answers')} WHERE ${id('comment_clarification_answers')}.${id('response_id')} = ${latestOf('id')})`;
  const kinds = sql.join(
    Object.entries(STATE_OF_KIND).map(([kind, state]) =>
      kind === 'request_clarification'
        ? sql`WHEN ${kind} THEN CASE WHEN ${answered} THEN 'open' ELSE ${state} END`
        : sql`WHEN ${kind} THEN ${state}`,
    ),
    sql.raw(' '),
  );
  const reviewStates = sql.join(
    REVIEW_STATES.map((s) => sql`${s}`),
    sql.raw(', '),
  );
  return sql<string>`(CASE WHEN ${id('assessment_comments')}.${id('state')} IN (${reviewStates}) THEN COALESCE(CASE ${latestOf('kind')} ${kinds} END, 'open') ELSE ${id('assessment_comments')}.${id('state')} END)`;
}
