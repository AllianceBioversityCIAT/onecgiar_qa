// @akili-spec changes/round-one-second-assessment (FR-2..FR-7, FR-10, NFR-1, NFR-3; design 6, 7)
import {
  bearer,
  buildAssessmentApp,
  type AssessmentApp,
} from './support/assessment-app.js';
import {
  ASSESSED,
  IN_STEP_1,
  addMembership,
  resultPath,
  seedTimeline,
} from './support/assessment-seed.js';
import {
  IN_LEAD_STEP,
  plantProgramResponse,
  seedRoundTwoWorld,
} from './support/round-two-fixture.js';
import { LogSpy } from './support/log-spy.js';
import { runRealLoad } from './support/real-load-writer.js';

// The second-assessment journeys over real HTTP, driven only through the routes
// (no end state is seeded): the flag, the first end by A, then B's validation or
// the admin's release. Each rule's branches live in
// `second-assessment-routes.e2e-spec.ts` and the unit specs.

const CORE = ASSESSED.slice(0, 3);
const GREEN = CORE.slice(0, 2);
const GREY = CORE[2]!;
const STEP_1_CLOSED = new Date('2026-11-21T10:00:00Z');
const A = () => bearer('sub-policy');
const B = () => bearer('sub-policy2');
const ADMIN = () => bearer('sub-admin');

