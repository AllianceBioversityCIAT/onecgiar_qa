// @akili-spec assessment/step-1-assessment
import { MySqlDialect } from 'drizzle-orm/mysql-core';
import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { timelineResults } from '../database/drizzle/schema/timeline-results.js';
import {
  QA_STATUS_LABELS,
  QA_STATUSES,
  SP_QA_STATUSES,
  STATUS_RULES,
  statusOf,
  statusSqlCase,
  type QaStatus,
  type StatusInputs,
} from './qa-status.js';

// Expected values are literals from the FR-5 table and its scenario *Status
// after each end* (requirements.md), never recomputed from STATUS_RULES.

const base: StatusInputs = {
  membershipStatus: 'pending',
  endReason: null,
  assessmentStatus: null,
  hasClarificationThread: false,
};

describe('statusOf (FR-5 table)', () => {
  it.each<[string, Partial<StatusInputs>, QaStatus]>([
    [
      'auto-validated membership',
      { membershipStatus: 'auto_validated' },
      'auto_validated',
    ],
    ['pending, no assessment', {}, 'pending'],
    ['pending, assessment pending', { assessmentStatus: 'pending' }, 'pending'],
    [
      'returned assessment, clarification thread, membership not ended',
      { assessmentStatus: 'returned', hasClarificationThread: true },
      'clarification_requested',
    ],
    [
      'returned assessment, clarification thread, membership ended returned',
      {
        assessmentStatus: 'returned',
        hasClarificationThread: true,
        endReason: 'returned',
      },
      'clarification_requested',
    ],
    [
      'returned assessment, no clarification thread, membership not ended',
      { assessmentStatus: 'returned' },
      'returned_to_program',
    ],
    [
      'returned assessment, no clarification thread, membership ended returned',
      { assessmentStatus: 'returned', endReason: 'returned' },
      'returned_to_program',
    ],
    // F-034: the program sees the comments only once step 2 has started.
    [
      'returned assessment, membership not ended, step 2 not started: Assessed',
      { assessmentStatus: 'returned', programsStepStarted: false },
      'assessed',
    ],
    [
      'returned assessment, membership not ended, step 2 started',
      { assessmentStatus: 'returned', programsStepStarted: true },
      'returned_to_program',
    ],
    [
      'returned assessment, membership ended returned (the program took it back), step 2 not started',
      {
        assessmentStatus: 'returned',
        endReason: 'returned',
        programsStepStarted: false,
      },
      'returned_to_program',
    ],
    [
      'quality-assessed assessment, step 2 not started: still Quality Assessed',
      { assessmentStatus: 'quality_assessed', programsStepStarted: false },
      'quality_assessed',
    ],
    [
      'quality-assessed assessment, membership not ended',
      { assessmentStatus: 'quality_assessed' },
      'quality_assessed',
    ],
    [
      'quality-assessed assessment, membership released',
      { assessmentStatus: 'quality_assessed', endReason: 'released_qaed' },
      'quality_assessed',
    ],
    // FR-14: the Lead's assessment ended `escalated`.
    [
      'escalated assessment (Lead, round 2), membership not ended',
      { assessmentStatus: 'escalated' },
      'pending_tpb_review',
    ],
    [
      'escalated assessment, membership ended',
      { assessmentStatus: 'escalated', endReason: 'timeline_closed' },
      'pending_tpb_review',
    ],
  ])('%s', (_name, change, expected) => {
    expect(statusOf({ ...base, ...change })).toBe(expected);
  });

  it('gives no status to a membership that is not in QA and has no assessment', () => {
    expect(statusOf({ ...base, membershipStatus: 'not_in_qa' })).toBeNull();
  });

  it('follows the inputs: nothing is stored (scenario Status after each end)', () => {
    // Three pending memberships: one auto-QA'd, one finished with a grey core
    // field, one left alone.
    const results = [
      { ...base, assessmentStatus: 'quality_assessed' as const },
      { ...base, assessmentStatus: 'returned' as const },
      { ...base },
    ].map(statusOf);
    expect(results).toEqual([
      'quality_assessed',
      'returned_to_program',
      'pending',
    ]);

    // The same membership read again after the program raises a thread.
    const returned = { ...base, assessmentStatus: 'returned' as const };
    expect(statusOf(returned)).toBe('returned_to_program');
    expect(statusOf({ ...returned, hasClarificationThread: true })).toBe(
      'clarification_requested',
    );
  });

  it('produces every round-2 status: pending_tpb_review (FR-14), pending_ppu (P2-3916) and unresolved (P2-3917)', () => {
    const produced = new Set(STATUS_RULES.map((rule) => rule.status));
    expect(produced.has('pending_tpb_review')).toBe(true);
    expect(produced.has('pending_ppu')).toBe(true);
    expect(produced.has('unresolved')).toBe(true);
    expect([...QA_STATUSES]).toEqual([
      'pending',
      'assessed',
      'returned_to_program',
      'clarification_requested',
      'pending_tpb_review',
      'pending_ppu',
      'unresolved',
      'quality_assessed',
      'auto_validated',
      'removed',
      'removed_not_submitted',
      'not_finished',
    ]);
  });

  it('labels every status as the requirement words them', () => {
    expect(QA_STATUS_LABELS).toEqual({
      pending: 'Pending',
      assessed: 'Assessed',
      returned_to_program: 'Returned to program',
      clarification_requested: 'Clarification requested',
      pending_tpb_review: 'Pending for TPB review',
      pending_ppu: 'Pending PPU',
      unresolved: 'Unresolved',
      quality_assessed: 'Quality Assessed',
      auto_validated: 'Auto-validated',
      removed: 'Removed',
      removed_not_submitted: 'Removed from QA process (Not submitted)',
      not_finished: 'Not finished in round 1',
    });
  });
});

