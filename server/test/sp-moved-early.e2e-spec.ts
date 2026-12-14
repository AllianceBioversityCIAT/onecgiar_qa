// @akili-spec changes/move-ahead-early (MAE-R-5, P-11)
// The program side of an early move: once a membership of round 2 exists for a
// result (a result moved ahead early carries one, stamped `moved_early_at`), its
// program may no longer answer the round-1 comments (SP_STEP_CLOSED), while the
// program's other results, not moved, are answered as before. The programs step
// is IN PROGRESS (IN_STEP_2): a refusal must come from the round-2 membership,
// never from the step window. No new code is needed (LRL-R-3); this pins it.
import {
  buildAssessmentApp,
  type AssessmentApp,
} from './support/assessment-app.js';
import {
  FIELD_A,
  IN_STEP_2,
  seedSpWorld,
  type SpWorld,
} from './support/sp-seed.js';

describe('Same program, partly moved (e2e)', () => {
  let a: AssessmentApp;
  let w: SpWorld;
  let token: string;

  const respond = (id: number) =>
    a.spSend('put', `/sp/comments/${id}/response`, token, { kind: 'accept' });
  const commentState = (id: number) =>
    a.world.comments.find((c) => c.id === id)!.state;

  beforeEach(async () => {
    a = await buildAssessmentApp(IN_STEP_2);
    w = await seedSpWorld(a);
    token = await a.spLogin({ programCode: 'SP01', email: 'sp01@example.org' });
    // The seed's own round-2 row of result A (if any) is replaced by the moved one.
    a.world.memberships = a.world.memberships.filter(
      (m) => !(m.resultCode === w.codeA && (m.round ?? 1) === 2),
    );
    // SP01's result A was moved early: its round-2 membership carries the stamp.
    a.world.memberships.push({
      id: 20,
      timelineId: 1,
      resultCode: w.codeA,
      title: 'Result A',
      programId: 1,
      resultTypeKey: 'policy_change',
      round: 2,
      previousMembershipId: 1,
      changedFields: [FIELD_A],
      movedEarlyAt: new Date('2026-11-15T08:00:00Z'),
    });
    // SP01's other result B (a Policy change cell not moved): round 1 only, returned with a visible comment.
    a.world.memberships.push({
      id: 21,
      timelineId: 1,
      resultCode: 7010,
      title: 'Result B',
      programId: 1,
      resultTypeKey: 'policy_change',
    });
    a.world.assessments.push({
      id: 101,
      membershipId: 21,
      stepPosition: 1,
      status: 'returned',
      finishedBy: a.users.policy.id,
      finishedAt: new Date('2026-11-09T10:00:00Z'),
    });
    a.world.comments.push({
      id: 31,
      assessmentId: 101,
      authorId: a.users.policy.id,
      state: 'open',
      fieldKey: FIELD_A,
      body: 'Please add the evidence link to B',
      createdAt: new Date('2026-11-05T09:00:00Z'),
      valueCopy: { value: 'Value B' },
      visibleToProgramAt: new Date('2026-11-09T10:00:00Z'),
    });
  });

  afterEach(async () => {
    await a.app.close();
  });

  it('SP01 responds to a comment on its result that was not moved: accepted', async () => {
    const res = await respond(31);
    expect(res.status).toBe(200);
    expect(commentState(31)).toBe('accepted');
  });

  it('SP01 responds to a comment on its moved result: refused SP_STEP_CLOSED and nothing is written', async () => {
    const before = a.world.spResponses.length;
    const res = await respond(w.open);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('SP_STEP_CLOSED');
    expect(commentState(w.open)).toBe('open');
    expect(a.world.spResponses).toHaveLength(before);
  });
});
