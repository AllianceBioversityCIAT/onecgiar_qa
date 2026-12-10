// @akili-spec changes/round-one-shared-assessment
import { stepCloseConfig } from '../src/config/step-close.config.js';
import {
  bearer,
  buildAssessmentApp,
  type AssessmentApp,
} from './support/assessment-app.js';
import {
  ASSESSED,
  addMembership,
  resultPath,
  seedTimeline,
} from './support/assessment-seed.js';
import { runRealLoad } from './support/real-load-writer.js';
import { LogSpy } from './support/log-spy.js';
import { FIELD_A, FIELD_B, PLANTED, spSteps } from './support/sp-seed.js';

// The step-1 close over real HTTP (T-5; design 7.3; FR-6, FR-7, NFR-5): the
// assessors write through the routes during step 1, the close runs at the first
// minute after step 1 ends, and what each result reads afterwards is asked of the
// real worklist, the real assessment view and the real Science Program view.
// Guards, pipe, filter, envelope and OpenAPI are the real ones; the stores, the
// transaction and the clock are the in-memory world. Expected values are the FR-6
// table, written out.
//
// Step 1 runs 1 to 10 Nov 2026 and step 2 (programs) opens 11 Nov 00:00 Rome
// (CET, UTC+1), so the close runs at 2026-11-10T23:00:30Z.

const IN_STEP_1 = new Date('2026-11-05T10:00:00Z');
const AFTER_CLOSE = new Date('2026-11-10T23:00:30Z');
const policy = () => bearer('sub-policy');
const policy2 = () => bearer('sub-policy2');
const admin = () => bearer('sub-admin');

