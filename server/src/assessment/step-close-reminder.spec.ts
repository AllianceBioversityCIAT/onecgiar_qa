// @akili-spec changes/round-one-shared-assessment
import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TimelineNotFoundError } from '../admin-config/admin-config.errors.js';
import { nowInRome, type RomeMinute } from '../admin-config/rome-date.js';
import {
  FakeFieldConfigEffective,
  InMemoryAssessmentWorld,
  InMemoryTimelineLoads,
  InMemoryWorklistStore,
  defaultFakeSteps,
  type FakeMembership,
} from '../../test/support/in-memory-assessment.js';
import {
  InMemoryStepCloseStore,
  InMemoryStepCloseUnitOfWork,
} from '../../test/support/in-memory-step-close.js';
import {
  EmailClient,
  type EmailMessage,
  type EmailOutcome,
} from '../notifications/email.client.js';
import {
  AuthorizationService,
  type AssignmentView,
} from '../users/authorization.service.js';
import type { CatalogService } from '../users/catalogs/catalog.service.js';
import type { AuthenticatedUser } from '../users/current-user.cache.js';
import type { ProgramExclusionView } from '../users/effective-scope.js';
import {
  buildReminderEmail,
  formatRomeMinute,
  reminderMoment,
  type ReminderResult,
} from './step-close-reminder.js';
import { StepCloseService } from './step-close.service.js';
import { WorklistService } from './worklist.service.js';

// The reminder before the step-1 close (T-10; design 7.4; FR-13; judgments W-2,
// W-3; premises P-12, P-13), on the in-memory assessment world: the moment on
// Rome date strings, who is emailed, what the email says, "off" and "once", and
// the differential test of P-12 (the recipients against the real worklist).
// Expected values are written out; the clock is the argument of `remind`.
//
// Step 1 of timeline 1 closes on 31 March 2026 at 23:59 Rome. The Rome clock
// changes on Sunday 29 March 2026 (CET to CEST), so the reminder moment, three
// calendar days back, is 28 March 23:59 CET = 22:59:00Z. Three days in UTC
// (72 h before 21:59:00Z) would be 21:59:00Z, an hour early.

const APP_URL = 'https://qa.example.org';
/** 23:58 Rome on 28 March (CET): one minute before the reminder moment. */
const BEFORE_MOMENT = new Date('2026-03-28T22:58:30Z');
/** 23:59 Rome on 28 March: the reminder moment. */
const AT_MOMENT = new Date('2026-03-28T22:59:00Z');
/** 00:00 Rome on 1 April: step 1 is closed. */
const AFTER_CLOSE = new Date('2026-03-31T22:00:07Z');

const asm = (
  roleCode: string,
  resultTypeKey: string | null,
  extra: Partial<AssignmentView> = {},
): AssignmentView => ({
  roleCode,
  roleIsActive: true,
  isActive: true,
  revokedAt: null,
  resultTypeKey,
  programId: null,
  ...extra,
});

/** One user of the fixture: the same facts feed the reminder's store and the worklist's `AuthenticatedUser`. */
interface Person {
  id: number;
  assignments: AssignmentView[];
  /** The roles of the user's `timeline_users` rows on timeline 1. */
  roles: string[];
  programScope?: number[];
  exclusions?: ProgramExclusionView[];
  isActive?: boolean;
  /** The `timeline_users` rows are removed. */
  removed?: boolean;
}

const emailOf = (id: number) => `user${id}@example.org`;

const authenticated = (person: Person): AuthenticatedUser =>
  ({
    id: person.id,
    email: emailOf(person.id),
    firstName: `First${person.id}`,
    lastName: 'Last',
    nickname: null,
    authSource: 'custom',
    isActive: person.isActive ?? true,
    assignments: person.assignments,
    programScope: person.programScope ?? [],
    exclusions: person.exclusions ?? [],
  }) as AuthenticatedUser;

