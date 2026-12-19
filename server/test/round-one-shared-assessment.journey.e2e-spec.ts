// @akili-spec changes/round-one-shared-assessment
import type request from 'supertest';
import type { TimelineResult } from '../src/database/drizzle/schema/timeline-results.js';
import type {
  FeedRelease,
  FeedReleaseQuery,
} from '../src/ingestion/results-feed.port.js';
import {
  EmailClient,
  type EmailMessage,
} from '../src/notifications/email.client.js';
import {
  bearer,
  buildAssessmentApp,
  seedEmptySnapshots,
  type AssessmentApp,
} from './support/assessment-app.js';
import {
  addMembership,
  ASSESSED,
  resultPath,
  seedTimeline,
  VIEW_ONLY,
} from './support/assessment-seed.js';
import {
  bearer as ingestionBearer,
  buildIngestionApp,
  scriptFeed,
  type IngestionApp,
} from './support/ingestion-app.js';
import { runRealLoad } from './support/real-load-writer.js';
import { addTwoRounds } from './support/round-two-fixture.js';
import { FIELD_A, FIELD_B, PLANTED, spSteps } from './support/sp-seed.js';

// Cross-task journeys of the shared round-1 assessment (Tester suite, spec
// changes/round-one-shared-assessment): what the 13 task suites prove one task at
// a time, run end to end over real HTTP on the in-memory test world. Guards, pipe,
// filter, envelope, services, the step-1 close, the release outbox, the load
// runner and the reminder are the real ones; stores, transactions, clock, feed
// and email client are the test world. Every `describe` is ONE journey whose
// `it`s run in order on one shared app: each title names the FR and the scenario
// it proves. Expected values are written out from requirements.md (FR-1..FR-13)
// and design.md § 7, never imported from the code under test. Reviewer-flagged
// gaps carry the tag `[gap]` in their title.
//
// Step 1 of timeline 1 runs 1-10 Nov 2026 and step 2 (programs) opens 11 Nov
// 00:00 Rome (CET = UTC+1), so the close runs at 2026-11-10T23:00:30Z.

const DAY_1 = new Date('2026-11-05T10:00:00Z');
const DAY_2 = new Date('2026-11-06T10:00:00Z');
const DAY_3 = new Date('2026-11-07T10:00:00Z');
const AFTER_CLOSE = new Date('2026-11-10T23:00:30Z');
const LATER = new Date('2026-11-10T23:05:00Z');

const policy = () => bearer('sub-policy');
const policy2 = () => bearer('sub-policy2');
const admin = () => bearer('sub-admin');
const asAssessor = { 'X-Acting-Role': 'ASSESSOR' };

function expectError(res: request.Response, status: number, code: string) {
  expect(res.status).toBe(status);
  expect(res.body).toMatchObject({
    success: false,
    error: { status, code },
    meta: { requestId: res.headers['x-request-id'] },
  });
}

/** A gate a scripted feed answer waits on, so a test sees the state between the send and the ack. */
function gate() {
  let open!: () => void;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { opened, open };
}

type Row = {
  resultCode: number;
  status: string;
  assessedBy: Array<{ id: number; nickname: string | null; admin?: true }>;
};

const rowsOf = (res: request.Response): Row[] => res.body.data.rows as Row[];

/** Every field of a view, by key. */
const fieldsOf = (res: request.Response) =>
  new Map(
    (
      res.body.data.sections as Array<{
        fields: Array<{
          key: string;
          actionable: boolean;
          notReviewedInRoundOne: boolean;
        }>;
      }>
    )
      .flatMap((s) => s.fields)
      .map((f) => [f.key, f]),
  );

async function copySnapshots(
  from: { history: (code: number) => Promise<unknown[]> },
  to: AssessmentApp,
  code: number,
) {
  for (const snapshot of await from.history(code)) {
    await to.snapshots.put(snapshot as never);
  }
}

// ---------------------------------------------------------------------------
// Journey 1: round 1 shared by two assessors, the step-1 close, its outcomes
// ---------------------------------------------------------------------------

