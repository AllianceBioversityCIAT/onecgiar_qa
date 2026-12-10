// @akili-spec changes/round-one-shared-assessment
import { describe, expect, it } from 'vitest';
import {
  InMemoryAssessmentUnitOfWork,
  InMemoryAssessmentWorld,
  InMemoryReleaseStore,
  type FakeMembership,
} from '../../test/support/in-memory-assessment.js';
import { FakeResultsFeed } from '../../test/support/fake-results-feed.js';
import type {
  FeedRelease,
  FeedReleaseQuery,
} from '../ingestion/results-feed.port.js';
import { AssessmentFinishedError } from './assessment.errors.js';
import { applyEndCore, type EndCoreInput } from './assessment.service.js';
import { ReleaseService } from './release.service.js';

// The end core (T-2; design 7.3 "End core", DD-2, DD-5; FR-6, NFR-2) over the
// shared in-memory write store, whose `endAssessment` is the conditional
// `status = 'pending'` UPDATE and whose `insertRelease` enforces the UNIQUE per
// assessment: no store method is stubbed with a canned value. Expected values
// come from the FR-6 scenarios and are written out.

const AT = new Date('2026-11-13T23:59:00.700Z');
const AT_WHOLE_SECOND = new Date('2026-11-13T23:59:00.000Z');

function setup() {
  const world = new InMemoryAssessmentWorld();
  world.timelines.push({
    id: 1,
    name: 'Official',
    kind: 'official',
    steps: [],
  });
  const membership: FakeMembership = {
    id: 7,
    timelineId: 1,
    resultCode: 5007,
    title: null,
    programId: 1,
    resultTypeKey: 'policy_change',
    resultId: 9007,
    phaseYear: 2026,
  };
  world.memberships.push(membership);
  world.assessments.push({
    id: 107,
    membershipId: 7,
    stepPosition: 1,
    status: 'pending',
  });
  world.comments.push(
    {
      assessmentId: 107,
      authorId: 10,
      state: 'open',
      fieldKey: 'general.title',
    },
    {
      assessmentId: 107,
      authorId: 11,
      state: 'open',
      fieldKey: 'general.description',
    },
    // Not live: a withdrawn comment never becomes visible.
    {
      assessmentId: 107,
      authorId: 10,
      state: 'withdrawn',
      fieldKey: 'geo.scope',
    },
  );
  const unitOfWork = new InMemoryAssessmentUnitOfWork(world);
  const input = (
    over: Partial<EndCoreInput> & Pick<EndCoreInput, 'actor' | 'status'>,
  ): EndCoreInput =>
    ({
      assessmentId: 107,
      timelineResultId: 7,
      resultId: 9007,
      phaseYear: 2026,
      round: 1,
      at: AT,
      requestId: 'step-close-1-1',
      ...over,
    }) as EndCoreInput;
  const end = (over: Parameters<typeof input>[0]) =>
    unitOfWork.run(({ assessments }) => applyEndCore(assessments, input(over)));
  return { world, unitOfWork, end, assessment: world.assessments[0]! };
}