// @akili-spec changes/round-one-shared-assessment (FR-2, FR-9, design 7.6): the two new rules and their order.
describe('status after a round-1 sign-off and for a result not finished (design 7.6)', () => {
  const open = { ...base, assessmentStatus: 'pending' as const };

  it.each<[string, Partial<StatusInputs>, QaStatus]>([
    [
      'a sign-off on a pending assessment reads Assessed (FR-2)',
      { signedOff: true },
      'assessed',
    ],
    [
      'a sign-off reads Assessed whether or not step 2 started',
      { signedOff: true, programsStepStarted: true },
      'assessed',
    ],
    [
      'a pending assessment with no sign-off is Pending',
      { signedOff: false },
      'pending',
    ],
    [
      'unfinished with an open assessment reads not_finished (FR-9)',
      { roundOneUnfinished: true },
      'not_finished',
    ],
    [
      'unfinished with no assessment row reads not_finished',
      { roundOneUnfinished: true, assessmentStatus: null },
      'not_finished',
    ],
    [
      'a signed-off but not finished row reads not_finished: the rule comes first',
      { roundOneUnfinished: true, signedOff: true },
      'not_finished',
    ],
    [
      'the SP view leaves both out: a not-finished row reads Pending',
      { roundOneUnfinished: undefined, signedOff: undefined },
      'pending',
    ],
  ])('%s', (_name, change, expected) => {
    expect(statusOf({ ...open, ...change })).toBe(expected);
  });

  it('a result that is not unfinished-flagged reads as before (round_one_unfinished_at NULL)', () => {
    expect(statusOf({ ...open, roundOneUnfinished: false })).toBe('pending');
  });

  it('an ended outcome never reads not_finished or the sign-off Assessed', () => {
    for (const [change, expected] of [
      [{ assessmentStatus: 'quality_assessed' as const }, 'quality_assessed'],
      [
        { assessmentStatus: 'returned' as const, programsStepStarted: true },
        'returned_to_program',
      ],
      [{ assessmentStatus: 'escalated' as const }, 'pending_tpb_review'],
    ] as const) {
      expect(
        statusOf({
          ...base,
          ...change,
          roundOneUnfinished: true,
          signedOff: true,
        }),
      ).toBe(expected);
    }
    // A membership that ended (after the round-2 carry) matches neither rule: they name a membership with no end.
    // The worklist does not list it (`endedListed`), so it never reaches the generic Pending row either.
    expect(
      statusOf({
        ...open,
        endReason: 'not_finished',
        roundOneUnfinished: true,
        signedOff: true,
      }),
    ).not.toMatch(/^(not_finished|assessed)$/);
  });

  it('the program (SP) list of statuses is every status but not_finished', () => {
    expect(SP_QA_STATUSES).toEqual(
      QA_STATUSES.filter((status) => status !== 'not_finished'),
    );
    expect(SP_QA_STATUSES).not.toContain('not_finished');
    expect(SP_QA_STATUSES).toHaveLength(QA_STATUSES.length - 1);
  });

  it('pins the rule order: not_finished, then the sign-off assessed, then pending', () => {
    const index = (
      predicate: (rule: (typeof STATUS_RULES)[number]) => boolean,
    ) => STATUS_RULES.findIndex(predicate);
    const notFinished = index((r) => r.status === 'not_finished');
    const signoff = index(
      (r) => r.status === 'assessed' && r.signedOff === true,
    );
    const pending = index(
      (r) =>
        r.status === 'pending' &&
        r.membershipStatus?.[0] === 'pending' &&
        r.currentStep === undefined,
    );
    expect(notFinished).toBeGreaterThan(-1);
    expect(signoff).toBe(notFinished + 1);
    expect(pending).toBe(signoff + 1);
  });
});