describe('Journey 1: two assessors share round 1, step 1 closes, every result gets its FR-6 outcome', () => {
  let a: AssessmentApp;
  const send = gate();
  // R1: A and B comment, all else reviewed. R2: all green. R3: never opened.
  // R4: one field green (B), signed off by A. R5: ended under the old rule
  // (first Finish) before the deploy, release still pending. R6: timeline 2,
  // a complementary batch whose step 1 closes on 15 Nov.
  const R1 = 5001;
  const R2 = 5002;
  const R3 = 5003;
  const R4 = 5004;
  const R5 = 5005;
  const R6 = 6001;
  const A_NICK = PLANTED.nickname;
  const B_NICK = PLANTED.nickname2;
  let A: number;
  let B: number;
  const assessmentOf = (membershipId: number) =>
    a.world.assessments.find(
      (x) => x.membershipId === membershipId && x.stepPosition === 1,
    );
  const membership = (code: number) =>
    a.world.memberships.find((m) => m.resultCode === code)!;
  const worklist = async () =>
    rowsOf(
      await a
        .send('get', '/timelines/1/worklist', { token: admin() })
        .expect(200),
    );
  const statuses = async () =>
    Object.fromEntries((await worklist()).map((r) => [r.resultCode, r.status]));
  const view = (code: number, token = policy()) =>
    a.send('get', resultPath('', code), { token }).expect(200);

  beforeAll(async () => {
    a = await buildAssessmentApp(DAY_1, {
      nicknames: { policy: A_NICK, policy2: B_NICK },
      names: { policy: { first: PLANTED.first, last: PLANTED.last } },
    });
    A = a.users.policy.id;
    B = a.users.policy2.id;
    // No core field: nothing blocks a sign-off, only the FR-6 table decides the close.
    seedTimeline(a, []);
    a.world.timelines[0]!.steps = spSteps();
    a.world.timelines.push({
      id: 2,
      name: 'Complementary batch',
      kind: 'additional',
      allPrograms: true,
      steps: spSteps().map((step) =>
        step.position === 1
          ? { ...step, closesAt: '2026-11-15T23:59' as typeof step.closesAt }
          : step.position === 2
            ? {
                ...step,
                opensAt: '2026-11-16T00:00' as typeof step.opensAt,
                closesAt: '2026-11-25T23:59' as typeof step.closesAt,
              }
            : {
                ...step,
                opensAt: '2026-11-26T00:00' as typeof step.opensAt,
                closesAt: '2026-11-30T23:59' as typeof step.closesAt,
              },
      ),
    });
    // R1 and R3 carry the snapshot the real loader wrote, so their views can be read
    // (`snapshot_sk` is NOT NULL in production; the others are never opened by a view).
    const real = await runRealLoad([
      {
        resultId: 1001,
        values: { [FIELD_A]: 'Value A', [FIELD_B]: 'Value B' },
      },
      { resultId: 1003, values: { [FIELD_A]: 'Value C' } },
    ]);
    const sk = (code: number) =>
      real.memberships.find((m) => m.resultCode === code)!.snapshotSk;
    await copySnapshots(real.snapshots, a, R1);
    await copySnapshots(real.snapshots, a, R3);
    addMembership(a, { id: 1, resultCode: R1, title: 'SECRET TITLE R1' });
    a.world.memberships.at(-1)!.snapshotSk = sk(R1);
    addMembership(a, { id: 2, resultCode: R2 });
    addMembership(a, { id: 3, resultCode: R3 });
    a.world.memberships.at(-1)!.snapshotSk = sk(R3);
    addMembership(a, { id: 4, resultCode: R4 });
    addMembership(a, { id: 5, resultCode: R5 });
    a.world.memberships.push({
      id: 6,
      timelineId: 2,
      resultCode: R6,
      title: 'Complementary result',
      programId: 1,
      resultTypeKey: 'policy_change',
      resultId: 783,
    });
    // R5 ended under the old rule (first Finish) before the deploy; its release is still queued.
    a.world.assessments.push({
      id: 50,
      membershipId: 5,
      stepPosition: 1,
      status: 'quality_assessed',
      finishedBy: A,
      finishedAt: new Date('2026-11-04T10:00:00Z'),
      fieldConfigVersion: 1,
    });
    a.world.releases.push({
      assessmentId: 50,
      timelineResultId: 5,
      resultId: 782,
      phaseYear: 2026,
      outcome: 'qaed',
      at: new Date('2026-11-04T10:00:00Z'),
      status: 'pending',
    });
  }, 30_000);

  afterAll(async () => {
    send.open();
    await a.app.close();
  });

  it('FR-2 A signs off: Finish stores A sign-off with the time, R1 reads Assessed and stays pending, BUT no release, no end, no program visibility', async () => {
    await a
      .send('post', resultPath('/comments', R1), {
        token: policy(),
        body: { fieldKey: FIELD_A, body: 'Please add the evidence link' },
      })
      .expect(201);
    await a
      .send('put', resultPath('/validations', R1), {
        token: policy(),
        // The sign-off asks for every Assessed field the page draws (changes/round-one-finish-all-fields): all but the commented one are approved.
        body: { validated: true, fieldKeys: ASSESSED.slice(1) },
      })
      .expect(200);

    const res = await a.send('post', resultPath('/finish', R1), {
      token: policy(),
    });

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      status: 'pending',
      finishedAt: null,
      assessedBy: [{ id: A, nickname: A_NICK }],
      signoffs: [
        {
          id: A,
          nickname: A_NICK,
          signedAt: DAY_1.toISOString(),
          changedLaterBy: [],
        },
      ],
    });
    expect(assessmentOf(1)).toMatchObject({ status: 'pending' });
    expect(a.world.audits.map((x) => x.action)).not.toContainEqual(
      expect.stringMatching(/^end_|^close_/),
    );
    // Only R5's pre-deploy release exists.
    expect(a.world.releases.map((r) => r.assessmentId)).toEqual([50]);
    expect(a.world.comments.every((c) => c.visibleToProgramAt == null)).toBe(
      true,
    );
  });

  it('FR-2 / FR-4 the rest of day 1: A greens R2 and signs it off; B greens one R4 field; B opens R3 and A saves a quick comment [gap: neither writes a reviewer row]', async () => {
    await a
      .send('put', resultPath('/validations', R2), {
        token: policy(),
        body: { validated: true, fieldKeys: ASSESSED },
      })
      .expect(200);
    await a
      .send('post', resultPath('/finish', R2), { token: policy() })
      .expect(200);
    await a
      .send('put', resultPath('/validations', R4), {
        token: policy2(),
        body: { validated: true, fieldKeys: [FIELD_A] },
      })
      .expect(200);
    const reviewersBefore = structuredClone(a.world.reviewers);

    // FR-5 BUT: B only opens R3.
    const opened = await view(R3, policy2());
    // Design 7.10 (amended 2026-12-09): a quick-comment save is no assessment write.
    const quick = await a.send('post', '/quick-comments', {
      token: policy(),
      body: { role: 'ASSESSOR', body: 'Please add the evidence link' },
    });

    expect(opened.body.data.assessment).toBeNull();
    expect(quick.status).toBe(201);
    expect(a.world.reviewers).toEqual(reviewersBefore);
    expect(assessmentOf(3)).toBeUndefined();
  });

  it('FR-1 B comments after A signed off: saved with B as author, R1 stays open; FR-4 A sign-off then shows "changed later by B" [gap: B lastChangeAt is after A signedAt]', async () => {
    a.setClock(DAY_2);

    const comment = await a.send('post', resultPath('/comments', R1), {
      token: policy2(),
      body: { fieldKey: FIELD_B, body: 'The date looks wrong' },
    });
    // FR-4: A's own write after A's sign-off must not list A (approving the field A commented is a real change).
    await a
      .send('put', resultPath('/validations', R1), {
        token: policy(),
        body: { validated: true, fieldKeys: [FIELD_A] },
      })
      .expect(200);

    expect(comment.status).toBe(201);
    expect(comment.body.data).toMatchObject({
      fieldKey: FIELD_B,
      state: 'open',
      author: { id: B, nickname: B_NICK },
    });
    expect(assessmentOf(1)).toMatchObject({ status: 'pending' });
    const signer = a.world.reviewers.find(
      (r) => r.assessmentId === assessmentOf(1)!.id && r.userId === A,
    )!;
    const changer = a.world.reviewers.find(
      (r) => r.assessmentId === assessmentOf(1)!.id && r.userId === B,
    )!;
    expect(signer.signedAt).toEqual(DAY_1);
    expect(changer.lastChangeAt).toEqual(DAY_2);
    expect(changer.lastChangeAt!.getTime()).toBeGreaterThan(
      signer.signedAt!.getTime(),
    );
    const res = await view(R1);
    expect(res.body.data.assessment).toMatchObject({
      status: 'pending',
      assessedBy: [
        { id: A, nickname: A_NICK },
        { id: B, nickname: B_NICK },
      ],
      signoffs: [
        {
          id: A,
          signedAt: DAY_1.toISOString(),
          changedLaterBy: [{ id: B, nickname: B_NICK }],
        },
      ],
    });
  });

  it('FR-2 Two sign-offs: B finishes R2 after A without a 409; FR-4 amended: a bare sign-off by B is no change, so A shows no "changed later by"', async () => {
    const res = await a.send('post', resultPath('/finish', R2), {
      token: policy2(),
    });

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      status: 'pending',
      assessedBy: [
        { id: A, nickname: A_NICK },
        { id: B, nickname: B_NICK },
      ],
      signoffs: [
        { id: A, signedAt: DAY_1.toISOString(), changedLaterBy: [] },
        { id: B, signedAt: DAY_2.toISOString(), changedLaterBy: [] },
      ],
    });
  });

  it('FR-5 "Assessed by" in order of first action: A signed off R4 after B greened it (under the previous rule, grey fields left), so R4 lists B then A (whatever the user ids); the sign-off now refuses it', async () => {
    // A result signed off with grey fields before this change keeps its row; a sign-off now needs every shown field reviewed.
    a.world.reviewers.push({
      assessmentId: assessmentOf(4)!.id,
      userId: A,
      asAdmin: false,
      firstAt: DAY_2,
      lastAt: DAY_2,
      lastChangeAt: null,
      signedAt: DAY_2,
    });
    const refused = await a.send('post', resultPath('/finish', R4), {
      token: policy(),
    });

    expectError(refused, 409, 'ASSESSMENT_FIELDS_UNREVIEWED');
    expect(refused.body.error.fields).toEqual(ASSESSED.slice(1));
    expect(B).toBeGreaterThan(A);
    // R5 (ended before the deploy) is the migration backfill's case, not this journey's.
    const rows = (await worklist()).filter((r) => r.resultCode !== R5);
    expect(
      Object.fromEntries(rows.map((r) => [r.resultCode, r.assessedBy])),
    ).toEqual({
      [R1]: [
        { id: A, nickname: A_NICK },
        { id: B, nickname: B_NICK },
      ],
      [R2]: [
        { id: A, nickname: A_NICK },
        { id: B, nickname: B_NICK },
      ],
      // BUT a reviewer who only opened R3 is not listed.
      [R3]: [],
      [R4]: [
        { id: B, nickname: B_NICK },
        { id: A, nickname: A_NICK },
      ],
    });
  });

  it('FR-2 Signing off again: A re-signs R1 on day 3, its time moves, A appears once, and B change (day 2) is no longer after it', async () => {
    a.setClock(DAY_3);

    const res = await a.send('post', resultPath('/finish', R1), {
      token: policy(),
    });

    expect(res.status).toBe(200);
    expect(res.body.data.signoffs).toEqual([
      {
        id: A,
        nickname: A_NICK,
        signedAt: DAY_3.toISOString(),
        changedLaterBy: [],
      },
    ]);
    expect(
      a.world.reviewers.filter(
        (r) => r.assessmentId === assessmentOf(1)!.id && r.userId === A,
      ),
    ).toHaveLength(1);
  });

  it('FR-2 / FR-3 before the close: signed-off results read Assessed, the others Pending, no assessment ended and no release queued', async () => {
    expect(await statuses()).toEqual({
      [R1]: 'assessed',
      [R2]: 'assessed',
      [R3]: 'pending',
      [R4]: 'assessed',
      [R5]: 'quality_assessed',
    });
    expect(a.world.endUpdatesMatched).toBe(0);
    expect(a.world.releases.map((r) => r.assessmentId)).toEqual([50]);
  });

  it('FR-6 the close ends every open round-1 result of timeline 1 by the table: Returned, Quality Assessed, Not finished x2; R5 and timeline 2 are left alone', async () => {
    a.feed.script('release', ((q: FeedReleaseQuery) =>
      send.opened.then((): FeedRelease => ({
        phaseYear: q.phaseYear,
        released: q.items.map((item) => ({
          resultId: item.resultId,
          resultCode:
            a.world.memberships.find((m) => m.resultId === item.resultId)
              ?.resultCode ?? 0,
          outcome: item.outcome,
        })),
        notReleased: [],
      }))) as unknown as (q: FeedReleaseQuery) => FeedRelease);
    const r5Before = structuredClone(assessmentOf(5));
    a.setClock(AFTER_CLOSE);

    const run = await a.stepClose.run(AFTER_CLOSE);

    expect(run.timelines).toEqual([
      {
        timelineId: 1,
        counts: {
          returned: 1,
          quality_assessed: 1,
          not_finished: 2,
          skipped: 0,
          failed: 0,
        },
        marker: 'recorded',
      },
    ]);
    // Step 2 has started, so the returned one reads Returned to program (F-034).
    expect(await statuses()).toEqual({
      [R1]: 'returned_to_program',
      [R2]: 'quality_assessed',
      [R3]: 'not_finished',
      // Signed off by A, yet grey fields and no comment: not finished (design 7.6 order).
      [R4]: 'not_finished',
      [R5]: 'quality_assessed',
    });
    // FR-7 Results ended before this change keep their outcome and release.
    expect(assessmentOf(5)).toEqual(r5Before);
    // FR-6 Complementary batch: timeline 2 is not due yet, R6 is untouched.
    expect(membership(R6).roundOneUnfinishedAt ?? null).toBeNull();
    // FR-12 kept keys: R1 and R2 none, R3 every Assessed field, R4 all but B's green.
    expect(
      [R1, R2, R3, R4].map((code) => membership(code).roundOneUnreviewedKeys),
    ).toEqual([[], [], ASSESSED, ASSESSED.slice(1)]);
  });

  it('FR-6 every end at step-1 close is recorded as done by the system, never an assessor; one release per ended result', () => {
    expect(
      [1, 2].map((id) => {
        const x = assessmentOf(id)!;
        return [x.status, x.finishedBy, x.endedBySystem];
      }),
    ).toEqual([
      ['returned', null, true],
      ['quality_assessed', null, true],
    ]);
    expect(
      a.world.audits
        .filter((x) => x.action.startsWith('close_'))
        .map((x) => [x.assessmentId, x.action, x.actorId]),
    ).toEqual([
      [assessmentOf(1)!.id, 'close_returned', null],
      [assessmentOf(2)!.id, 'close_quality_assessed', null],
    ]);
    expect(
      a.world.releases
        .map((r) => [r.timelineResultId, r.outcome] as const)
        .sort((x, y) => x[0] - y[0]),
    ).toEqual([
      [1, 'not_qaed'],
      [2, 'qaed'],
      [5, 'qaed'],
    ]);
  });

  it('FR-1 AND IT MUST: after the close a reviewer not acting as Admin is refused ASSESSMENT_STEP_CLOSED, and nothing is written', async () => {
    const commentsBefore = a.world.comments.length;

    const res = await a.send('post', resultPath('/comments', R4), {
      token: policy2(),
      body: { fieldKey: ASSESSED[5]!, body: 'Too late' },
    });

    expectError(res, 409, 'ASSESSMENT_STEP_CLOSED');
    expect(a.world.comments).toHaveLength(commentsBefore);
  });

  it('FR-6 Comments, all fields reviewed: both assessors comments reach the program; FR-5 / FR-9 [gap]: the program view never shows not_finished nor any assessor identity', async () => {
    const token = await a.spLogin();

    const list = await a.spSend('get', '/sp/timelines/1/results', token);
    const r1 = await a.spSend('get', `/sp/timelines/1/results/${R1}`, token);
    const r3 = await a.spSend('get', `/sp/timelines/1/results/${R3}`, token);

    expect([list.status, r1.status, r3.status]).toEqual([200, 200, 200]);
    const spRows = list.body.data.rows as Array<{
      resultCode: number;
      status: string;
      comments: number;
    }>;
    expect(spRows.find((r) => r.resultCode === R1)).toMatchObject({
      status: 'returned_to_program',
      comments: 2,
    });
    expect(spRows.find((r) => r.resultCode === R3)!.status).toBe('pending');
    expect(spRows.find((r) => r.resultCode === R4)!.status).toBe('pending');
    expect(JSON.stringify(r1.body)).toContain('Please add the evidence link');
    expect(JSON.stringify(r1.body)).toContain('The date looks wrong');
    expect(
      a.world.comments
        .filter((c) => c.assessmentId === assessmentOf(1)!.id)
        .every((c) => c.visibleToProgramAt != null),
    ).toBe(true);
    for (const body of [list.body, r1.body, r3.body]) {
      const text = JSON.stringify(body);
      expect(text).not.toContain('not_finished');
      expect(text).not.toContain('Not finished');
      for (const planted of Object.values(PLANTED)) {
        expect(text).not.toContain(planted);
      }
    }
  });

  it('FR-8 the close dispatches its releases once: one call of at most 50 items, each queued release sent exactly once, the ack ends each membership', async () => {
    await vi.waitFor(() => expect(a.feed.callsOf('release')).toHaveLength(1));
    send.open();
    await vi.waitFor(() =>
      expect(a.world.releases.map((r) => r.status)).toEqual([
        'sent',
        'sent',
        'sent',
      ]),
    );

    const calls = a.feed.callsOf('release') as FeedReleaseQuery[];
    expect(calls).toHaveLength(1);
    for (const call of calls) expect(call.items.length).toBeLessThanOrEqual(50);
    const sent = calls.flatMap((c) => c.items.map((i) => i.resultId));
    expect([...sent].sort((x, y) => x - y)).toEqual([778, 779, 782]);
    expect(
      [R1, R2, R5].map((code) => [
        membership(code).ended,
        membership(code).endReason,
      ]),
    ).toEqual([
      [true, 'returned'],
      [true, 'released_qaed'],
      [true, 'released_qaed'],
    ]);
    // The ack of a system end has no actor (design 7.3); the old Finish keeps its finisher.
    expect(
      a.world.audits
        .filter((x) => x.action === 'release_sent')
        .map((x) => [x.assessmentId, x.actorId])
        .sort((x, y) => Number(x[0]) - Number(y[0])),
    ).toEqual([
      [50, A],
      [assessmentOf(1)!.id, null],
      [assessmentOf(2)!.id, null],
    ]);
  });

  it('FR-7 the close runs once: a second sweep ends nothing, queues and sends no second release, writes no second marker', async () => {
    const before = {
      assessments: structuredClone(a.world.assessments),
      memberships: structuredClone(a.world.memberships),
      releases: structuredClone(a.world.releases),
      audits: a.world.audits.length,
      calls: a.feed.calls.length,
    };
    a.setClock(LATER);

    const again = await a.stepClose.run(LATER);

    expect(again.timelines).toEqual([]);
    expect(a.world.assessments).toEqual(before.assessments);
    expect(a.world.memberships).toEqual(before.memberships);
    expect(a.world.releases).toEqual(before.releases);
    expect(a.world.audits).toHaveLength(before.audits);
    expect(a.feed.calls).toHaveLength(before.calls);
    expect(a.world.endUpdatesMatched).toBe(2);
    expect(a.stepCloseStore.markers.map((m) => m.timelineId)).toEqual([1]);
  });

  it('FR-6 Complementary batch: timeline 2 is ended at its own step-1 close by the same table, timeline 1 is not walked again', async () => {
    const own = new Date('2026-11-15T23:00:30Z');
    a.setClock(own);

    const run = await a.stepClose.run(own);

    expect(run.timelines).toEqual([
      {
        timelineId: 2,
        counts: {
          returned: 0,
          quality_assessed: 0,
          not_finished: 1,
          skipped: 0,
          failed: 0,
        },
        marker: 'recorded',
      },
    ]);
    expect(membership(R6)).toMatchObject({
      roundOneUnreviewedKeys: ASSESSED,
    });
    expect(membership(R6).roundOneUnfinishedAt).toBeTruthy();
    expect(a.stepCloseStore.markers.map((m) => m.timelineId)).toEqual([1, 2]);
  });
});

