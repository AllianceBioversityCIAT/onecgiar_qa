// @akili-spec bugfix/ai-enqueue-field-version
import { drizzle } from 'drizzle-orm/mysql2';
import { describe, expect, it } from 'vitest';
import type { DrizzleDB } from '../database/drizzle/drizzle.module.js';
import { DrizzleLoadsStore } from './loads.store.js';

// The generated SQL of the AI-job membership read (design 5, 7.6, DD-3). No MySQL
// answers here (no test database): the builder is read through `toSQL()`, so the
// spec pins what the ONE statement SAYS. It must carry each membership's pin:
// the assessment row of its lowest step, and the version row of its cycle.

const store = new DrizzleLoadsStore(drizzle.mock() as unknown as DrizzleDB);

describe('the AI-job membership statement (design 7.6)', () => {
  const { sql: text, params } = store.buildAiJobMemberships(7).toSQL();

  it('is one select, keeping the load, pending and not-ended filters', () => {
    expect(text).toMatch(/^select /);
    expect(text.match(/\bselect\b/g)).toHaveLength(2); // the statement + the lowest-step subquery
    expect(text).toContain(
      '`timeline_results`.`load_id` = ? and `timeline_results`.`status` = ? and `timeline_results`.`ended_at` is null',
    );
    expect(params).toContain(7);
    expect(params).toContain('pending');
  });

  it('selects the pinned number and the version row id next to the old columns', () => {
    expect(text).toMatch(/^select `timeline_results`\.`result_code`/);
    expect(text).toContain('`result_assessments`.`field_config_version`');
    expect(text).toContain('`field_config_versions`.`id`');
  });

  it('joins the assessment row of the LOWEST step of that membership, not any row', () => {
    expect(text).toContain(
      'left join `result_assessments` on (`result_assessments`.`timeline_result_id` = `timeline_results`.`id` and `result_assessments`.`step_position` = (select min(`step_position`) from `result_assessments` `lowest_step` where `lowest_step`.`timeline_result_id` = `timeline_results`.`id`))',
    );
  });

  it('joins the version row on the membership cycle AND the pinned number', () => {
    expect(text).toContain(
      'left join `field_config_versions` on (`field_config_versions`.`cycle_id` = `timeline_results`.`cycle_id` and `field_config_versions`.`number` = `result_assessments`.`field_config_version`)',
    );
  });

  it('keeps the order by result code', () => {
    expect(text).toMatch(/order by `timeline_results`\.`result_code` asc$/);
  });
});