// LRL-R-6: the stored Reporting state of a returned, not-resubmitted membership.
describe('status with a Reporting state (LRL-R-6, round-2-live-result-list)', () => {
  const returned = {
    ...base,
    endReason: 'returned' as const,
    assessmentStatus: 'returned' as const,
  };

  it.each<[string, Partial<StatusInputs>, QaStatus]>([
    ['state removed', { reportingState: 'removed' }, 'removed'],
    [
      'state not_submitted',
      { reportingState: 'not_submitted' },
      'removed_not_submitted',
    ],
    [
      'state removed beats a clarification thread',
      { reportingState: 'removed', hasClarificationThread: true },
      'removed',
    ],
    [
      'state not_submitted beats a clarification thread',
      { reportingState: 'not_submitted', hasClarificationThread: true },
      'removed_not_submitted',
    ],
    [
      'state removed, returned membership with no assessment row',
      { reportingState: 'removed', assessmentStatus: null },
      'removed',
    ],
    ['state NULL, no thread', { reportingState: null }, 'returned_to_program'],
    [
      'state NULL, thread',
      { reportingState: null, hasClarificationThread: true },
      'clarification_requested',
    ],
    ['state left out, no thread', {}, 'returned_to_program'],
  ])('%s', (_name, change, expected) => {
    expect(statusOf({ ...returned, ...change })).toBe(expected);
  });

  it('never reads removed on a membership that did not end returned', () => {
    expect(
      statusOf({ ...base, reportingState: 'removed', assessmentStatus: null }),
    ).toBe('pending');
  });
});

describe('status in step 4 (P2-3916 FR-9, DD-T3)', () => {
  const round2 = {
    membershipStatus: 'pending' as const,
    endReason: null,
    hasClarificationThread: false,
  };

  it.each<[string, Partial<StatusInputs>, QaStatus | null]>([
    [
      'the Lead ended escalated, no TPB row',
      { assessmentStatus: 'escalated', currentStep: 'lead_assessors' },
      'pending_tpb_review',
    ],
    [
      'the TPB row is open',
      { assessmentStatus: 'pending', currentStep: 'tpb' },
      'pending_tpb_review',
    ],
    [
      'the TPB ended escalated',
      { assessmentStatus: 'escalated', currentStep: 'tpb' },
      'pending_ppu',
    ],
    [
      'the TPB ended Quality Assessed',
      { assessmentStatus: 'quality_assessed', currentStep: 'tpb' },
      'quality_assessed',
    ],
    [
      'the Lead row is open',
      { assessmentStatus: 'pending', currentStep: 'lead_assessors' },
      'pending',
    ],
    [
      'a reader that does not pass the step (SP view) never reads Pending PPU',
      { assessmentStatus: 'escalated' },
      'pending_tpb_review',
    ],
  ])('%s', (_name, inputs, expected) => {
    expect(statusOf({ ...round2, assessmentStatus: null, ...inputs })).toBe(
      expected,
    );
  });
});