// ---------------------------------------------------------------------------
// Journey 2: the Admin path on results not finished in round 1
// ---------------------------------------------------------------------------

describe('Journey 2: the Admin lists the not-finished results, reviews one, releases one as is (FR-9, FR-10, NFR-7)', () => {
  let a: AssessmentApp;
  // A: ten fields green, two grey. B: never opened. C: one field green. D: all green.
  const A = 5001;
  const B = 5002;
  const C = 5003;
  const D = 5004;
  const GREY = [ASSESSED[10]!, ASSESSED[11]!];
  const ADMIN_NICK = 'Admiralnick-Plant';
  const ADMIN_NAME = { first: 'Adalbertine', last: 'Plantadminsurname' };
  const membership = (code: number) =>
    a.world.memberships.find((m) => m.resultCode === code)!;
  const assessmentOf = (code: number) =>
    a.world.assessments.find((x) => x.membershipId === membership(code).id);
  const notFinished = async (token: string) => {
    const res = await a
      .send('get', '/timelines/1/worklist?status=not_finished', { token })
      .expect(200);
    return res;
  };
  const finish = (code: number) =>
    a.send('post', resultPath('/finish', code), {
      token: admin(),
      headers: asAssessor,
    });
  const releaseAsIs = (code: number, token = admin()) =>
    a.send('post', resultPath('/release-as-is', code), { token });

  beforeAll(async () => {
    a = await buildAssessmentApp(DAY_1, { names: { admin: ADMIN_NAME } });
    seedTimeline(a, []);
    a.world.timelines[0]!.steps = spSteps();
    a.world.users.push({ id: a.users.admin.id, nickname: ADMIN_NICK });
    const real = await runRealLoad([
      { resultId: 1001, values: { [GREY[0]!]: 'A value', [GREY[1]!]: 'A2' } },
      { resultId: 1003, values: { [ASSESSED[1]!]: 'C value' } },
    ]);
    for (const written of real.memberships) {
      await copySnapshots(real.snapshots, a, written.resultCode);
    }
    const sk = (code: number) =>
      real.memberships.find((m) => m.resultCode === code)!.snapshotSk;
    addMembership(a, { id: 1, resultCode: A });
    a.world.memberships.at(-1)!.snapshotSk = sk(A);
    addMembership(a, { id: 2, resultCode: B });
    addMembership(a, { id: 3, resultCode: C });
    a.world.memberships.at(-1)!.snapshotSk = sk(C);
    addMembership(a, { id: 4, resultCode: D });
    for (const [code, fieldKeys] of [
      [A, ASSESSED.slice(0, 10)],
      [C, [ASSESSED[0]!]],
      [D, ASSESSED],
    ] as const) {
      await a
        .send('put', resultPath('/validations', code), {
          token: policy(),
          body: { validated: true, fieldKeys },
        })
        .expect(200);
    }
    a.setClock(AFTER_CLOSE);
    await a.stepClose.run(AFTER_CLOSE);
  }, 30_000);

  afterAll(async () => {
    await a.app.close();
  });

  it('FR-9 Admin sees the list: filtering by "Not finished in round 1" lists the three results with that status and the counter says 3', async () => {
    const res = await notFinished(admin());

    expect(
      rowsOf(res)
        .map((r) => [r.resultCode, r.status])
        .sort((x, y) => Number(x[0]) - Number(y[0])),
    ).toEqual([
      [A, 'not_finished'],
      [B, 'not_finished'],
      [C, 'not_finished'],
    ]);
    expect(res.body.data.counters.byStatus).toMatchObject({
      not_finished: 3,
      quality_assessed: 1,
    });
  });

  it('FR-9 AND IT MUST: an assessor who covers them reads the same status (the roles that see statuses today)', async () => {
    const res = await a
      .send('get', '/timelines/1/worklist', { token: policy() })
      .expect(200);

    expect(
      Object.fromEntries(rowsOf(res).map((r) => [r.resultCode, r.status])),
    ).toEqual({
      [A]: 'not_finished',
      [B]: 'not_finished',
      [C]: 'not_finished',
      [D]: 'quality_assessed',
    });
  });

  it('FR-10 Admin finishes with fields still unreviewed: 409 ASSESSMENT_FIELDS_UNREVIEWED naming the two grey fields, and A stays not finished', async () => {
    const res = await finish(A);

    expectError(res, 409, 'ASSESSMENT_FIELDS_UNREVIEWED');
    expect(res.body.error.fields).toEqual(GREY);
    expect(assessmentOf(A)!.status).toBe('pending');
    // Only D's release (all green, Quality Assessed at the close) exists.
    expect(a.world.releases.map((r) => r.timelineResultId)).toEqual([
      membership(D).id,
    ]);
    expect(
      rowsOf(await notFinished(admin())).map((r) => r.resultCode),
    ).toContain(A);
  });

  it('FR-10 Admin reviews and finishes: acting as Assessor it comments one grey field and finishes, A ends returned with one not_qaed release, recorded as the Admin end', async () => {
    await a
      .send('post', resultPath('/comments', A), {
        token: admin(),
        headers: asAssessor,
        body: { fieldKey: GREY[0], body: 'Check this evidence, Admin note' },
      })
      .expect(201);

    const res = await finish(A);

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      status: 'returned',
      assessedBy: [
        { id: a.users.policy.id },
        { id: a.users.admin.id, nickname: ADMIN_NICK, admin: true },
      ],
    });
    expect(
      a.world.releases.filter((r) => r.timelineResultId === membership(A).id),
    ).toMatchObject([{ outcome: 'not_qaed' }]);
    expect(assessmentOf(A)).toMatchObject({
      status: 'returned',
      finishedBy: a.users.admin.id,
      finishedAsAdmin: true,
    });
    // The fake leaves the column unset for a person's end (the DB default is false): never the system.
    expect(assessmentOf(A)!.endedBySystem ?? false).toBe(false);
  });

  it('FR-10 Admin reviews and finishes [gap]: the comments become visible to the program, without any Admin identity', async () => {
    const token = await a.spLogin();

    const list = await a.spSend('get', '/sp/timelines/1/results', token);
    const detail = await a.spSend('get', `/sp/timelines/1/results/${A}`, token);

    expect([list.status, detail.status]).toEqual([200, 200]);
    expect(
      (
        list.body.data.rows as Array<{
          resultCode: number;
          status: string;
          comments: number;
        }>
      ).find((r) => r.resultCode === A),
    ).toMatchObject({ status: 'returned_to_program', comments: 1 });
    expect(JSON.stringify(detail.body)).toContain(
      'Check this evidence, Admin note',
    );
    expect(
      a.world.comments
        .filter((c) => c.assessmentId === assessmentOf(A)!.id)
        .every((c) => c.visibleToProgramAt != null),
    ).toBe(true);
    for (const text of [
      JSON.stringify(list.body),
      JSON.stringify(detail.body),
    ]) {
      for (const planted of [
        ADMIN_NICK,
        ADMIN_NAME.first,
        ADMIN_NAME.last,
        'sub-admin',
        'not_finished',
      ]) {
        expect(text).not.toContain(planted);
      }
    }
  });

  it('FR-10 Admin releases as is: B (never opened) ends Quality Assessed with one qaed release, audited release_as_is, the Admin shown as Admin; again is 409 ASSESSMENT_NOT_UNFINISHED', async () => {
    const res = await releaseAsIs(B);
    const again = await releaseAsIs(B);

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      status: 'quality_assessed',
      assessedBy: [{ id: a.users.admin.id, nickname: ADMIN_NICK, admin: true }],
    });
    expectError(again, 409, 'ASSESSMENT_NOT_UNFINISHED');
    expect(
      a.world.releases.filter((r) => r.timelineResultId === membership(B).id),
    ).toMatchObject([{ outcome: 'qaed' }]);
    expect(
      a.world.audits
        .filter((x) => x.assessmentId === assessmentOf(B)!.id)
        .map((x) => [x.action, x.actorId]),
    ).toEqual([['release_as_is', a.users.admin.id]]);
  });

  it('FR-9 after both actions only C stays "Not finished in round 1", and the counter follows (1)', async () => {
    const res = await notFinished(admin());

    expect(rowsOf(res).map((r) => [r.resultCode, r.status])).toEqual([
      [C, 'not_finished'],
    ]);
    expect(res.body.data.counters.byStatus.not_finished).toBe(1);
  });

  it('FR-10 AND IT MUST / NFR-7: the assessor who reviewed C is 403 on Release as is and nothing is written', async () => {
    const before = {
      assessments: structuredClone(a.world.assessments),
      releases: a.world.releases.length,
      audits: a.world.audits.length,
    };

    const res = await releaseAsIs(C, policy());

    expectError(res, 403, 'AUTH_PERMISSION_DENIED');
    expect(a.world.assessments).toEqual(before.assessments);
    expect(a.world.releases).toHaveLength(before.releases);
    expect(a.world.audits).toHaveLength(before.audits);
  });

  it('[gap] Finish and Release as is fired together on C: exactly one 200 and one 409, one end, one release row, one end audit row', async () => {
    await a
      .send('post', resultPath('/comments', C), {
        token: admin(),
        headers: asAssessor,
        body: { fieldKey: ASSESSED[1]!, body: 'Concurrent note' },
      })
      .expect(201);
    const assessmentId = assessmentOf(C)!.id;
    const ends = () =>
      a.world.writeLog.filter((entry) => entry === 'endAssessment').length;
    const endsBefore = ends();
    const matchedBefore = a.world.endUpdatesMatched;
    // Both requests wait at the row lock until the other arrives, then read it `pending` together.
    a.world.holdLockUntil = 2;

    const responses = await Promise.all([finish(C), releaseAsIs(C)]);

    expect(responses.map((r) => r.status).sort((x, y) => x - y)).toEqual([
      200, 409,
    ]);
    const loser = responses.find((r) => r.status === 409)!;
    expect(['ASSESSMENT_FINISHED', 'ASSESSMENT_NOT_UNFINISHED']).toContain(
      loser.body.error.code,
    );
    // Both reached the conditional end UPDATE; the database let one through.
    expect(ends() - endsBefore).toBe(2);
    expect(a.world.endUpdatesMatched - matchedBefore).toBe(1);
    expect(
      a.world.releases.filter((r) => r.assessmentId === assessmentId),
    ).toHaveLength(1);
    expect(
      a.world.audits.filter(
        (x) =>
          x.assessmentId === assessmentId &&
          (x.action.startsWith('end_') || x.action === 'release_as_is'),
      ),
    ).toHaveLength(1);
    const winner = responses.find((r) => r.status === 200)!;
    expect(assessmentOf(C)!.status).toBe(winner.body.data.status);
  });
});

