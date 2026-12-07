// @akili-spec changes/round-one-second-assessment (FR-11, DD-9)
import { drizzle } from 'drizzle-orm/mysql2';
import { describe, expect, it } from 'vitest';
import type { DrizzleDB } from '../database/drizzle/drizzle.module.js';
import { DrizzleLoadsStore } from './loads.store.js';

// No MySQL answers here: the builder is read through `toSQL()`, so the spec
// pins what the statement SAYS. Only the expiry (`timeline_closed`) may skip a
// membership that waits for its second assessment; the real-database cases are
// in `loads.store.expiry-guard.mysql.spec.ts`.

const store = new DrizzleLoadsStore(drizzle.mock() as unknown as DrizzleDB);
const AT = new Date('2026-12-07T10:00:00Z');
const PLAIN =
  'update `timeline_results` set `ended_at` = ?, `end_reason` = ? where (`timeline_results`.`id` in (?, ?) and `timeline_results`.`ended_at` is null)';

describe('the membership end statement (FR-11)', () => {
  it('timeline_closed skips a membership whose round-1 assessment has a first end and is still pending', () => {
    const { sql: text, params } = store
      .buildEndMemberships([5, 6], AT, 'timeline_closed')
      .toSQL();
    expect(text).toBe(
      `${PLAIN.slice(0, -1)} and not exists (select 1 from \`result_assessments\` where (\`result_assessments\`.\`timeline_result_id\` = \`timeline_results\`.\`id\` and \`result_assessments\`.\`first_ended_by\` is not null and \`result_assessments\`.\`status\` = ?)))`,
    );
    expect(params).toEqual([
      '2026-12-07 10:00:00.000',
      'timeline_closed',
      5,
      6,
      'pending',
    ]);
  });

  it.each(['released_qaed', 'returned'] as const)(
    "%s keeps today's statement, with no guard",
    (reason) => {
      const { sql: text, params } = store
        .buildEndMemberships([5, 6], AT, reason)
        .toSQL();
      expect(text).toBe(PLAIN);
      expect(params).toEqual(['2026-12-07 10:00:00.000', reason, 5, 6]);
    },
  );
});