describe('status in step 5 (P2-3917 FR-8, DD-P5)', () => {
  const round2 = {
    membershipStatus: 'pending' as const,
    endReason: null,
    hasClarificationThread: false,
  };

  it.each<[string, Partial<StatusInputs>, QaStatus | null]>([
    [
      'TPB ended escalated, step 5 open',
      {
        assessmentStatus: 'escalated',
        currentStep: 'tpb',
        ppuStepClosed: false,
      },
      'pending_ppu',
    ],
    [
      'TPB ended escalated, step 5 closed',
      {
        assessmentStatus: 'escalated',
        currentStep: 'tpb',
        ppuStepClosed: true,
      },
      'unresolved',
    ],
    [
      'PPU row open, step 5 open',
      { assessmentStatus: 'pending', currentStep: 'ppu', ppuStepClosed: false },
      'pending_ppu',
    ],
    [
      'PPU row open, step 5 closed',
      { assessmentStatus: 'pending', currentStep: 'ppu', ppuStepClosed: true },
      'unresolved',
    ],
    [
      'PPU ended Quality Assessed, step 5 closed',
      {
        assessmentStatus: 'quality_assessed',
        currentStep: 'ppu',
        ppuStepClosed: true,
      },
      'quality_assessed',
    ],
    // @akili-spec changes/lead-not-implemented-highlight (LNI-R-3, LNI-R-7, P-6): no TPB row exists, the current step is the PPU row.
    [
      'straight route (no TPB row), step 5 open: Pending PPU, never Pending for TPB review',
      { assessmentStatus: 'pending', currentStep: 'ppu', ppuStepClosed: false },
      'pending_ppu',
    ],
    [
      'straight route (no TPB row), step 5 closed: Unresolved',
      { assessmentStatus: 'pending', currentStep: 'ppu', ppuStepClosed: true },
      'unresolved',
    ],
    [
      'a reader that leaves the closed step out never reads Unresolved',
      { assessmentStatus: 'escalated', currentStep: 'tpb' },
      'pending_ppu',
    ],
    [
      'the Lead escalated, step 5 closed: still Pending for TPB review',
      {
        assessmentStatus: 'escalated',
        currentStep: 'lead_assessors',
        ppuStepClosed: true,
      },
      'pending_tpb_review',
    ],
  ])('%s', (_name, inputs, expected) => {
    expect(statusOf({ ...round2, assessmentStatus: null, ...inputs })).toBe(
      expected,
    );
  });
});