// ---------------------------------------------------------------------------
// Journey 3: step-3 load guard, the carry, and the Lead's full scope
// ---------------------------------------------------------------------------

// Two apps, one row set. `timeline_results` is shared by ingestion (the load) and
// assessment (the close, the Admin, the Lead), but the two in-memory worlds hold
// one copy each. The bridges below carry, column for column, what one module
// wrote to the other, the way the shared table does: the close's
// `round_one_unfinished_at` / `round_one_unreviewed_keys` and the step-1
// assessment's state (the loads fake's `assessmentEnded`, which stands for its
// join of `result_assessments`) into the loads world; the memberships the load
// wrote (round-2 row, round-1 end) and their real snapshots into the assessment
// world. Ingestion timeline 11 is assessment timeline 1; ids and codes are kept.

const ROUND_2 = new Date('2026-12-08T09:00:00.000Z');
const CORE = ASSESSED.slice(0, 4);
const NON_CORE_GREY = [ASSESSED[10]!, ASSESSED[11]!];

function mirrorRoundOneIntoLoads(a: AssessmentApp, w: IngestionApp): void {
  for (const m of a.world.memberships.filter((x) => (x.round ?? 1) === 1)) {
    const row = w.loadsWorld.results.find((r) => r.id === m.id);
    if (row === undefined) continue;
    const step1 = a.world.assessments.find(
      (x) => x.membershipId === m.id && x.stepPosition === 1,
    );
    row.roundOneUnfinishedAt = m.roundOneUnfinishedAt ?? null;
    row.roundOneUnreviewedKeys = m.roundOneUnreviewedKeys ?? null;
    (row as TimelineResult & { assessmentEnded?: boolean }).assessmentEnded =
      step1 !== undefined && step1.status !== 'pending';
  }
}