describe('Second assessment journeys (e2e)', () => {
  let a: AssessmentApp;
  const spy = new LogSpy();

  const comment = (token: string, code: number, body: string) =>
    a.send('post', resultPath('/comments', code), {
      token,
      body: { fieldKey: GREY, body },
    });

  /** A marks the result, validates the green fields, comments on the grey one and finishes: the first end. */
  const firstEndByA = async (code: number) => {
    const released = a.world.releases.length;
    const flag = await a.send('put', resultPath('/further-assessment', code), {
      token: A(),
      body: { value: true },
    });
    expect(flag.status).toBe(200);
    const green = await a.send('put', resultPath('/validations', code), {
      token: A(),
      body: { validated: true, fieldKeys: GREEN },
    });
    expect(green.status).toBe(200);
    expect((await comment(A(), code, 'A remark')).status).toBe(201);
    const end = await a.send('post', resultPath('/finish', code), {
      token: A(),
    });
    expect(end.status).toBe(200);
    expect(end.body.data).toMatchObject({
      status: 'pending',
      firstAssessedBy: { id: a.users.policy.id },
    });
    expect(a.world.releases).toHaveLength(released);
    return end;
  };

  /** One result per entry of `resultIds`, each with the snapshot the real runner wrote (a comment copies a value from it); returns the result codes. */
  const start = async (
    resultIds: number[] = [1001],
    options?: Parameters<typeof buildAssessmentApp>[1],
  ) => {
    a = await buildAssessmentApp(IN_STEP_1, options);
    seedTimeline(a, CORE);
    const codes: number[] = [];
    for (const [i, resultId] of resultIds.entries()) {
      const real = await runRealLoad([
        { resultId, values: { 'general.title': 'Zebra-Moon-Title-7731' } },
      ]);
      const written = real.memberships[0]!;
      for (const snapshot of await real.snapshots.history(written.resultCode)) {
        await a.snapshots.put(snapshot);
      }
      addMembership(a, {
        id: i + 1,
        resultCode: written.resultCode,
        title: 'Zebra-Moon-Title-7731',
      });
      a.world.memberships.at(-1)!.snapshotSk = written.snapshotSk;
      codes.push(written.resultCode);
    }
    return codes;
  };

  afterEach(async () => {
    vi.restoreAllMocks();
    spy.detach();
    await a.app.close();
  });

  it('mark, A ends, B validates first: Returned by B, exactly one release row', async () => {
    const [code] = await start();
    await firstEndByA(code!);

    const res = await a.send('post', resultPath('/validate-first', code), {
      token: B(),
    });

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      status: 'returned',
      assessedBy: { id: a.users.policy2.id },
      firstAssessedBy: { id: a.users.policy.id },
    });
    expect(a.world.releases.map((r) => r.outcome)).toEqual(['not_qaed']);
    expect(a.world.audits.map((x) => x.action)).toEqual(
      expect.arrayContaining(['flag_set', 'first_end', 'validate_first']),
    );
  });

  it('mark, A ends, the admin releases with one assessment: A stays Assessed by, exactly one release row', async () => {
    const [code] = await start();
    await firstEndByA(code!);
    a.setClock(STEP_1_CLOSED);

    const res = await a.send('post', resultPath('/release-single', code), {
      token: ADMIN(),
    });

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      assessedBy: { id: a.users.policy.id },
      firstAssessedBy: { id: a.users.policy.id },
      furtherAssessment: false,
    });
    expect(a.world.releases).toHaveLength(1);
    const again = await a.send('post', resultPath('/release-single', code), {
      token: ADMIN(),
    });
    expect(again.status).toBe(409);
    expect(a.world.releases).toHaveLength(1);
  });

  it('FR-10: A and B comment in round 1, the result is returned and re-submitted: the Lead round-2 thread lists both authors', async () => {
    a = await buildAssessmentApp(IN_STEP_1);
    const built = await seedRoundTwoWorld(a, {
      core: CORE,
      changedFields: null,
      roundOneGreens: [],
    });
    // Round 1 is still open: lift the seeded end and hold the re-submission back, then drive round 1 over the routes.
    const roundTwo = a.world.memberships.pop()!;
    Object.assign(a.world.memberships[0]!, { ended: false, endReason: null });
    a.world.assessments[0]!.status = 'pending';
    a.setClock(IN_STEP_1);

    await firstEndByA(built.code);
    expect((await comment(B(), built.code, 'B remark')).status).toBe(201);
    const end = await a.send('post', resultPath('/finish', built.code), {
      token: B(),
    });
    expect(end.body.data.status).toBe('returned');

    // The program answers each comment; the result is re-submitted as round 2.
    a.world.comments.forEach((c, i) => {
      c.state = 'disagreed';
      plantProgramResponse(a, 1 + i, c.id, 'disagree', 'Not so', 22);
    });
    Object.assign(a.world.memberships[0]!, {
      ended: true,
      endReason: 'returned',
    });
    a.world.memberships.push(roundTwo);
    a.setClock(IN_LEAD_STEP);

    const view = await a.send('get', resultPath('', built.code), {
      token: bearer('sub-lead'),
    });

    expect(view.status).toBe(200);
    const field = view.body.data.sections
      .flatMap((s: { fields: Array<{ key: string }> }) => s.fields)
      .find((f: { key: string }) => f.key === GREY);
    // Each comment is shown by its own author's nickname (FR-10), the defaults of the world.
    const authors = field.thread.map(
      (t: { author: { id: number; nickname: string } }) => t.author,
    );
    expect(authors).toHaveLength(2);
    expect(authors).toEqual(
      expect.arrayContaining([
        { id: a.users.policy.id, nickname: 'Pia' },
        { id: a.users.policy2.id, nickname: 'Pablo' },
      ]),
    );
  });

  it('NFR-3: the new routes log no title, value, comment body, nickname or e-mail', async () => {
    const secrets = [
      'Zebra-Moon-Title-7731',
      'Quokka-Nick-9915',
      'Dingo-Nick-3308',
      'Tapir-Quartz-Body-4419',
      'sub-policy@cgiar.org',
      'sub-policy2@cgiar.org',
      'sub-admin@cgiar.org',
      'Okapi-First-1184',
      'Sorrel-Last-2297',
      'Gannet-First-5521',
      'Vetch-Last-6630',
      'Ibex-First-7743',
      'Plover-Last-8856',
    ];
    const [first, second] = await start([1001, 1002], {
      nicknames: { policy: secrets[1]!, policy2: secrets[2]! },
      names: {
        policy: { first: secrets[7]!, last: secrets[8]! },
        policy2: { first: secrets[9]!, last: secrets[10]! },
        admin: { first: secrets[11]!, last: secrets[12]! },
      },
    });
    spy.lines.length = 0;
    spy.attach();

    await firstEndByA(first!);
    const validated = await a.send('post', resultPath('/validate-first', first), {
      token: B(),
    });
    await firstEndByA(second!);
    const commented = await comment(B(), second!, secrets[3]!);
    a.setClock(STEP_1_CLOSED);
    const released = await a.send('post', resultPath('/release-single', second), {
      token: ADMIN(),
    });

    // The nickname is really in an answer: the check runs against a string in play.
    expect(JSON.stringify(validated.body)).toContain(secrets[2]);
    expect(released.status).toBe(200);
    expect(validated.status).toBe(200);
    expect(commented.status).toBe(201);
    expect(spy.lines.some((l) => l.includes('"event":"assessment"'))).toBe(true);
    const log = spy.lines.join('\n').toLowerCase();
    for (const secret of secrets) {
      expect(log).not.toContain(secret.toLowerCase());
    }
  });
});