function setup(
  options: {
    send?: (message: EmailMessage) => Promise<EmailOutcome>;
    appUrl?: string | null;
  } = {},
) {
  const world = new InMemoryAssessmentWorld();
  world.timelines.push({
    id: 1,
    name: 'Official',
    kind: 'official',
    steps: defaultFakeSteps(),
  });
  const store = new InMemoryStepCloseStore(world);
  const sent: EmailMessage[] = [];
  const send = vi.fn(async (message: EmailMessage): Promise<EmailOutcome> => {
    sent.push(message);
    return (await options.send?.(message)) ?? 'queued';
  });
  const dispatch = vi.fn(() =>
    Promise.resolve({ attempted: 0, sent: 0, refused: 0, stillPending: 0 }),
  );
  const instance = (
    emailClient: Pick<EmailClient, 'send'> = { send },
  ): StepCloseService =>
    new StepCloseService(
      store,
      new InMemoryStepCloseUnitOfWork(world),
      new FakeFieldConfigEffective(world),
      new InMemoryTimelineLoads(world),
      { dispatch },
      emailClient as EmailClient,
      { appUrl: options.appUrl === undefined ? APP_URL : options.appUrl },
    );

  let nextMembership = 1;
  /** An open round-1 membership (pending, round 1, not ended); `over` changes anything. */
  const result = (
    resultCode: number,
    over: Partial<FakeMembership> = {},
  ): FakeMembership => {
    const created: FakeMembership = {
      id: nextMembership++,
      timelineId: 1,
      resultCode,
      title: `Title ${resultCode}`,
      programId: 1,
      resultTypeKey: 'policy_change',
      ...over,
    };
    world.memberships.push(created);
    return created;
  };
  /** The step-1 assessment of a membership, optionally signed off by `userId`. */
  const assessment = (
    membershipId: number,
    over: { status?: 'pending' | 'returned'; signedBy?: number } = {},
  ) => {
    const id = 1000 + membershipId;
    world.assessments.push({
      id,
      membershipId,
      stepPosition: 1,
      status: over.status ?? 'pending',
    });
    if (over.signedBy !== undefined) {
      const at = new Date('2026-03-20T10:00:00Z');
      world.reviewers.push({
        assessmentId: id,
        userId: over.signedBy,
        asAdmin: false,
        firstAt: at,
        lastAt: at,
        lastChangeAt: null,
        signedAt: at,
      });
    }
    return id;
  };
  const person = (p: Person) => {
    for (const roleCode of p.roles) {
      world.timelineUsers.push({
        timelineId: 1,
        userId: p.id,
        roleCode,
        removed: p.removed,
      });
    }
    store.people.push({
      userId: p.id,
      email: emailOf(p.id),
      firstName: `First${p.id}`,
      isActive: p.isActive,
      subject: {
        assignments: p.assignments,
        programScope: p.programScope ?? [],
        exclusions: p.exclusions ?? [],
      },
    });
  };
  /** Who got an email and which result codes it lists (read from the text body). */
  const mails = () =>
    new Map(
      sent.map((message) => [
        message.to,
        [...message.text.matchAll(/^- (\d+)/gm)].map((m) => Number(m[1])),
      ]),
    );
  return { world, store, send, sent, instance, result, assessment, person, mails };
}

const assessorOf = (id: number, resultType = 'policy_change'): Person => ({
  id,
  assignments: [asm('ASSESSOR', resultType)],
  roles: ['ASSESSOR'],
});