async function mirrorLoadIntoAssessment(
  w: IngestionApp,
  a: AssessmentApp,
  codes: readonly number[],
): Promise<void> {
  for (const row of w.loadsWorld.results) {
    if (!codes.includes(row.resultCode)) continue;
    const known = a.world.memberships.find((m) => m.id === row.id);
    if (known !== undefined) {
      known.status = row.status;
      known.ended = row.endedAt !== null;
      known.endReason = row.endReason ?? null;
      continue;
    }
    a.world.memberships.push({
      id: row.id,
      timelineId: 1,
      resultCode: row.resultCode,
      title: row.title,
      programId: row.programClarisaId,
      resultTypeKey: row.resultTypeKey,
      round: row.entryRound,
      status: row.status,
      ended: row.endedAt !== null,
      endReason: row.endReason ?? null,
      previousMembershipId: row.previousMembershipId ?? null,
      changedFields: row.changedFields ?? null,
      snapshotSk: row.snapshotSk,
      resultId: row.resultId,
      phaseYear: row.phaseYear,
    });
    await copySnapshots(w.snapshots, a, row.resultCode);
  }
}

describe('Journey 3: the step-3 load waits for the close, carries the untouched not-finished result, and its Lead reviews every Assessed field (FR-11, FR-12)', () => {
  let w: IngestionApp;
  let a: AssessmentApp;
  // From Reporting: 1001-1002 KPs (released at load, ended), 1003-1005 policy changes of SP02.
  // 1003: opened, ten fields green, two grey -> not finished, nobody acts: CARRIED.
  // 1004: never opened -> not finished, then the Admin releases it as is: NOT carried.
  // 1005: all green -> Quality Assessed at the close: NOT carried.
  const CARRIED = 1003;
  const RELEASED = 1004;
  const GREEN = 1005;
  const roundOneRow = (code: number) =>
    w.loadsWorld.results.find(
      (r) => r.resultCode === code && r.entryRound === 1,
    )!;
  const lead = () => bearer('sub-lead');
  let normalCode: number;
  let reviewersBeforeRoundTwo: unknown;

  beforeAll(async () => {
    w = await buildIngestionApp();
    scriptFeed(w.feed, { total: 5, kps: 2 });
    await w
      .send('post', '/timelines/11/loads', {
        token: ingestionBearer('sub-admin'),
      })
      .expect(202);
    await w.settled(11);

    a = await buildAssessmentApp(new Date('2026-11-10T10:00:00Z'));
    seedTimeline(a, CORE);
    a.world.timelines[0]!.steps = w.world.steps
      .filter((s) => s.timelineId === 11)
      .sort((x, y) => x.position - y.position)
      .map((s) => ({
        position: s.position,
        name: s.name,
        audience: s.audience,
        opensAt: s.opensAt,
        closesAt: s.closesAt,
      }));
    a.world.timelineUsers.push({
      timelineId: 1,
      userId: a.users.lead.id,
      roleCode: 'LEAD_ASSESSOR',
    });
    a.world.users.push(
      { id: a.users.lead.id, nickname: a.users.lead.nickname },
      { id: a.users.admin.id, nickname: a.users.admin.nickname },
    );
    await mirrorLoadIntoAssessment(w, a, [CARRIED, RELEASED, GREEN]);
  }, 60_000);

  afterAll(async () => {
    await a.app.close();
    await w.app.close();
  });

  it('fixture: the real round-1 load wrote 1003-1005 as active, pending round-1 policy-change memberships', () => {
    expect(
      w.loadsWorld.results
        .filter((r) => r.resultTypeKey === 'policy_change')
        .map((r) => [r.resultCode, r.entryRound, r.status, r.endedAt]),
    ).toEqual([
      [1003, 1, 'pending', null],
      [1004, 1, 'pending', null],
      [1005, 1, 'pending', null],
    ]);
    expect(
      a.world.memberships.map((m) => [
        m.resultCode,
        m.round,
        m.status,
        m.programId,
      ]),
    ).toEqual([
      [1003, 1, 'pending', 2],
      [1004, 1, 'pending', 2],
      [1005, 1, 'pending', 2],
    ]);
  });

  it('step 1: an assessor greens ten fields of 1003 and every field of 1005; nobody opens 1004', async () => {
    await a
      .send('put', resultPath('/validations', CARRIED), {
        token: policy(),
        body: { validated: true, fieldKeys: ASSESSED.slice(0, 10) },
      })
      .expect(200);
    await a
      .send('put', resultPath('/validations', GREEN), {
        token: policy(),
        body: { validated: true, fieldKeys: ASSESSED },
      })
      .expect(200);
  });

  it('FR-11 Round 1 not fully closed yet: step 1 closed but the close has not run, so the preview counts 3 open and the step-3 load is 409 LOAD_ROUND_ONE_OPEN with 3, BUT nothing is written or skipped', async () => {
    w.world.steps.find((s) => s.id === 113)!.round = 2;
    w.clock.advance(ROUND_2.getTime() - w.clock.now().getTime());
    mirrorRoundOneIntoLoads(a, w);
    const rowsBefore = structuredClone(w.loadsWorld.results);
    const loadsBefore = w.loadsWorld.loads.length;

    const preview = await w.send('get', '/timelines/11/loads/preview');
    const start = await w.send('post', '/timelines/11/loads');

    expect(preview.status).toBe(200);
    expect(preview.body.data).toMatchObject({ round: 2, roundOneOpen: 3 });
    expectError(start, 409, 'LOAD_ROUND_ONE_OPEN');
    expect(start.body.error.count).toBe(3);
    expect(w.loadsWorld.results).toEqual(rowsBefore);
    expect(w.loadsWorld.loads).toHaveLength(loadsBefore);
  });

  it('FR-6 / FR-10 the close runs at the step-3 moment, then the Admin releases 1004 as is: 1003 not finished with its two grey fields kept, 1004 Quality Assessed by the Admin, 1005 Quality Assessed', async () => {
    a.setClock(ROUND_2);

    const run = await a.stepClose.run(ROUND_2);
    const released = await a.send(
      'post',
      resultPath('/release-as-is', RELEASED),
      { token: admin() },
    );

    expect(run.timelines[0]!.counts).toMatchObject({
      quality_assessed: 1,
      not_finished: 2,
      failed: 0,
    });
    expect(released.status).toBe(200);
    expect(released.body.data.status).toBe('quality_assessed');
    const byCode = (code: number) =>
      a.world.memberships.find((m) => m.resultCode === code)!;
    expect(byCode(CARRIED).roundOneUnreviewedKeys).toEqual(NON_CORE_GREY);
    expect(byCode(CARRIED).roundOneUnfinishedAt).toBeTruthy();
    // The Admin's release keeps the mark until Reporting acknowledges (design 7.7).
    expect(byCode(RELEASED).roundOneUnfinishedAt).toBeTruthy();
  });

  it('FR-11 AND IT MUST accept the load once the close has ended or marked them: the preview counts 1 carried and no open, the start is 202', async () => {
    mirrorRoundOneIntoLoads(a, w);

    const preview = await w.send('get', '/timelines/11/loads/preview');
    const start = await w.send('post', '/timelines/11/loads');
    await w.settled(11);

    expect(preview.status).toBe(200);
    expect(preview.body.data).not.toHaveProperty('roundOneOpen');
    expect(preview.body.data.toLoad).toMatchObject({ total: 1, carried: 1 });
    expect(start.status).toBe(202);
  });

  it('FR-11 Untouched result goes to the Lead: 1003 enters round 2 pending after its round-1 membership ends not_finished; BUT the Admin-released 1004 and the green 1005 are NOT carried', () => {
    const roundTwo = w.loadsWorld.results.filter((r) => r.entryRound === 2);
    expect(
      roundTwo.map((r) => [r.resultCode, r.status, r.previousMembershipId]),
    ).toEqual([[CARRIED, 'pending', roundOneRow(CARRIED).id]]);
    expect(roundOneRow(CARRIED)).toMatchObject({ endReason: 'not_finished' });
    expect(roundOneRow(CARRIED).endedAt).not.toBeNull();
    for (const code of [RELEASED, GREEN]) {
      expect(roundOneRow(code)).toMatchObject({
        endedAt: null,
        endReason: null,
      });
    }
    // Reporting was asked to take the carried result only; the carry is no release.
    const intake = w.feed.callsOf('intake') as Array<{ resultIds: number[] }>;
    expect(intake.at(-1)!.resultIds).toEqual([5003]);
  });

  it('FR-11 / FR-12: the Lead opens the carried result with leadScope "all": every Assessed field is actionable, View only fields are not, and exactly the two kept fields read "Not reviewed in round 1"', async () => {
    await mirrorLoadIntoAssessment(w, a, [CARRIED]);
    // A normal round-2 result (round 1 returned, re-submitted) beside it.
    normalCode = (
      await addTwoRounds(a, { resultId: 1001, previous: true }, null)
    ).code;
    reviewersBeforeRoundTwo = structuredClone(a.world.reviewers);

    const res = await a
      .send('get', resultPath('', CARRIED), { token: lead() })
      .expect(200);

    expect(res.body.data).toMatchObject({ round: 2, leadScope: 'all' });
    const fields = fieldsOf(res);
    for (const key of ASSESSED) expect(fields.get(key)?.actionable).toBe(true);
    for (const key of VIEW_ONLY) {
      if (fields.has(key)) expect(fields.get(key)!.actionable).toBe(false);
    }
    expect(
      [...fields.values()]
        .filter((f) => f.notReviewedInRoundOne)
        .map((f) => f.key)
        .sort(),
    ).toEqual([...NON_CORE_GREY].sort());
  });

  it('FR-11 the all-scope Lead validates and comments a non-core field; its escalate there is 409 ASSESSMENT_FIELD_NOT_CORE with nothing stored; on a core field the escalate is taken (design 7.7 amended)', async () => {
    const validate = await a.send('put', resultPath('/validations', CARRIED), {
      token: lead(),
      body: { validated: true, fieldKeys: [NON_CORE_GREY[0]!] },
    });
    const nonCore = await a.send('post', resultPath('/comments', CARRIED), {
      token: lead(),
      body: { fieldKey: NON_CORE_GREY[1]!, body: 'Lead: missing source' },
    });
    expect(validate.status).toBe(200);
    expect(nonCore.status).toBe(201);
    const decisionsBefore = structuredClone(a.world.commentDecisions);

    const refused = await a.send(
      'put',
      resultPath(`/decisions/${nonCore.body.data.id}`, CARRIED),
      { token: lead(), body: { decision: 'escalate', body: 'Escalate it' } },
    );

    expectError(refused, 409, 'ASSESSMENT_FIELD_NOT_CORE');
    expect(a.world.commentDecisions).toEqual(decisionsBefore);

    const core = await a.send('post', resultPath('/comments', CARRIED), {
      token: lead(),
      body: { fieldKey: CORE[0]!, body: 'Lead: core concern' },
    });
    expect(core.status).toBe(201);
    const escalated = await a.send(
      'put',
      resultPath(`/decisions/${core.body.data.id}`, CARRIED),
      { token: lead(), body: { decision: 'escalate', body: 'Escalate it' } },
    );
    expect(escalated.status).toBe(200);
    expect(escalated.body.data.decision).toMatchObject({
      decision: 'escalate',
    });
  });

  it('FR-11 AND IT MUST keep core-only review for every other round-2 result: the normal one reads leadScope "core", no tag, and a non-core validation or comment is 409 ASSESSMENT_FIELD_NOT_CORE', async () => {
    const res = await a
      .send('get', resultPath('', normalCode), { token: lead() })
      .expect(200);
    const validate = await a.send(
      'put',
      resultPath('/validations', normalCode),
      {
        token: lead(),
        body: { validated: true, fieldKeys: [NON_CORE_GREY[0]!] },
      },
    );
    const comment = await a.send('post', resultPath('/comments', normalCode), {
      token: lead(),
      body: { fieldKey: NON_CORE_GREY[0]!, body: 'Not mine to judge' },
    });

    expect(res.body.data).toMatchObject({ round: 2, leadScope: 'core' });
    const fields = fieldsOf(res);
    expect(CORE.every((key) => fields.get(key)?.actionable === true)).toBe(
      true,
    );
    expect(fields.get(NON_CORE_GREY[0]!)!.actionable).toBe(false);
    expect([...fields.values()].some((f) => f.notReviewedInRoundOne)).toBe(
      false,
    );
    expectError(validate, 409, 'ASSESSMENT_FIELD_NOT_CORE');
    expectError(comment, 409, 'ASSESSMENT_FIELD_NOT_CORE');
  });

  it('[gap] design 7.10: the round-2 reads, writes and decisions wrote NO assessment_reviewers row (round 1 only)', () => {
    expect(a.world.reviewers).toEqual(reviewersBeforeRoundTwo);
  });
});

