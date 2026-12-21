// @akili-spec changes/lead-round-two-counts (RTL-R-1, RTL-R-2, RTL-R-3, design 7, DD-1, DD-2, DD-5)
import { drizzle } from 'drizzle-orm/mysql2';
import { describe, expect, it, vi } from 'vitest';
import type { DrizzleDB } from '../database/drizzle/drizzle.module.js';
import { resolveAccess } from './scope.js';
import { DrizzleWorklistStore, type WorklistScope } from './worklist.store.js';

// The counters statement gains three conditional sums (the Lead's round-2
// buckets) without a new statement and without touching its group-by. No
// database answers here: the builder is read through `toSQL()`, and the
// mapper is fed the rows MySQL would return (SUM comes back as a DECIMAL string).

const store = new DrizzleWorklistStore(drizzle.mock() as unknown as DrizzleDB);

function scope(overrides: Partial<WorklistScope> = {}): WorklistScope {
  return {
    timelineId: 7,
    userId: 10,
    access: resolveAccess(
      {
        assignments: [
          {
            roleCode: 'ADMIN',
            roleIsActive: true,
            isActive: true,
            revokedAt: null,
            resultTypeKey: null,
            programId: null,
          },
        ],
        programScope: [],
        exclusions: [],
      } as never,
      [],
    ),
    assessmentStepPosition: 1,
    roundTwoStepPositions: [3, 4, 5],
    clarificationWindowOpen: false,
    hideAutoValidated: false,
    ...overrides,
  };
}

describe('DrizzleWorklistStore counters: the Lead round-2 buckets', () => {
  const text = () => store.buildCountQuery(scope()).toSQL().sql;

  it('selects three SUM(CASE ...) aggregates, one per bucket, plus the three Lead comment sums', () => {
    // changes/lead-round-two-worklist-counts: three more SUM(CASE ...) (disagreed pending,
    // accepted unchanged pending, decided; the service adds the total) ride the same statement; their pins live
    // in worklist.store-lead-pending.spec.ts. changes/lead-unsent-escalation-warning adds one
    // (`leadUnsent`), pinned in worklist.store-lead-unsent.spec.ts.
    const sums = [...text().matchAll(/SUM\(CASE/g)];
    expect(sums).toHaveLength(3 + 3 + 1);
    for (const bucket of ['quality_assessed', 'escalated']) {
      expect(text()).toContain(`'${bucket}'`);
    }
    expect(text()).toContain('`leadValidated`');
    expect(text()).toContain('`leadEscalated`');
    expect(text()).toContain('`leadNotYet`');
  });

  it('reads the Lead row through the timeline lead_assessors step, not the current step', () => {
    const sql = text();
    expect(sql).toContain('`lead_row`.`timeline_result_id`');
    expect(sql).toContain('`lead_row`.`step_position`');
    expect(sql).toContain("`audience` = 'lead_assessors'");
    expect(sql).toContain('`timeline_results`.`entry_round` = 2');
    expect(sql).toContain('`timeline_results`.`ended_at` IS NULL');
    expect(sql).toContain("`timeline_results`.`status` = 'pending'");
  });

  it('keeps the group-by exactly as it was (DD-5)', () => {
    expect(text()).toMatch(
      /group by status_key, `result_assessments`.`status`$/,
    );
  });

  it('never words the Auto-validated rule as a <> comparison, with Auto-validated shown', () => {
    expect(text()).not.toContain("<> 'auto_validated'");
  });

  it('maps the DECIMAL strings MySQL returns for SUM into numbers', async () => {
    vi.spyOn(store, 'buildCountQuery').mockReturnValue([
      {
        status: 'pending',
        assessmentStatus: null,
        count: '5',
        leadValidated: '2',
        leadEscalated: '1',
        leadNotYet: '3',
        // changes/lead-round-two-worklist-counts: the three comment sums are strings too.
        leadDisagreedPending: '4',
        leadAcceptedUnchangedPending: '6',
        leadDecided: '9',
        leadUnsent: '7',
      },
    ] as never);
    const groups = await store.countByStatus(scope());
    expect(groups).toEqual([
      {
        status: 'pending',
        assessmentStatus: null,
        count: 5,
        leadValidated: 2,
        leadEscalated: 1,
        leadNotYet: 3,
        leadDisagreedPending: 4,
        leadAcceptedUnchangedPending: 6,
        leadDecided: 9,
        leadUnsent: 7,
      },
    ]);
    expect(typeof groups[0]!.leadDisagreedPending).toBe('number');
    expect(typeof groups[0]!.leadAcceptedUnchangedPending).toBe('number');
    expect(typeof groups[0]!.leadDecided).toBe('number');
    expect(typeof groups[0]!.leadValidated).toBe('number');
    expect(typeof groups[0]!.leadEscalated).toBe('number');
    expect(typeof groups[0]!.leadNotYet).toBe('number');
    vi.restoreAllMocks();
  });
});