beforeEach(() => {
  // The service logs one line per reminder; the tests that read it spy again.
  vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('the reminder moment (design 7.4, judgment W-2)', () => {
  it('is three calendar days back with the time unchanged: 14 Dec 23:59 gives 11 Dec 23:59', () => {
    expect(reminderMoment('2026-12-14T23:59' as RomeMinute)).toBe(
      '2026-12-11T23:59',
    );
  });

  it('keeps the wall-clock time across the spring clock change: 30 Mar 2027 23:59 gives 27 Mar 23:59 (72 h earlier is 22:59)', () => {
    const closes = '2027-03-30T23:59' as RomeMinute;
    expect(reminderMoment(closes)).toBe('2027-03-27T23:59');
    // What a 72-hour subtraction would answer, so the case proves the difference:
    // 23:59 CEST on 30 March is 21:59Z; 72 h earlier is 21:59Z on 27 March = 22:59 CET.
    const by72Hours = nowInRome(
      new Date(new Date('2027-03-30T21:59:00Z').getTime() - 72 * 3600_000),
    );
    expect(by72Hours).toBe('2027-03-27T22:59');
    expect(reminderMoment(closes)).not.toBe(by72Hours);
  });

  it('keeps the wall-clock time across the autumn clock change: 28 Oct 2026 23:59 gives 25 Oct 23:59', () => {
    expect(reminderMoment('2026-10-28T23:59' as RomeMinute)).toBe(
      '2026-10-25T23:59',
    );
  });

  it('crosses a month, a year and a leap day on the calendar', () => {
    expect(reminderMoment('2027-01-02T10:30' as RomeMinute)).toBe(
      '2026-12-30T10:30',
    );
    expect(reminderMoment('2028-03-02T00:00' as RomeMinute)).toBe(
      '2028-02-28T00:00',
    );
  });
});

describe('FR-13: one email per recipient, with the list and a link to each result', () => {
  it('A covers five results nobody signed off: one email at 11 Dec-equivalent, listing the five with a link each', async () => {
    const { instance, result, person, mails, sent, store } = setup();
    person(assessorOf(10));
    for (const code of [5001, 5002, 5003, 5004, 5005]) result(code);

    const out = await instance().remind(AT_MOMENT);

    expect(sent).toHaveLength(1);
    expect(mails().get(emailOf(10))).toEqual([5001, 5002, 5003, 5004, 5005]);
    const [message] = sent;
    expect(message!.to).toBe('user10@example.org');
    expect(message!.subject).toBe(
      'Step 1 of the QA assessment closes soon: 5 results not signed off',
    );
    for (const code of [5001, 5002, 5003, 5004, 5005]) {
      const link = `https://qa.example.org/results/${code}?timeline=1`;
      expect(message!.text).toContain(`- ${code} — Title ${code}: ${link}`);
      expect(message!.html).toContain(`href="${link}"`);
    }
    expect(message!.text).toContain(
      'closes on 31 Mar 2026, 23:59 (Rome time)',
    );
    expect(out.timelines).toEqual([
      {
        timelineId: 1,
        claimed: true,
        counts: { recipients: 1, queued: 1, disabled: 0, failed: 0 },
      },
    ]);
    expect(store.reminderClaims).toHaveLength(1);
  });

  it('sends one email per recipient, each with that person\'s own results', async () => {
    const { instance, result, person, mails } = setup();
    person(assessorOf(10, 'policy_change'));
    person(assessorOf(11, 'innovation_use'));
    result(5001, { resultTypeKey: 'policy_change' });
    result(5002, { resultTypeKey: 'innovation_use' });
    result(5003, { resultTypeKey: 'policy_change' });

    await instance().remind(AT_MOMENT);

    expect(mails().get(emailOf(10))).toEqual([5001, 5003]);
    expect(mails().get(emailOf(11))).toEqual([5002]);
    expect(mails().size).toBe(2);
  });

  it('a user with two roles on the timeline gets one email, not two', async () => {
    const { instance, result, person, send } = setup();
    person({
      id: 10,
      assignments: [asm('ASSESSOR', 'policy_change'), asm('TPB', null)],
      roles: ['ASSESSOR', 'TPB'],
    });
    result(5001);

    await instance().remind(AT_MOMENT);

    expect(send).toHaveBeenCalledTimes(1);
  });

  it('does not remind before the moment, one minute earlier on the Rome clock', async () => {
    const { instance, result, person, send, store } = setup();
    person(assessorOf(10));
    result(5001);

    const out = await instance().remind(BEFORE_MOMENT);

    expect(out.timelines).toEqual([]);
    expect(send).not.toHaveBeenCalled();
    expect(store.reminderClaims).toEqual([]);
  });

  it('does not remind once step 1 is closed (the close is the next sweep\'s work)', async () => {
    const { instance, result, person, send, store } = setup();
    person(assessorOf(10));
    result(5001);

    await instance().remind(AFTER_CLOSE);

    expect(send).not.toHaveBeenCalled();
    expect(store.reminderClaims).toEqual([]);
  });

  it('a timeline with no load has no reminder and no marker', async () => {
    const { instance, person, send, store } = setup();
    person(assessorOf(10));

    const out = await instance().remind(AT_MOMENT);

    expect(out.timelines).toEqual([]);
    expect(send).not.toHaveBeenCalled();
    expect(store.reminderClaims).toEqual([]);
  });

  it('catches up when the sweep is late: the next sweep at 29 March still sends, once', async () => {
    const { instance, result, person, send } = setup();
    person(assessorOf(10));
    result(5001);

    await instance().remind(new Date('2026-03-29T10:00:00Z'));
    await instance().remind(new Date('2026-03-29T10:01:00Z'));

    expect(send).toHaveBeenCalledTimes(1);
  });

  it('does not depend on the close marker: with none written, the reminder still goes out (T-5 forward pointer)', async () => {
    const { instance, result, person, send, store } = setup();
    person(assessorOf(10));
    result(5001);
    expect(store.markers).toEqual([]);

    await instance().remind(AT_MOMENT);

    expect(send).toHaveBeenCalledTimes(1);
    expect(store.markers).toEqual([]);
  });
});

describe('FR-13 BUT: who is not emailed', () => {
  it('an assessor whose covered results all have a sign-off gets nothing; the one with an open result still does', async () => {
    const { instance, result, assessment, person, mails } = setup();
    person(assessorOf(10, 'policy_change'));
    person(assessorOf(11, 'innovation_use'));
    // A's results: all signed off by someone (the sign-off of a colleague counts: "by anyone").
    for (const code of [5001, 5002]) {
      assessment(result(code, { resultTypeKey: 'policy_change' }).id, {
        signedBy: 99,
      });
    }
    result(6001, { resultTypeKey: 'innovation_use' });

    await instance().remind(AT_MOMENT);

    expect([...mails().keys()]).toEqual([emailOf(11)]);
  });

  it('lists only the results with no sign-off, not the signed ones', async () => {
    const { instance, result, assessment, person, mails } = setup();
    person(assessorOf(10));
    result(5001);
    assessment(result(5002).id, { signedBy: 99 });
    result(5003);

    await instance().remind(AT_MOMENT);

    expect(mails().get(emailOf(10))).toEqual([5001, 5003]);
  });

  it('a membership that is not an open round-1 result is not listed: ended, not finished, auto-validated, not in QA, round 2', async () => {
    const { instance, result, assessment, person, mails } = setup();
    person(assessorOf(10));
    result(5001);
    assessment(result(5002).id, { status: 'returned' });
    result(5003, { ended: true });
    result(5004, { roundOneUnfinishedAt: new Date('2026-03-20T00:00:00Z') });
    result(5005, { status: 'auto_validated' });
    result(5006, { status: 'not_in_qa' });
    result(5007, { round: 2 });

    await instance().remind(AT_MOMENT);

    expect(mails().get(emailOf(10))).toEqual([5001]);
  });

  it('ADMIN is excluded: an Admin who is not an assessor gets nothing, and one who is gets only their own assessor scope', async () => {
    const { instance, result, person, mails } = setup();
    // Assigned on the timeline as an assessor but holding only the ADMIN grant: no live Assessor grant.
    person({ id: 20, assignments: [asm('ADMIN', null)], roles: ['ASSESSOR'] });
    // An Admin that is also an assessor of one type: the Admin's read of everything is not a scope.
    person({
      id: 21,
      assignments: [asm('ADMIN', null), asm('ASSESSOR', 'innovation_use')],
      roles: ['ASSESSOR'],
    });
    result(5001, { resultTypeKey: 'policy_change' });
    result(5002, { resultTypeKey: 'innovation_use' });

    await instance().remind(AT_MOMENT);

    expect([...mails().keys()]).toEqual([emailOf(21)]);
    expect(mails().get(emailOf(21))).toEqual([5002]);
  });

  it.each([
    [
      'an inactive user',
      { ...assessorOf(10), isActive: false } satisfies Person,
    ],
    [
      'a removed timeline assignment',
      { ...assessorOf(10), removed: true } satisfies Person,
    ],
    [
      'a revoked grant',
      {
        ...assessorOf(10),
        assignments: [
          asm('ASSESSOR', 'policy_change', {
            isActive: false,
            revokedAt: new Date('2026-03-01T00:00:00Z'),
          }),
        ],
      } satisfies Person,
    ],
    [
      'a grant of another result type',
      assessorOf(10, 'innovation_use'),
    ],
    [
      'a program outside the scope',
      { ...assessorOf(10), programScope: [2, 3] } satisfies Person,
    ],
    [
      'an excluded program',
      {
        ...assessorOf(10),
        exclusions: [{ programId: 1, status: 'active' }],
      } satisfies Person,
    ],
    [
      'a role that is not an assessor of round 1 (TPB)',
      {
        id: 10,
        assignments: [asm('TPB', null)],
        roles: ['TPB'],
      } satisfies Person,
    ],
  ])('%s gets nothing', async (_label, who) => {
    const { instance, result, person, send } = setup();
    person(who);
    result(5001, { programId: 1, resultTypeKey: 'policy_change' });

    const out = await instance().remind(AT_MOMENT);

    expect(send).not.toHaveBeenCalled();
    // The marker is still written: nobody was due, and it must not be asked again.
    expect(out.timelines[0]?.claimed).toBe(true);
    expect(out.timelines[0]?.counts.recipients).toBe(0);
  });

  it('a Lead assessor covers step 1 as an Assessor on the type they lead (roleCovers)', async () => {
    const { instance, result, person, mails } = setup();
    person({
      id: 10,
      assignments: [asm('LEAD_ASSESSOR', 'policy_change')],
      roles: ['LEAD_ASSESSOR'],
    });
    result(5001, { resultTypeKey: 'policy_change' });
    result(5002, { resultTypeKey: 'innovation_use' });

    await instance().remind(AT_MOMENT);

    expect(mails().get(emailOf(10))).toEqual([5001]);
  });

  it('a user with no email address is skipped without a failure', async () => {
    const { instance, result, store, send, world } = setup();
    store.people.push({
      userId: 30,
      email: '  ',
      subject: {
        assignments: [asm('ASSESSOR', 'policy_change')],
        programScope: [],
        exclusions: [],
      },
    });
    world.timelineUsers.push({
      timelineId: 1,
      userId: 30,
      roleCode: 'ASSESSOR',
    });
    result(5001);

    await instance().remind(AT_MOMENT);

    expect(send).not.toHaveBeenCalled();
  });
});

describe('FR-13 AND IT MUST: nothing when email is off, and never twice', () => {
  const emailOff = () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    // The real client, switched off the way production switches it (`NOTIFICATION_EMAIL_ENABLED=false`).
    const client = new EmailClient(
      { apiUrl: 'https://mail.invalid', enabled: false },
      { apiKey: 'unused' },
    );
    return { client, fetchSpy };
  };
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('with email off nothing is sent, nothing is fetched, and the marker stays', async () => {
    const { client, fetchSpy } = emailOff();
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const { instance, result, person, store } = setup();
    person(assessorOf(10));
    result(5001);

    const out = await instance(client).remind(AT_MOMENT);

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(out.timelines[0]!.counts).toEqual({
      recipients: 1,
      queued: 0,
      disabled: 1,
      failed: 0,
    });
    expect(store.reminderClaims).toHaveLength(1);
  });

  it('turning email on later does not send the reminder that was skipped while off: it is once per timeline step', async () => {
    const { client } = emailOff();
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const { instance, result, person, send } = setup();
    person(assessorOf(10));
    result(5001);

    await instance(client).remind(AT_MOMENT);
    await instance().remind(new Date(AT_MOMENT.getTime() + 60_000));

    expect(send).not.toHaveBeenCalled();
  });

  it('a second run sends nothing', async () => {
    const { instance, result, person, send } = setup();
    person(assessorOf(10));
    result(5001);

    await instance().remind(AT_MOMENT);
    const second = await instance().remind(
      new Date(AT_MOMENT.getTime() + 60_000),
    );

    expect(send).toHaveBeenCalledTimes(1);
    expect(second.timelines).toEqual([]);
  });

  it('a failed send is counted and logged, and never retried by the next sweep', async () => {
    const lines: string[] = [];
    vi.spyOn(Logger.prototype, 'log').mockImplementation((line: unknown) => {
      lines.push(String(line));
    });
    const { instance, result, person, send } = setup({
      send: () => Promise.resolve('failed'),
    });
    person(assessorOf(10));
    person(assessorOf(11));
    result(5001);

    const first = await instance().remind(AT_MOMENT);
    await instance().remind(new Date(AT_MOMENT.getTime() + 60_000));

    expect(first.timelines[0]!.counts).toEqual({
      recipients: 2,
      queued: 0,
      disabled: 0,
      failed: 2,
    });
    // Both recipients were tried once; the second sweep tried nobody.
    expect(send).toHaveBeenCalledTimes(2);
    const line = lines.map((l) => JSON.parse(l) as Record<string, unknown>)[0];
    expect(line).toMatchObject({
      event: 'step_close_reminder',
      timeline: 1,
      recipients: 2,
      queued: 0,
      disabled: 0,
      failed: 2,
    });
  });

  it('a send that throws is counted failed and the other recipients still get theirs', async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    let calls = 0;
    const { instance, result, person, send } = setup({
      send: () => {
        calls += 1;
        return calls === 1
          ? Promise.reject(new Error('mail down'))
          : Promise.resolve('queued');
      },
    });
    person(assessorOf(10));
    person(assessorOf(11));
    result(5001);

    const out = await instance().remind(AT_MOMENT);

    expect(send).toHaveBeenCalledTimes(2);
    expect(out.timelines[0]!.counts).toEqual({
      recipients: 2,
      queued: 1,
      disabled: 0,
      failed: 1,
    });
  });

  it('the claim comes before the send: a marker write that fails sends nothing, and the next sweep sends once (a crash between send and marker cannot double)', async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { instance, result, person, send, store } = setup();
    person(assessorOf(10));
    result(5001);

    store.failClaim = true;
    const first = await instance().remind(AT_MOMENT);
    expect(first.timelines).toEqual([]);
    expect(send).not.toHaveBeenCalled();

    store.failClaim = false;
    await instance().remind(new Date(AT_MOMENT.getTime() + 60_000));
    await instance().remind(new Date(AT_MOMENT.getTime() + 120_000));

    expect(send).toHaveBeenCalledTimes(1);
  });

  it('a crash after the claim loses the reminder; it is never sent twice', async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const { instance, result, person, send, store } = setup();
    person(assessorOf(10));
    result(5001);
    const reading = vi
      .spyOn(store, 'findReminderAudience')
      .mockRejectedValueOnce(new Error('database gone'));

    await instance().remind(AT_MOMENT);
    await instance().remind(new Date(AT_MOMENT.getTime() + 60_000));

    expect(reading).toHaveBeenCalledTimes(1);
    expect(send).not.toHaveBeenCalled();
  });

  it('two instances racing on one timeline: the one that loses the claim sends nothing', async () => {
    const { instance, result, person, send, store } = setup();
    person(assessorOf(10));
    person(assessorOf(11));
    result(5001);

    const [a, b] = await Promise.all([
      instance().remind(AT_MOMENT),
      instance().remind(AT_MOMENT),
    ]);

    expect(send).toHaveBeenCalledTimes(2); // two recipients, once each
    expect(store.reminderClaims).toHaveLength(1);
    expect([
      ...a.timelines.map((t) => t.claimed),
      ...b.timelines.map((t) => t.claimed),
    ].sort((x, y) => Number(x) - Number(y))).toEqual([false, true]);
    // The loser read nobody.
    expect(store.audienceReads).toBe(1);
  });

  it('logs ids and counts only: no email address, name or title in any line', async () => {
    const lines: string[] = [];
    vi.spyOn(Logger.prototype, 'log').mockImplementation((line: unknown) => {
      lines.push(String(line));
    });
    const { instance, result, person } = setup();
    person(assessorOf(10));
    result(5001);

    await instance().remind(AT_MOMENT);

    expect(lines).toHaveLength(1);
    expect(lines[0]).not.toContain('example.org');
    expect(lines[0]).not.toContain('First10');
    expect(lines[0]).not.toContain('Title 5001');
  });
});