describe('statusSqlCase (DD-4: one table, two readers)', () => {
  const dialect = new MySqlDialect();
  const text = dialect.sqlToQuery(
    statusSqlCase({
      membershipStatus: sql.raw('m_status'),
      endReason: sql.raw('m_end'),
      assessmentStatus: sql.raw('a_status'),
      hasClarificationThread: sql.raw('thread'),
      currentStep: sql.raw('a_step'),
      ppuStepClosed: sql.raw('p_closed'),
      reportingState: sql.raw('r_state'),
      programsStepStarted: sql.raw('p2_started'),
      roundOneUnfinished: sql.raw('unfin'),
      signedOff: sql.raw('signed'),
    }),
  );

  it('is the CASE the FR-5 table spells out, as text', () => {
    // Hand-written from the requirement's table, one WHEN per row, in order.
    expect(text.sql).toBe(
      "CASE WHEN m_status = 'auto_validated' THEN 'auto_validated' " +
        "WHEN a_status = 'pending' AND a_step = 'tpb' THEN 'pending_tpb_review' " +
        "WHEN a_status = 'escalated' AND p_closed = 1 AND a_step = 'tpb' THEN 'unresolved' " +
        "WHEN a_status = 'pending' AND p_closed = 1 AND a_step = 'ppu' THEN 'unresolved' " +
        "WHEN a_status = 'escalated' AND a_step = 'tpb' THEN 'pending_ppu' " +
        "WHEN a_status = 'pending' AND a_step = 'ppu' THEN 'pending_ppu' " +
        "WHEN m_end = 'returned' AND r_state = 'removed' THEN 'removed' " +
        "WHEN m_end = 'returned' AND r_state = 'not_submitted' THEN 'removed_not_submitted' " +
        "WHEN m_status = 'pending' AND m_end IS NULL AND (a_status IS NULL OR a_status = 'pending') AND unfin = 1 THEN 'not_finished' " +
        "WHEN m_status = 'pending' AND m_end IS NULL AND a_status = 'pending' AND signed = 1 THEN 'assessed' " +
        "WHEN m_status = 'pending' AND (a_status IS NULL OR a_status = 'pending') THEN 'pending' " +
        "WHEN m_status = 'pending' AND (m_end IS NULL OR m_end = 'returned') AND a_status = 'returned' AND thread = 1 THEN 'clarification_requested' " +
        "WHEN m_status = 'pending' AND m_end IS NULL AND a_status = 'returned' AND p2_started = 0 THEN 'assessed' " +
        "WHEN m_status = 'pending' AND (m_end IS NULL OR m_end = 'returned') AND a_status = 'returned' AND thread = 0 THEN 'returned_to_program' " +
        "WHEN a_status = 'escalated' THEN 'pending_tpb_review' " +
        "WHEN a_status = 'quality_assessed' THEN 'quality_assessed' ELSE NULL END",
    );
    expect(text.params).toEqual([]);
  });

  it('binds no request value: it takes only the columns it is given', () => {
    const bound = dialect.sqlToQuery(
      statusSqlCase({
        membershipStatus: sql`${sql.identifier('tr')}.${sql.identifier('status')}`,
        endReason: sql`${sql.identifier('tr')}.${sql.identifier('end_reason')}`,
        assessmentStatus: sql`${sql.identifier('ra')}.${sql.identifier('status')}`,
        hasClarificationThread: sql`EXISTS (SELECT 1)`,
      }),
    );
    expect(bound.sql).toContain("`tr`.`status` = 'auto_validated'");
    expect(bound.sql).toContain('EXISTS (SELECT 1) = 1');
    expect(bound.params).toEqual([]);
  });

  it('pins the two removed branches before clarification_requested, bound to reporting_state (LRL-R-6)', () => {
    const removed = text.sql.indexOf("THEN 'removed' ");
    const notSubmitted = text.sql.indexOf("THEN 'removed_not_submitted' ");
    const clarification = text.sql.indexOf("THEN 'clarification_requested' ");
    const returnedToProgram = text.sql.indexOf("THEN 'returned_to_program' ");
    expect(removed).toBeGreaterThan(-1);
    expect(notSubmitted).toBeGreaterThan(removed);
    expect(clarification).toBeGreaterThan(notSubmitted);
    expect(returnedToProgram).toBeGreaterThan(notSubmitted);
    expect(text.sql).toContain(
      "WHEN m_end = 'returned' AND r_state = 'removed' THEN 'removed'",
    );
    expect(text.sql).toContain(
      "WHEN m_end = 'returned' AND r_state = 'not_submitted' THEN 'removed_not_submitted'",
    );
  });

  it('renders the real column of the table when the store binds it', () => {
    const real = dialect.sqlToQuery(
      statusSqlCase({
        membershipStatus: sql.raw('m_status'),
        endReason: sql.raw('m_end'),
        assessmentStatus: sql.raw('a_status'),
        hasClarificationThread: sql.raw('thread'),
        reportingState: timelineResults.reportingState,
      }),
    );
    expect(real.sql).toContain(
      "`timeline_results`.`reporting_state` = 'removed'",
    );
    expect(real.params).toEqual([]);
  });

  it('never matches a removed row when the state column is left out', () => {
    const without = dialect.sqlToQuery(
      statusSqlCase({
        membershipStatus: sql.raw('m_status'),
        endReason: sql.raw('m_end'),
        assessmentStatus: sql.raw('a_status'),
        hasClarificationThread: sql.raw('thread'),
      }),
    );
    expect(without.sql).toContain(
      "WHEN m_end = 'returned' AND 1 = 0 THEN 'removed'",
    );
  });

  it('never matches the Assessed row when the step-2 column is left out (F-034)', () => {
    const without = dialect.sqlToQuery(
      statusSqlCase({
        membershipStatus: sql.raw('m_status'),
        endReason: sql.raw('m_end'),
        assessmentStatus: sql.raw('a_status'),
        hasClarificationThread: sql.raw('thread'),
      }),
    );
    expect(without.sql).toContain(
      "WHEN m_status = 'pending' AND m_end IS NULL AND a_status = 'returned' AND 1 = 0 THEN 'assessed'",
    );
  });

  it('never matches the not_finished or the sign-off Assessed row when their columns are left out (the SP reader)', () => {
    const without = dialect.sqlToQuery(
      statusSqlCase({
        membershipStatus: sql.raw('m_status'),
        endReason: sql.raw('m_end'),
        assessmentStatus: sql.raw('a_status'),
        hasClarificationThread: sql.raw('thread'),
      }),
    );
    expect(without.sql).toContain("AND 1 = 0 THEN 'not_finished'");
    expect(without.sql).toContain("AND 1 = 0 THEN 'assessed'");
  });

  it('never matches a step row when the step column is left out', () => {
    const without = dialect.sqlToQuery(
      statusSqlCase({
        membershipStatus: sql.raw('m_status'),
        endReason: sql.raw('m_end'),
        assessmentStatus: sql.raw('a_status'),
        hasClarificationThread: sql.raw('thread'),
      }),
    );
    expect(without.sql).toContain(
      "WHEN a_status = 'escalated' AND 1 = 0 THEN 'pending_ppu'",
    );
  });

  // The same text read as a program: every combination of the four inputs
  // must give what `statusOf` gives (the TS reader of the one table).
  type Env = Record<string, string | number | null>;
  const atomHolds = (atom: string, env: Env): boolean => {
    let match = /^(\w+) IS NULL$/.exec(atom);
    if (match) return env[match[1]] === null;
    match = /^(\w+) = '([a-z_]+)'$/.exec(atom);
    if (match) return env[match[1]] === match[2];
    match = /^(\w+) = (\d)$/.exec(atom);
    if (match) return env[match[1]] === Number(match[2]);
    match = /^(\w+) IN \((.+)\)$/.exec(atom);
    if (match) {
      const values = match[2].split(', ').map((v) => v.replaceAll("'", ''));
      return values.includes(String(env[match[1]]));
    }
    throw new Error(`unreadable SQL atom: ${atom}`);
  };
  // Each AND part is an atom or a parenthesised OR of atoms.
  const conditionHolds = (condition: string, env: Env): boolean =>
    condition.split(' AND ').every((part) =>
      part
        .replace(/^\((.*)\)$/, '$1')
        .split(' OR ')
        .some((atom) => atomHolds(atom, env)),
    );
  const rows = [...text.sql.matchAll(/WHEN (.+?) THEN '([a-z_]+)'/g)].map(
    (match) => ({ condition: match[1], status: match[2] }),
  );
  const evaluate = (inputs: StatusInputs): string | null => {
    const env: Env = {
      m_status: inputs.membershipStatus,
      m_end: inputs.endReason,
      a_status: inputs.assessmentStatus,
      thread: inputs.hasClarificationThread ? 1 : 0,
      a_step: inputs.currentStep ?? null,
      p_closed: inputs.ppuStepClosed ? 1 : 0,
      r_state: inputs.reportingState ?? null,
      p2_started: inputs.programsStepStarted ? 1 : 0,
      unfin: inputs.roundOneUnfinished ? 1 : 0,
      signed: inputs.signedOff ? 1 : 0,
    };
    return (
      rows.find((row) => conditionHolds(row.condition, env))?.status ?? null
    );
  };

  it('gives, for every combination of inputs, the status statusOf gives', () => {
    const memberships = ['pending', 'auto_validated', 'not_in_qa'] as const;
    const ends = [
      null,
      'timeline_closed',
      'released_qaed',
      'released_not_qaed',
      'returned',
    ] as const;
    const assessments = [
      null,
      'pending',
      'quality_assessed',
      'returned',
      'escalated',
    ] as const;
    const steps = [null, 'assessors', 'lead_assessors', 'tpb', 'ppu'] as const;
    const states = [null, 'removed', 'not_submitted'] as const;
    let compared = 0;
    for (const membershipStatus of memberships) {
      for (const endReason of ends) {
        for (const assessmentStatus of assessments) {
          for (const hasClarificationThread of [false, true]) {
            for (const currentStep of steps) {
              for (const ppuStepClosed of [false, true]) {
                for (const reportingState of states) {
                  for (const programsStepStarted of [false, true]) {
                    for (const roundOneUnfinished of [false, true]) {
                      for (const signedOff of [false, true]) {
                        const inputs = {
                          membershipStatus,
                          endReason,
                          assessmentStatus,
                          hasClarificationThread,
                          currentStep,
                          ppuStepClosed,
                          reportingState,
                          programsStepStarted,
                          roundOneUnfinished,
                          signedOff,
                        };
                        expect(evaluate(inputs), JSON.stringify(inputs)).toBe(
                          statusOf(inputs),
                        );
                        compared += 1;
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
    expect(compared).toBe(36000);
    expect(rows).toHaveLength(16);
  });
});
