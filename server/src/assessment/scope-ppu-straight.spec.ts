// @akili-spec changes/lead-not-implemented-highlight (LNI-R-3, DD-2, design 7.2)
import { MySqlDialect } from 'drizzle-orm/mysql-core';
import { describe, expect, it } from 'vitest';
import {
  InMemoryAssessmentWorld,
  type FakeAssessment,
  type FakeMembership,
  type FakeTimeline,
} from '../../test/support/in-memory-assessment.js';
import { RoleCode } from '../users/permissions.js';
import { membershipFacts } from './assessment.service.js';
import type { MembershipRecord } from './assessment.store.js';
import {
  rowCovers,
  type MembershipFacts,
  type ReviewerRow,
  type WorklistAccess,
} from './scope.js';
import { ppuStraightSql, scopeCondition } from './worklist.store.js';

// The three readers of "the result went straight from the Lead to the PPU"
// must agree: the TS fact (`membershipFacts`), the in-memory twin of the SQL
// (`world.ppuStraight`) and the SQL twin (`ppuStraightSql`, read through the
// MySQL dialect: no database answers here). Fixtures are written out from
// design 7.2: no step-4 row AND a step-5 row. A straight fixture is in every
// table, otherwise the agreement would be inert.

const timeline: FakeTimeline = {
  id: 1,
  name: 'Round two',
  kind: 'official',
  steps: [3, 4, 5].map((position, i) => ({
    position,
    name: `Step ${position}`,
    audience: (['lead_assessors', 'tpb', 'ppu'] as const)[i]!,
    opensAt: '2026-11-24T09:00' as never,
    closesAt: '2026-12-06T17:30' as never,
  })),
};
const membership: FakeMembership = {
  id: 10,
  timelineId: 1,
  resultCode: 5001,
  title: null,
  programId: 1,
  resultTypeKey: 'policy_change',
  round: 2,
};

type Fixture = [
  name: string,
  rows: Array<[position: number, status: FakeAssessment['status']]>,
  straight: boolean,
  tpbCovers: boolean,
  ppuCovers: boolean,
];
const FIXTURES: Fixture[] = [
  [
    'TPB route: the Lead escalated, the TPB row is open',
    [[3, 'escalated'], [4, 'pending']],
    false,
    true,
    false,
  ],
  [
    'straight route: the Lead escalated, only a PPU row',
    [[3, 'escalated'], [5, 'pending']],
    true,
    false,
    true,
  ],
  [
    'mixed after the TPB: Lead, TPB escalated and PPU rows',
    [[3, 'escalated'], [4, 'escalated'], [5, 'pending']],
    false,
    true,
    true,
  ],
  [
    'no Lead end: the Lead row is open',
    [[3, 'pending']],
    false,
    false,
    false,
  ],
];

function worldOf(rows: Fixture[1]): InMemoryAssessmentWorld {
  const world = new InMemoryAssessmentWorld();
  world.timelines.push(timeline);
  world.memberships.push(membership);
  rows.forEach(([stepPosition, status], i) =>
    world.assessments.push({
      id: 100 + i,
      membershipId: membership.id,
      stepPosition,
      status,
    }),
  );
  return world;
}

const recordOf = (world: InMemoryAssessmentWorld) => {
  const row = (a: FakeAssessment | undefined) =>
    a === undefined
      ? null
      : {
          id: a.id,
          status: a.status,
          stepPosition: a.stepPosition,
          fieldConfigVersion: 1,
        };
  return {
    resultTypeKey: membership.resultTypeKey,
    programId: membership.programId,
    round: 2,
    status: 'pending',
    ended: false,
    endReason: null,
    leadAssessment: row(world.leadAssessment(membership)),
    tpbAssessment: row(world.tpbAssessment(membership)),
    ppuAssessment: row(world.ppuAssessment(membership)),
  } as unknown as MembershipRecord;
};

const dialect = new MySqlDialect();
const rowOf = (role: RoleCode): ReviewerRow => ({
  role,
  round: 2,
  audience: role === RoleCode.TPB ? 'tpb' : 'ppu',
  resultTypes: 'all',
  programs: { mode: 'all', excluded: [] },
});
const scopeText = (role: RoleCode) =>
  dialect.sqlToQuery(
    scopeCondition({ admin: false, reviewerRows: [rowOf(role)] } as unknown as WorklistAccess),
  ).sql;
const straightText = () => dialect.sqlToQuery(ppuStraightSql()).sql;

describe('ppuStraight: the TS fact and the in-memory twin agree on the same fixtures', () => {
  it.each(FIXTURES)('%s', (_name, rows, straight, tpbCovers, ppuCovers) => {
    const world = worldOf(rows);
    const facts: MembershipFacts = membershipFacts(recordOf(world));

    expect(facts.ppuStraight).toBe(straight);
    expect(world.ppuStraight(membership)).toBe(straight);
    expect(rowCovers(rowOf(RoleCode.TPB), facts)).toBe(tpbCovers);
    expect(rowCovers(rowOf(RoleCode.PPU), facts)).toBe(ppuCovers);
  });

  it('a result with a straight route is in the fixtures (the agreement is not inert)', () => {
    expect(FIXTURES.some(([, , straight]) => straight)).toBe(true);
    expect(FIXTURES.some(([, , straight]) => !straight)).toBe(true);
  });
});

describe('ppuStraight: the SQL twin reads the same row-existence form', () => {
  it('is NOT EXISTS a tpb-step row AND EXISTS a ppu-step row, status ignored', () => {
    const text = straightText();
    expect(text).toMatch(
      /^\(NOT EXISTS \(SELECT 1 FROM `result_assessments` `str_tpb`.*`audience` = 'tpb'\) AND EXISTS \(SELECT 1 FROM `result_assessments` `str_ppu`.*`audience` = 'ppu'\)\)$/,
    );
    expect(text).not.toContain('`status`');
    expect(text).not.toContain('?');
  });

  it('a TPB row requires leadEscalated AND NOT ppuStraight', () => {
    const text = scopeText(RoleCode.TPB);
    expect(text).toContain("`audience` = 'lead_assessors'");
    expect(text).toContain(`NOT ${straightText()}`);
  });

  it('a PPU row requires tpbEscalated OR ppuStraight', () => {
    const text = scopeText(RoleCode.PPU);
    expect(text).toContain('`tpb_esc`');
    expect(text).toContain(` or ${straightText()}`);
    expect(text).not.toContain(`NOT ${straightText()}`);
  });
});