describe('P-12 differential: the recipients are the users the worklist puts in scope of an open round-1 result', () => {
  const PROGRAMS = [1, 2, 3].map((id) => ({
    id,
    code: `SP0${id}`,
    name: `Program ${id}`,
  }));
  const TYPES = [
    { key: 'policy_change', name: 'Policy change' },
    { key: 'innovation_use', name: 'Innovation use' },
    { key: 'capacity_sharing', name: 'Capacity sharing' },
  ];

  /** The worklist's own answer for a user: the open round-1 rows (status `pending`) of timeline 1, through the real `WorklistService`. */
  async function worklistCodes(
    world: InMemoryAssessmentWorld,
    who: Person,
  ): Promise<number[]> {
    const catalog = {
      listSciencePrograms: () => Promise.resolve(PROGRAMS),
      listResultTypes: () => Promise.resolve(TYPES),
    } as unknown as CatalogService;
    const service = new WorklistService(
      new InMemoryWorklistStore(world),
      new InMemoryTimelineLoads(world),
      catalog,
      new AuthorizationService(),
      () => new Date('2026-03-10T10:00:00Z'),
    );
    let page;
    try {
      page = await service.list(authenticated(who), 1, { limit: 100 });
    } catch (error) {
      // The worklist does not offer a timeline the user is not assigned to (a 404): an empty scope.
      if (error instanceof TimelineNotFoundError) return [];
      throw error;
    }
    return page.rows
      .filter((row) => row.round === 1 && row.status === 'pending')
      .map((row) => row.resultCode)
      .sort((a, b) => a - b);
  }

  it('matches the worklist user by user and result by result, over every access shape of the fixture', async () => {
    const { world, instance, result, assessment, person, mails } = setup();
    const people: Person[] = [
      // Plain assessor of one type in program 1.
      { ...assessorOf(1), programScope: [1] },
      // Every type ('*'), all programs but the excluded 2.
      {
        id: 2,
        assignments: [asm('ASSESSOR', '*')],
        roles: ['ASSESSOR'],
        exclusions: [{ programId: 2, status: 'active' }],
      },
      // A removed exclusion excludes nothing.
      {
        id: 3,
        assignments: [asm('ASSESSOR', 'innovation_use')],
        roles: ['ASSESSOR'],
        exclusions: [{ programId: 1, status: 'removed' }],
      },
      // A Lead covers step 1 as an Assessor on the types they lead.
      {
        id: 4,
        assignments: [asm('LEAD_ASSESSOR', 'policy_change')],
        roles: ['LEAD_ASSESSOR'],
      },
      // Assigned as Lead, an Assessor grant of another type adds no step-1 type.
      {
        id: 5,
        assignments: [asm('ASSESSOR', 'innovation_use')],
        roles: ['LEAD_ASSESSOR'],
      },
      // A grant with no timeline assignment is no scope: not assigned here.
      { id: 6, assignments: [asm('ASSESSOR', 'policy_change')], roles: [] },
      // Revoked grant.
      {
        id: 7,
        assignments: [
          asm('ASSESSOR', 'policy_change', {
            isActive: false,
            revokedAt: new Date('2026-03-01T00:00:00Z'),
          }),
        ],
        roles: ['ASSESSOR'],
      },
      // Removed timeline assignment.
      { ...assessorOf(8), removed: true },
      // A role whose catalog row is inactive.
      {
        id: 9,
        assignments: [asm('ASSESSOR', 'policy_change', { roleIsActive: false })],
        roles: ['ASSESSOR'],
      },
      // Two grants of different types on one role, program scope of two programs.
      {
        id: 10,
        assignments: [
          asm('ASSESSOR', 'policy_change'),
          asm('ASSESSOR', 'capacity_sharing'),
        ],
        roles: ['ASSESSOR'],
        programScope: [2, 3],
      },
      // TPB only: step 4, never round-1 work.
      { id: 11, assignments: [asm('TPB', null)], roles: ['TPB'] },
      // A scope that an exclusion empties.
      {
        id: 12,
        assignments: [asm('ASSESSOR', 'policy_change')],
        roles: ['ASSESSOR'],
        programScope: [3],
        exclusions: [{ programId: 3, status: 'active' }],
      },
    ];
    for (const p of people) person(p);

    // Results over types and programs; some signed off, some in other states.
    let code = 5000;
    for (const resultTypeKey of TYPES.map((t) => t.key)) {
      for (const programId of [1, 2, 3]) {
        code += 1;
        result(code, { resultTypeKey, programId });
        code += 1;
        // The second of each pair is signed off by a colleague.
        assessment(result(code, { resultTypeKey, programId }).id, {
          signedBy: 99,
        });
      }
    }
    result(9001, { programId: 1, round: 2 });
    result(9002, { programId: 1, status: 'auto_validated' });
    result(9003, { programId: 1, ended: true });

    await instance().remind(AT_MOMENT);
    const emailed = mails();

    // The worklist's own answer for every user of the fixture.
    const expected = new Map<string, number[]>();
    for (const p of people) {
      const codes = await worklistCodes(world, p);
      if (codes.length > 0) expected.set(emailOf(p.id), codes);
    }

    expect(emailed).toEqual(expected);
    // Written out too, so the two sides cannot both be wrong the same way unseen:
    // user 1 = policy_change in program 1 (unsigned: 5001); user 4 = policy_change in every program.
    expect([...emailed.keys()].sort()).toEqual(
      [1, 2, 3, 4, 10].map(emailOf).sort(),
    );
    expect(emailed.get(emailOf(1))).toEqual([5001]);
    expect(emailed.get(emailOf(4))).toEqual([5001, 5003, 5005]);
    // Sign-off makes a result drop off both lists: 5002 never appears.
    for (const codes of emailed.values()) expect(codes).not.toContain(5002);
  });
});

