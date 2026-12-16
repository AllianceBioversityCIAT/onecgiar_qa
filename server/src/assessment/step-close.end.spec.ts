// @akili-spec changes/move-ahead-early-step-two
import { describe, expect, it } from 'vitest';
import {
  InMemoryAssessmentWorld,
  type FakeAssessment,
  type FakeMembership,
} from '../../test/support/in-memory-assessment.js';
import { InMemoryStepCloseUnitOfWork } from '../../test/support/in-memory-step-close.js';
import {
  endMembershipByOutcome,
  type MembershipEndInput,
} from './step-close.service.js';

// The extracted per-membership end of the step-1 close (design 7.2, DD-2,
// DD-7; MAS-R-8 close part). Expected values come from the FR-6 table: a live
// comment returns, no comment and nothing unreviewed is quality assessed,
// anything else is not finished and writes nothing. The end is always the
// SYSTEM's: `close_*` audit, NULL actor, `ended_by_system`, whoever called.

const ASSESSED = ['f.a', 'f.b', 'f.c'];
const AT = new Date('2026-12-14T10:00:07.700Z');
const AT_WHOLE = new Date('2026-12-14T10:00:07.000Z');
const REQUEST_ID = 'step-two-move-test';

function setup() {
  const world = new InMemoryAssessmentWorld();
  const membership: FakeMembership = {
    id: 1,
    timelineId: 1,
    resultCode: 5001,
    title: null,
    programId: 1,
    resultTypeKey: 'policy_change',
    resultId: 9001,
    phaseYear: 2026,
  };
  const assessment: FakeAssessment = {
    id: 101,
    membershipId: 1,
    stepPosition: 1,
    status: 'pending',
    fieldConfigVersion: 1,
  };
  world.memberships.push(membership);
  world.assessments.push(assessment);
  const input = (
    over: Partial<MembershipEndInput> = {},
  ): MembershipEndInput => ({
    assessmentId: 101,
    membership: { membershipId: 1, resultId: 9001, phaseYear: 2026 },
    validations: new Map(),
    liveCommentedKeys: [],
    assessedKeys: ASSESSED,
    at: AT,
    requestId: REQUEST_ID,
    ...over,
  });
  const end = (over: Partial<MembershipEndInput> = {}) =>
    new InMemoryStepCloseUnitOfWork(world).run((repositories) =>
      endMembershipByOutcome(repositories, input(over)),
    );
  return { world, end };
}

describe('endMembershipByOutcome', () => {
  it('returns the result on a live comment, with the system as the actor', async () => {
    const { world, end } = setup();
    const result = await end({
      validations: new Map([['f.a', true]]),
      liveCommentedKeys: ['f.b'],
    });
    expect(result).toEqual({ outcome: 'returned', unreviewed: ['f.c'] });
    const ended = world.assessments[0]!;
    expect(ended.status).toBe('returned');
    expect(ended.finishedBy).toBeNull();
    expect(ended.endedBySystem).toBe(true);
    expect(ended.finishedAt).toEqual(AT_WHOLE);
    expect(world.releases.map((r) => r.outcome)).toEqual(['not_qaed']);
    expect(world.audits).toHaveLength(1);
    expect(world.audits[0]).toMatchObject({
      assessmentId: 101,
      actorId: null,
      action: 'close_returned',
      requestId: REQUEST_ID,
    });
    // FR-12: the gaps are kept with the end.
    expect(world.memberships[0]!.roundOneUnreviewedKeys).toEqual(['f.c']);
  });

  it('quality assesses a result with no comment and nothing unreviewed', async () => {
    const { world, end } = setup();
    const result = await end({
      validations: new Map(ASSESSED.map((key) => [key, true])),
    });
    expect(result).toEqual({ outcome: 'quality_assessed', unreviewed: [] });
    const ended = world.assessments[0]!;
    expect(ended.status).toBe('quality_assessed');
    expect(ended.endedBySystem).toBe(true);
    expect(world.releases.map((r) => r.outcome)).toEqual(['qaed']);
    expect(world.audits[0]).toMatchObject({
      actorId: null,
      action: 'close_quality_assessed',
    });
    expect(world.memberships[0]!.roundOneUnreviewedKeys).toEqual([]);
  });

  it('does not end a result with unreviewed fields and no comment, and writes nothing', async () => {
    const { world, end } = setup();
    const result = await end({ validations: new Map([['f.a', true]]) });
    expect(result).toEqual({
      outcome: 'not_finished',
      unreviewed: ['f.b', 'f.c'],
    });
    expect(world.assessments[0]!.status).toBe('pending');
    expect(world.assessments[0]!.endedBySystem).toBeUndefined();
    expect(world.releases).toEqual([]);
    expect(world.audits).toEqual([]);
    expect(world.writeLog).not.toContain('keepUnreviewedKeys');
  });

  it('does not end a result nobody opened: not finished, every Assessed field unreviewed', async () => {
    const { world, end } = setup();
    const result = await end({ assessmentId: undefined });
    expect(result).toEqual({ outcome: 'not_finished', unreviewed: ASSESSED });
    expect(world.assessments[0]!.status).toBe('pending');
    expect(world.releases).toEqual([]);
    expect(world.audits).toEqual([]);
  });

  it('a result with no Assessed field and no comment is quality assessed', async () => {
    const { world, end } = setup();
    const result = await end({ assessedKeys: [] });
    expect(result.outcome).toBe('quality_assessed');
    expect(world.audits[0]).toMatchObject({ action: 'close_quality_assessed' });
  });

  it('throws when the assessment is no longer pending and leaves no write behind', async () => {
    const { world, end } = setup();
    world.assessments[0]!.status = 'returned';
    await expect(end({ liveCommentedKeys: ['f.a'] })).rejects.toThrow();
    expect(world.releases).toEqual([]);
    expect(world.audits).toEqual([]);
  });
});
