// @akili-spec assessment/step-1-assessment
import {
  bearer,
  buildAssessmentApp,
  type AssessmentApp,
} from './support/assessment-app.js';
import {
  addMembership,
  ASSESSED,
  IN_STEP_1,
  resultPath,
  seedTimeline,
} from './support/assessment-seed.js';

// FR-17 over real HTTP (T-14), as changed by spec changes/round-one-shared-assessment:
// in round 1 a reviewer's Finish is a sign-off, so parallel finishes by several
// reviewers all succeed and none reaches the conditional end UPDATE (FR-2). The
// only round-1 end left for a reviewer-side request is the Admin finish after the
// step-1 close, where of several parallel ends exactly one wins and the database
// decides. The fake has no row lock, so `holdLockUntil` parks every request at the
// lock until all of them arrived: each then reads the row as `pending` and they
// reach the conditional end UPDATE together. That test asserts that the UPDATE
// really was attempted by every request (`writeLog`), so a green run cannot mean
// the requests never raced.

const CORE = ASSESSED[0]!;
/** After step 1 closed (2026-11-20T17:30). */
const STEP_1_CLOSED = new Date('2026-11-21T10:00:00Z');
const policy = () => bearer('sub-policy');
const policy2 = () => bearer('sub-policy2');

const byNumber = (x: number, y: number) => x - y;

describe('FR-17: concurrent ends over HTTP (e2e)', () => {
  let a: AssessmentApp;

  afterEach(async () => {
    await a.app.close();
  });

  const pendingRow = () =>
    a.world.assessments.push({
      id: 1,
      membershipId: 1,
      stepPosition: 1,
      status: 'pending',
      fieldConfigVersion: 1,
    });
  /** The round-1 sign-off asks for every Assessed field the page draws (changes/round-one-finish-all-fields): all but `except` are approved. */
  const approve = (...except: string[]) => {
    for (const fieldKey of ASSESSED.filter((key) => !except.includes(key))) {
      a.world.validations.push({ assessmentId: 1, fieldKey, validated: true });
    }
  };
  const endAttempts = () =>
    a.world.writeLog.filter((entry) => entry === 'endAssessment').length;

  it('five parallel finishes by two reviewers: five 200s, five sign-offs, nobody ends it, no release row', async () => {
    a = await buildAssessmentApp(IN_STEP_1);
    seedTimeline(a, []);
    addMembership(a);
    pendingRow();
    approve();
    a.world.holdLockUntil = 5;

    const responses = await Promise.all(
      [policy(), policy2(), policy(), policy2(), policy()].map((token) =>
        a.send('post', resultPath('/finish'), { token }),
      ),
    );

    // Every request took the lock, and the database was never asked to end it.
    expect(
      a.world.writeLog.filter((entry) => entry === 'lockAssessment'),
    ).toHaveLength(5);
    expect(endAttempts()).toBe(0);
    expect(a.world.endUpdatesMatched).toBe(0);
    expect(responses.map((r) => r.status)).toEqual(Array(5).fill(200));
    for (const res of responses) expect(res.body.data.status).toBe('pending');
    expect(a.world.releases).toEqual([]);
    expect(a.world.assessments[0]!.status).toBe('pending');
    expect(a.world.audits.filter((x) => x.action === 'signoff')).toHaveLength(
      5,
    );
    expect(a.world.reviewers.map((r) => r.userId).sort(byNumber)).toEqual(
      [a.users.policy.id, a.users.policy2.id].sort(byNumber),
    );
  });

  it('five parallel Admin finishes after the step-1 close: one 200, four 409 ASSESSMENT_FINISHED, one release row, one end audit row', async () => {
    a = await buildAssessmentApp(STEP_1_CLOSED);
    seedTimeline(a, []);
    a.world.users.push({ id: a.users.admin.id, nickname: 'Ada' });
    addMembership(a);
    pendingRow();
    // Every Assessed field validated: the Admin's Finish after the close ends it quality_assessed (T-7, FR-6 table).
    for (const fieldKey of ASSESSED) {
      a.world.validations.push({ assessmentId: 1, fieldKey, validated: true });
    }
    a.world.holdLockUntil = 5;

    const responses = await Promise.all(
      Array.from({ length: 5 }, () =>
        a.send('post', resultPath('/finish'), {
          token: bearer('sub-admin'),
          headers: { 'X-Acting-Role': 'ASSESSOR' },
        }),
      ),
    );

    // Every request reached the conditional UPDATE and the database let one through.
    expect(endAttempts()).toBe(5);
    expect(a.world.endUpdatesMatched).toBe(1);
    expect(responses.filter((r) => r.status === 200)).toHaveLength(1);
    const refused = responses.filter((r) => r.status === 409);
    expect(refused).toHaveLength(4);
    for (const res of refused) {
      expect(res.body.error.code).toBe('ASSESSMENT_FINISHED');
    }
    expect(a.world.releases).toHaveLength(1);
    expect(
      a.world.audits.filter((x) => x.action.startsWith('end_')),
    ).toHaveLength(1);
    // The assessment ended once, by the Admin whose request got the 200.
    const winner = responses.find((r) => r.status === 200)!;
    expect(a.world.assessments[0]!.status).toBe('quality_assessed');
    expect(winner.body.data.assessedBy[0].id).toBe(
      a.world.assessments[0]!.finishedBy,
    );
  });

  it('a sign-off racing the validation that turns the last commented core field green: both answer 200, round 1 ends nothing', async () => {
    a = await buildAssessmentApp(IN_STEP_1);
    seedTimeline(a, [CORE]);
    addMembership(a);
    pendingRow();
    approve(CORE);
    // The core field is grey and commented (every other Assessed field is approved): the
    // sign-off is allowed, and neither request ends the result (FR-2, FR-3).
    a.world.comments.push({
      id: 4001,
      assessmentId: 1,
      authorId: a.users.policy.id,
      state: 'open',
      fieldKey: CORE,
      body: 'Vague',
    });
    a.world.holdLockUntil = 2;

    const [validated, finished] = await Promise.all([
      a.send('put', resultPath('/validations'), {
        token: policy(),
        body: { validated: true, fieldKeys: [CORE] },
      }),
      a.send('post', resultPath('/finish'), { token: policy2() }),
    ]);

    expect(validated.status).toBe(200);
    expect(finished.status).toBe(200);
    expect(finished.body.data.status).toBe('pending');
    expect(a.world.endUpdatesMatched).toBe(0);
    expect(a.world.assessments[0]!.status).toBe('pending');
    expect(a.world.releases).toEqual([]);
    expect(a.world.audits.filter((x) => x.action.startsWith('end_'))).toEqual(
      [],
    );
  });
});