describe('the end core with the system actor (FR-6: recorded as done by the system)', () => {
  it('quality assessed: ends the row with no person, queues ONE qaed release, makes the comments visible, and audits close_quality_assessed with a NULL actor', async () => {
    const { world, end, assessment } = setup();

    const done = await end({
      actor: { kind: 'system' },
      status: 'quality_assessed',
    });

    expect(done.finishedAt).toEqual(AT_WHOLE_SECOND);
    expect(assessment.status).toBe('quality_assessed');
    expect(assessment.finishedBy).toBeNull();
    expect(assessment.endedBySystem).toBe(true);
    expect(assessment.finishedAt).toEqual(AT_WHOLE_SECOND);
    expect(assessment.finishedAsAdmin).toBeUndefined();
    expect(world.releases).toEqual([
      {
        assessmentId: 107,
        timelineResultId: 7,
        resultId: 9007,
        phaseYear: 2026,
        outcome: 'qaed',
        at: AT_WHOLE_SECOND,
        status: 'pending',
      },
    ]);
    expect(world.comments.map((c) => c.visibleToProgramAt ?? null)).toEqual([
      AT_WHOLE_SECOND,
      AT_WHOLE_SECOND,
      null,
    ]);
    expect(world.audits).toEqual([
      {
        assessmentId: 107,
        actorId: null,
        action: 'close_quality_assessed',
        fieldKeys: null,
        commentId: null,
        requestId: 'step-close-1-1',
        at: AT,
      },
    ]);
  });

  it('returned: queues ONE not_qaed release and audits close_returned with a NULL actor', async () => {
    const { world, end, assessment } = setup();

    await end({ actor: { kind: 'system' }, status: 'returned' });

    expect(assessment.status).toBe('returned');
    expect(assessment.endedBySystem).toBe(true);
    expect(world.releases.map((r) => r.outcome)).toEqual(['not_qaed']);
    expect(world.audits.map((a) => [a.action, a.actorId])).toEqual([
      ['close_returned', null],
    ]);
  });

  it('a second end of the same assessment matches nothing: 409 finished, and no second release or audit row (NFR-2)', async () => {
    const { world, end } = setup();
    await end({ actor: { kind: 'system' }, status: 'returned' });

    await expect(
      end({ actor: { kind: 'system' }, status: 'quality_assessed' }),
    ).rejects.toBeInstanceOf(AssessmentFinishedError);

    expect(world.releases).toHaveLength(1);
    expect(world.releases[0]!.outcome).toBe('not_qaed');
    expect(world.audits).toHaveLength(1);
  });

  it('does not end a row a person already ended (the conditional UPDATE decides)', async () => {
    const { world, end, assessment } = setup();
    assessment.status = 'returned';
    assessment.finishedBy = 10;
    assessment.finishedAt = AT_WHOLE_SECOND;

    await expect(
      end({ actor: { kind: 'system' }, status: 'quality_assessed' }),
    ).rejects.toBeInstanceOf(AssessmentFinishedError);

    expect(assessment.finishedBy).toBe(10);
    expect(assessment.endedBySystem).toBeUndefined();
    expect(world.releases).toEqual([]);
    expect(world.audits).toEqual([]);
  });
});

describe('the end core with a person (what applyEnd keeps doing for Finish)', () => {
  it('records the person, the admin flag and an end_* audit row with the actor', async () => {
    const { world, end, assessment } = setup();

    await end({
      actor: { kind: 'user', id: 10, asAdmin: true },
      status: 'returned',
      requestId: 'req-1',
    });

    expect(assessment.finishedBy).toBe(10);
    expect(assessment.finishedAsAdmin).toBe(true);
    expect(assessment.endedBySystem).toBeUndefined();
    expect(world.releases.map((r) => r.outcome)).toEqual(['not_qaed']);
    expect(world.audits.map((a) => [a.action, a.actorId, a.requestId])).toEqual(
      [['end_returned', 10, 'req-1']],
    );
  });
});

describe('the release ack for a system end (design 7.3: release_sent / release_refused with a NULL actor)', () => {
  const releasedAll = (q: FeedReleaseQuery): FeedRelease => ({
    phaseYear: q.phaseYear,
    released: q.items.map((i) => ({
      resultId: i.resultId,
      resultCode: i.resultId + 1000,
      outcome: i.outcome,
    })),
    notReleased: [],
  });
  const refusedAll = (q: FeedReleaseQuery): FeedRelease => ({
    phaseYear: q.phaseYear,
    released: [],
    notReleased: q.items.map((i) => ({
      resultId: i.resultId,
      resultCode: i.resultId + 1000,
      reason: 'result_not_found',
    })),
  });

  async function dispatchAfterSystemEnd(
    answer: (q: FeedReleaseQuery) => FeedRelease,
  ) {
    const { world, unitOfWork, end } = setup();
    await end({ actor: { kind: 'system' }, status: 'returned' });
    const feed = new FakeResultsFeed();
    feed.script('release', answer);
    const service = new ReleaseService(
      new InMemoryReleaseStore(world),
      feed,
      unitOfWork,
      () => new Date('2026-11-14T00:05:00Z'),
      () => Promise.resolve(),
    );
    await service.dispatch();
    return world;
  }

  it('writes release_sent with actor_id NULL, after the close_returned row', async () => {
    const world = await dispatchAfterSystemEnd(releasedAll);

    expect(world.releases[0]!.status).toBe('sent');
    expect(world.audits.map((a) => [a.action, a.actorId])).toEqual([
      ['close_returned', null],
      ['release_sent', null],
    ]);
    expect(world.audits[1]!.requestId).toMatch(/^release-/);
  });

  it('writes release_refused with actor_id NULL when Reporting refuses', async () => {
    const world = await dispatchAfterSystemEnd(refusedAll);

    expect(world.releases[0]!.status).toBe('refused');
    expect(world.audits.map((a) => [a.action, a.actorId])).toEqual([
      ['close_returned', null],
      ['release_refused', null],
    ]);
  });
});