// ---------------------------------------------------------------------------
// Journey 4: the reminder three days before step 1 closes
// ---------------------------------------------------------------------------

// Step 1 closes 10 Nov 23:59 Rome, so the reminder moment is 7 Nov 23:59 Rome
// (CET) = 22:59:00Z. R1 and R2 (program 1) nobody signed; A signed R3 (program
// 1); B, scoped to program 2, signed R4 (program 2), its only result. The Admin
// is assigned too. The in-memory audience store is given each person's grants
// as the Drizzle adapter would read them (`people`).
const BEFORE_MOMENT = new Date('2026-11-07T22:58:30Z');
const AT_MOMENT = new Date('2026-11-07T22:59:00Z');
const APP_URL = 'https://qa.example.org';

async function reminderWorld(): Promise<AssessmentApp> {
  const a = await buildAssessmentApp(DAY_1);
  seedTimeline(a, []);
  a.world.timelines[0]!.steps = spSteps();
  await a.programScope(a.users.policy2.id, [2]);
  addMembership(a, { id: 1, resultCode: 5001, title: 'Result one' });
  addMembership(a, { id: 2, resultCode: 5002, title: 'Result two' });
  addMembership(a, { id: 3, resultCode: 5003, title: 'Result three' });
  a.world.memberships.push({
    id: 4,
    timelineId: 1,
    resultCode: 5004,
    title: 'Result four',
    programId: 2,
    resultTypeKey: 'policy_change',
    resultId: 781,
  });
  // The sign-off reads the snapshot for the page's fields, and asks for all of them approved (changes/round-one-finish-all-fields).
  await seedEmptySnapshots(a);
  for (const [code, token] of [
    [5003, policy()],
    [5004, policy2()],
  ] as const) {
    await a
      .send('put', resultPath('/validations', code), {
        token,
        body: { validated: true, fieldKeys: ASSESSED },
      })
      .expect(200);
    await a.send('post', resultPath('/finish', code), { token }).expect(200);
  }
  a.world.timelineUsers.push({
    timelineId: 1,
    userId: a.users.admin.id,
    roleCode: 'ASSESSOR',
  });
  const grant = (roleCode: string, resultTypeKey: string | null) => ({
    roleCode,
    roleIsActive: true,
    isActive: true,
    revokedAt: null,
    resultTypeKey,
    programId: null,
  });
  a.stepCloseStore.people.push(
    {
      userId: a.users.policy.id,
      email: 'sub-policy@cgiar.org',
      firstName: 'Pia',
      subject: {
        assignments: [grant('ASSESSOR', 'policy_change')],
        programScope: [],
        exclusions: [],
      },
    },
    {
      userId: a.users.policy2.id,
      email: 'sub-policy2@cgiar.org',
      firstName: 'Pablo',
      subject: {
        assignments: [grant('ASSESSOR', 'policy_change')],
        programScope: [2],
        exclusions: [],
      },
    },
    {
      userId: a.users.admin.id,
      email: 'sub-admin@cgiar.org',
      firstName: 'Ada',
      subject: {
        assignments: [grant('ADMIN', null)],
        programScope: [],
        exclusions: [],
      },
    },
  );
  return a;
}