describe('the email', () => {
  const results = (n: number): ReminderResult[] =>
    Array.from({ length: n }, (_, i) => ({
      membershipId: i + 1,
      resultCode: 7000 + i,
      title: `Title ${7000 + i}`,
      resultTypeKey: 'policy_change',
      programId: 1,
    }));
  const base = {
    email: 'a@example.org',
    firstName: 'Ana',
    timelineId: 3,
    closesAt: '2026-12-14T23:59' as RomeMinute,
    appUrl: APP_URL,
  };

  it('greets by first name, says when step 1 closes, and names the count', () => {
    const message = buildReminderEmail({ ...base, results: results(1) });
    expect(message.to).toBe('a@example.org');
    expect(message.subject).toBe(
      'Step 1 of the QA assessment closes soon: 1 result not signed off',
    );
    expect(message.text).toContain('Hello Ana,');
    expect(message.text).toContain(
      'Step 1 of the QA assessment closes on 14 Dec 2026, 23:59 (Rome time). You cover 1 result that nobody has signed off yet.',
    );
  });

  it('escapes what comes from outside (a title with markup) in the HTML and keeps it plain in the text', () => {
    const message = buildReminderEmail({
      ...base,
      results: [
        {
          ...results(1)[0]!,
          title: '<script>alert("x")</script> & co',
        },
      ],
    });
    expect(message.html).not.toContain('<script>');
    expect(message.html).toContain(
      '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; co',
    );
    expect(message.text).toContain('<script>alert("x")</script> & co');
  });

  it('lists a result with no title by its code alone', () => {
    const message = buildReminderEmail({
      ...base,
      results: [{ ...results(1)[0]!, title: null }],
    });
    expect(message.text).toContain('- 7000: https://qa.example.org/results/7000?timeline=3');
  });

  it('without an app origin there is no link and no logo, only the list', () => {
    const message = buildReminderEmail({
      ...base,
      appUrl: null,
      results: results(2),
    });
    expect(message.text).toContain('- 7000 — Title 7000\n- 7001 — Title 7001');
    expect(message.text).not.toContain('http');
    expect(message.html).not.toContain('href=');
    expect(message.html).not.toContain('<img');
  });

  it('lists every result, each with its APP_URL link, however many there are (250 here)', () => {
    const message = buildReminderEmail({ ...base, results: results(250) });
    expect(message.subject).toContain('250 results');
    expect(message.text.match(/^- \d+/gm)).toHaveLength(250);
    expect(message.html.match(/<a href="/g)).toHaveLength(250);
    for (let i = 0; i < 250; i += 1) {
      const code = 7000 + i;
      const link = `https://qa.example.org/results/${code}?timeline=3`;
      expect(message.text).toContain(`- ${code} — Title ${code}: ${link}`);
      expect(message.html).toContain(`href="${link}"`);
    }
    expect(message.text).not.toContain('…and');
    expect(message.html).not.toContain('…and');
  });

  it('formats a Rome minute without applying any zone', () => {
    expect(formatRomeMinute('2027-03-30T23:59' as RomeMinute)).toBe(
      '30 Mar 2027, 23:59 (Rome time)',
    );
    expect(formatRomeMinute('2026-01-05T08:05' as RomeMinute)).toBe(
      '5 Jan 2026, 08:05 (Rome time)',
    );
  });
});