describe('the step-1 close (e2e)', () => {
  let a: AssessmentApp;
  // Result codes: R1 comments and all else reviewed, R2 all green, R3 never opened, R4 grey fields.
  // The real runner writes result code = result id + 4000 (so R1 is 5001 and R3 is 5003).
  const R1 = 5001;
  const R2 = 7102;
  const R3 = 5003;
  const R4 = 7104;

  beforeEach(async () => {
    a = await buildAssessmentApp(IN_STEP_1, {
      nicknames: { policy: PLANTED.nickname, policy2: PLANTED.nickname2 },
      names: { policy: { first: PLANTED.first, last: PLANTED.last } },
    });
    // No core field: nothing blocks a sign-off or a close, only the FR-6 table decides.
    seedTimeline(a, []);
    a.world.timelines[0]!.steps = spSteps();
    // R1 and R3 carry the snapshot the real loader wrote, so their views can be read.
    const real = await runRealLoad([
      {
        resultId: 1001,
        values: { [FIELD_A]: 'Value A', [FIELD_B]: 'Value B' },
      },
      { resultId: 1003, values: { [FIELD_A]: 'Value C' } },
    ]);
    for (const written of real.memberships) {
      for (const snapshot of await real.snapshots.history(written.resultCode)) {
        await a.snapshots.put(snapshot);
      }
    }
    const sk = (code: number) =>
      real.memberships.find((m) => m.resultCode === code)!.snapshotSk;
    addMembership(a, { id: 1, resultCode: R1, title: 'SECRET TITLE R1' });
    a.world.memberships.at(-1)!.snapshotSk = sk(R1);
    addMembership(a, { id: 2, resultCode: R2, title: 'SECRET TITLE R2' });
    addMembership(a, { id: 3, resultCode: R3, title: 'SECRET TITLE R3' });
    a.world.memberships.at(-1)!.snapshotSk = sk(R3);
    addMembership(a, { id: 4, resultCode: R4, title: 'SECRET TITLE R4' });

    // R1: A and B comment one field each and the other ten Assessed fields are green.
    await a
      .send('post', resultPath('/comments', R1), {
        token: policy(),
        body: { fieldKey: FIELD_A, body: 'Please add the evidence link' },
      })
      .expect(201);
    await a
      .send('post', resultPath('/comments', R1), {
        token: policy2(),
        body: { fieldKey: FIELD_B, body: 'The date looks wrong' },
      })
      .expect(201);
    await a
      .send('put', resultPath('/validations', R1), {
        token: policy(),
        body: { validated: true, fieldKeys: ASSESSED.slice(2) },
      })
      .expect(200);
    // R2: every Assessed field green, no comment.
    await a
      .send('put', resultPath('/validations', R2), {
        token: policy(),
        body: { validated: true, fieldKeys: ASSESSED },
      })
      .expect(200);
    // R3 is never opened. R4: opened, one field green, the rest grey and uncommented.
    await a
      .send('put', resultPath('/validations', R4), {
        token: policy(),
        body: { validated: true, fieldKeys: [FIELD_A] },
      })
      .expect(200);
  });

  afterEach(async () => {
    await a.app.close();
  });

  const statuses = async () => {
    const res = await a
      .send('get', '/timelines/1/worklist', { token: admin() })
      .expect(200);
    return Object.fromEntries(
      (res.body.data.rows as Array<{ resultCode: number; status: string }>).map(
        (row) => [row.resultCode, row.status],
      ),
    );
  };

  it('before the close every result reads pending, whatever its assessors did', async () => {
    expect(await statuses()).toEqual({
      [R1]: 'pending',
      [R2]: 'pending',
      [R3]: 'pending',
      [R4]: 'pending',
    });
  });

  it('after the close the results read Returned, Quality Assessed and Not finished, as the FR-6 table says', async () => {
    a.setClock(AFTER_CLOSE);

    const { timelines } = await a.stepClose.run(AFTER_CLOSE);

    expect(timelines).toHaveLength(1);
    expect(timelines[0]).toMatchObject({
      timelineId: 1,
      counts: {
        returned: 1,
        quality_assessed: 1,
        not_finished: 2,
        skipped: 0,
        failed: 0,
      },
      marker: 'recorded',
    });
    // Step 2 has started, so the returned one reads "Returned to program" (F-034).
    expect(await statuses()).toEqual({
      [R1]: 'returned_to_program',
      [R2]: 'quality_assessed',
      [R3]: 'not_finished',
      [R4]: 'not_finished',
    });
    // Exactly the releases the table asks for: not_qaed for R1, qaed for R2, none for the two not finished.
    expect(
      a.world.releases
        .map((r) => [r.timelineResultId, r.outcome] as const)
        .sort((x, y) => x[0] - y[0]),
    ).toEqual([
      [1, 'not_qaed'],
      [2, 'qaed'],
    ]);
    // R1's gaps are none; R4's are the eleven fields nobody reviewed; R3 (never opened) lists every Assessed field.
    expect(
      a.world.memberships.map((m) => [m.id, m.roundOneUnreviewedKeys]),
    ).toEqual([
      [1, []],
      [2, []],
      [3, ASSESSED],
      [4, ASSESSED.slice(1)],
    ]);
  });

  it('shows an Admin the not-finished result and the system as the one that ended the others', async () => {
    a.setClock(AFTER_CLOSE);
    await a.stepClose.run(AFTER_CLOSE);

    const neverOpened = await a
      .send('get', resultPath('', R3), { token: admin() })
      .expect(200);
    expect(neverOpened.body.data.header.status).toBe('not_finished');
    // The assessments the system ended record no person.
    const ended = a.world.assessments.filter((x) => x.status !== 'pending');
    expect(
      ended.map((x) => [x.membershipId, x.finishedBy, x.endedBySystem]),
    ).toEqual([
      [1, null, true],
      [2, null, true],
    ]);
    // Nothing was created for the never-opened result.
    expect(a.world.assessments.some((x) => x.membershipId === 3)).toBe(false);
  });

  it('makes R1 comments visible to the program, all of them, without any assessor identity', async () => {
    a.setClock(AFTER_CLOSE);
    await a.stepClose.run(AFTER_CLOSE);
    const token = await a.spLogin();

    const list = await a.spSend('get', '/sp/timelines/1/results', token);
    expect(list.status).toBe(200);
    const row = (
      list.body.data.rows as Array<{
        resultCode: number;
        comments: number;
        status: string;
      }>
    ).find((x) => x.resultCode === R1)!;
    expect(row).toMatchObject({ comments: 2, status: 'returned_to_program' });
    // Results that were not finished read Pending to the program, never the internal state (design 7.6).
    const rows = list.body.data.rows as Array<{
      resultCode: number;
      status: string;
    }>;
    expect(rows.find((x) => x.resultCode === R3)!.status).toBe('pending');
    expect(rows.find((x) => x.resultCode === R4)!.status).toBe('pending');

    const detail = await a.spSend(
      'get',
      `/sp/timelines/1/results/${R1}`,
      token,
    );
    expect(detail.status).toBe(200);
    expect(JSON.stringify(detail.body)).toContain(
      'Please add the evidence link',
    );
    expect(JSON.stringify(detail.body)).toContain('The date looks wrong');
    for (const planted of Object.values(PLANTED)) {
      expect(JSON.stringify(list.body)).not.toContain(planted);
      expect(JSON.stringify(detail.body)).not.toContain(planted);
    }
  });

  it('a second sweep changes nothing: each result ended once, one release per assessment (NFR-2)', async () => {
    a.setClock(AFTER_CLOSE);
    await a.stepClose.run(AFTER_CLOSE);
    const releases = a.world.releases.map((r) => ({ ...r }));

    const later = new Date('2026-11-10T23:05:00Z');
    a.setClock(later);
    const again = await a.stepClose.run(later);

    // The two not-finished results are marked and so are no longer open; the two ended are not open either.
    expect(again.timelines).toEqual([]);
    expect(a.world.endUpdatesMatched).toBe(2);
    expect(a.world.releases).toEqual(releases);
    expect(a.stepCloseStore.markers).toHaveLength(1);
  });

  it('logs ONE step_close line for the timeline, with counts only: no title, nickname, name or comment text (NFR-5)', async () => {
    const spy = new LogSpy();
    spy.attach();
    try {
      a.setClock(AFTER_CLOSE);
      await a.stepClose.run(AFTER_CLOSE);
    } finally {
      spy.detach();
    }

    const lines = spy.lines.filter((l) => l.includes('"event":"step_close"'));
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0]!)).toEqual({
      event: 'step_close',
      timeline: 1,
      returned: 1,
      quality_assessed: 1,
      not_finished: 2,
      skipped: 0,
      failed: 0,
      marker: 'recorded',
      duration_ms: expect.any(Number),
    });
    const everything = spy.lines.join('\n');
    for (const secret of [
      'SECRET TITLE',
      'Please add the evidence link',
      ...Object.values(PLANTED),
    ]) {
      expect(everything).not.toContain(secret);
    }
  });

  it('keeps the timer off in the e2e env: a test calls run(now) itself', () => {
    expect(a.app.get(stepCloseConfig.KEY, { strict: false })).toEqual({
      sweepIntervalMs: 0,
    });
  });
});