describe('Journey 4: three days before step 1 closes each assessor with unsigned results gets one email (FR-13)', () => {
  let a: AssessmentApp;
  const mails: EmailMessage[] = [];

  beforeAll(async () => {
    a = await reminderWorld();
    // The fake email client: the real one, as the step-close service holds it, with its send replaced.
    vi.spyOn(a.app.get(EmailClient), 'send').mockImplementation(
      (message: EmailMessage) => {
        mails.push(message);
        return Promise.resolve('queued');
      },
    );
  }, 30_000);

  afterAll(async () => {
    vi.restoreAllMocks();
    await a.app.close();
  });

  it('one minute before the Rome moment nothing is claimed or sent', async () => {
    const run = await a.stepClose.remind(BEFORE_MOMENT);

    expect(run.timelines).toEqual([]);
    expect(mails).toEqual([]);
    expect(a.stepCloseStore.reminderClaims).toEqual([]);
  });

  it('FR-13 Reminder: at 23:59 Rome three days before, A receives ONE email listing its two unsigned results, each linked; BUT none for B (all its results signed) nor the Admin', async () => {
    const run = await a.stepClose.remind(AT_MOMENT);

    expect(run.timelines).toEqual([
      {
        timelineId: 1,
        claimed: true,
        counts: { recipients: 1, queued: 1, disabled: 0, failed: 0 },
      },
    ]);
    expect(mails.map((m) => m.to)).toEqual(['sub-policy@cgiar.org']);
    const text = mails[0]!.text;
    expect([...text.matchAll(/^- (\d+)/gm)].map((m) => Number(m[1]))).toEqual([
      5001, 5002,
    ]);
    expect(text).toContain(`${APP_URL}/results/5001?timeline=1`);
    expect(text).toContain(`${APP_URL}/results/5002?timeline=1`);
    expect(mails[0]!.html).toContain(`${APP_URL}/results/5001?timeline=1`);
    expect(text).not.toContain('5003');
    expect(text).not.toContain('5004');
  });

  it('FR-13 AND IT MUST never send twice for the same timeline step: a later sweep sends nothing', async () => {
    const later = await a.stepClose.remind(new Date('2026-11-08T10:00:00Z'));

    expect(later.timelines).toEqual([]);
    expect(mails).toHaveLength(1);
    expect(a.stepCloseStore.reminderClaims).toHaveLength(1);
  });
});

describe('Journey 4b: with email turned off the reminder sends nothing, once (FR-13 AND IT MUST)', () => {
  let a: AssessmentApp;

  beforeAll(async () => {
    a = await reminderWorld();
  }, 30_000);

  afterAll(async () => {
    vi.restoreAllMocks();
    await a.app.close();
  });

  it('NOTIFICATION_EMAIL_ENABLED=false (the e2e env): the real client answers disabled, no request leaves the process, and a later sweep does not try again', async () => {
    const client = a.app.get(EmailClient);
    const send = vi.spyOn(client, 'send');
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    const run = await a.stepClose.remind(AT_MOMENT);
    const again = await a.stepClose.remind(new Date('2026-11-08T10:00:00Z'));

    expect(run.timelines).toEqual([
      {
        timelineId: 1,
        claimed: true,
        counts: { recipients: 1, queued: 0, disabled: 1, failed: 0 },
      },
    ]);
    expect(send).toHaveBeenCalledTimes(1);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(again.timelines).toEqual([]);
    expect(send).toHaveBeenCalledTimes(1);
  });
});
