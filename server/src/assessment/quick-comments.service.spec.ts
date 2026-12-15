// @akili-spec assessment/step-1-assessment
import { describe, expect, it } from 'vitest';
import type { AssignmentView } from '../users/authorization.service.js';
import type { AuthenticatedUser } from '../users/current-user.cache.js';
import {
  InMemoryAssessmentStore,
  InMemoryAssessmentUnitOfWork,
  InMemoryAssessmentWorld,
} from '../../test/support/in-memory-assessment.js';
import { QuickCommentsService } from './quick-comments.service.js';

// Quick comments shared by role (T-11; FR-12, FR-21; design 6, 7.7). Expected
// values are written out: the sha-256 below is that of the trimmed text,
// computed outside the code under test.

const SHA_EVIDENCE =
  '92bfd21568107f2bc74f3637703dd8cd052536c35d4bb3ee11ecec4504c69a4b';

const grant = (roleCode: string, live = true): AssignmentView => ({
  roleCode,
  roleIsActive: true,
  isActive: true,
  revokedAt: live ? null : new Date('2026-01-01T00:00:00Z'),
  resultTypeKey: null,
  programId: null,
});
const userOf = (id: number, assignments: AssignmentView[]) =>
  ({
    id,
    email: `user${id}@example.org`,
    firstName: 'First',
    lastName: 'Last',
    nickname: `User${id}`,
    authSource: 'custom',
    isActive: true,
    assignments,
    programScope: [],
    exclusions: [],
  }) as AuthenticatedUser;

const assessorA = () => userOf(10, [grant('ASSESSOR')]);
const assessorB = () => userOf(11, [grant('ASSESSOR')]);
const tpb = () => userOf(12, [grant('TPB')]);

function setup(now = new Date('2026-11-13T10:00:00.500Z')) {
  const world = new InMemoryAssessmentWorld();
  const clock = { at: now, calls: 0 };
  const service = new QuickCommentsService(
    new InMemoryAssessmentStore(world),
    new InMemoryAssessmentUnitOfWork(world),
    () => {
      clock.calls += 1;
      return clock.at;
    },
  );
  return { world, service, clock };
}

/** The saved entries of a list: the fixed list of the old platform has negative ids (F-006). */
const savedOnly = <T extends { id: number }>(list: T[]): T[] =>
  list.filter((q) => q.id > 0);

async function refusal(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    const http = error as {
      getStatus?: () => number;
      getResponse?: () => unknown;
    };
    return { status: http.getStatus?.(), body: http.getResponse?.() };
  }
  throw new Error('expected a refusal');
}

describe('FR-12: shared by role', () => {
  it('assessor A saves a text, assessor B sees it in the ASSESSOR list, and a TPB user must NOT', async () => {
    const { service } = setup();

    const saved = await service.save(
      assessorA(),
      'ASSESSOR',
      'Please add the evidence link',
      'req-1',
    );
    const seenByB = await service.list(assessorB(), 'ASSESSOR');

    expect(saved.created).toBe(true);
    expect(savedOnly(seenByB)).toEqual([
      {
        id: saved.comment.id,
        body: 'Please add the evidence link',
        createdAt: '2026-11-13T10:00:00.000Z',
        // B did not save it: not editable for B.
        editable: false,
      },
    ]);
    expect(await refusal(service.list(tpb(), 'ASSESSOR'))).toMatchObject({
      status: 403,
      body: { code: 'AUTH_PERMISSION_DENIED' },
    });
    // The TPB user reads their own role's list, which has no saved text.
    expect(savedOnly(await service.list(tpb(), 'TPB'))).toEqual([]);
  });

  it('a TPB user cannot save into the ASSESSOR list either, and nothing is stored', async () => {
    const { world, service } = setup();
    expect(
      await refusal(service.save(tpb(), 'ASSESSOR', 'A text', 'req-1')),
    ).toMatchObject({ status: 403, body: { code: 'AUTH_PERMISSION_DENIED' } });
    expect(world.quickComments).toEqual([]);
    expect(world.audits).toEqual([]);
  });

  it('a revoked grant, a user with no grant and a role that is not a reviewer role are all refused', async () => {
    const { service } = setup();
    expect(
      await refusal(
        service.list(userOf(20, [grant('ASSESSOR', false)]), 'ASSESSOR'),
      ),
    ).toMatchObject({ status: 403 });
    expect(
      await refusal(service.list(userOf(21, []), 'ASSESSOR')),
    ).toMatchObject({
      status: 403,
    });
    expect(
      await refusal(service.list(userOf(22, [grant('ADMIN')]), 'ADMIN')),
    ).toMatchObject({ status: 403 });
    expect(
      await refusal(
        service.list(userOf(22, [grant('ADMIN', false)]), 'ASSESSOR'),
      ),
    ).toMatchObject({ status: 403 });
  });

  it('F-036: a Lead assessor reads and saves the ASSESSOR list (works step 1) and keeps its own list', async () => {
    const { clock, service } = setup(new Date('2026-11-13T10:00:00Z'));
    const lead = userOf(30, [grant('LEAD_ASSESSOR')]);
    await service.save(assessorA(), 'ASSESSOR', 'From an assessor', 'req-l1');
    clock.at = new Date('2026-11-13T10:05:00Z');
    await service.save(lead, 'ASSESSOR', 'From the lead in step 1', 'req-l2');
    expect(
      savedOnly(await service.list(lead, 'ASSESSOR')).map((q) => q.body),
    ).toEqual(['From the lead in step 1', 'From an assessor']);
    expect(savedOnly(await service.list(lead, 'LEAD_ASSESSOR'))).toEqual([]);
    // An Assessor never reads the Lead's list.
    expect(
      await refusal(service.list(assessorA(), 'LEAD_ASSESSOR')),
    ).toMatchObject({ status: 403 });
  });

  it('a live ADMIN reads and saves the list of the reviewer role it acts as (admin/acts-as-reviewer)', async () => {
    const { world, service } = setup();
    const admin = userOf(22, [grant('ADMIN')]);
    await service.save(admin, 'LEAD_ASSESSOR', 'From the admin', 'req-a');
    expect(
      savedOnly(await service.list(admin, 'LEAD_ASSESSOR')).map((q) => q.body),
    ).toEqual(['From the admin']);
    expect(world.quickComments).toHaveLength(1);
  });

  it('lists newest first', async () => {
    const { clock, service } = setup(new Date('2026-11-13T10:00:00Z'));
    await service.save(assessorA(), 'ASSESSOR', 'First text', 'r1');
    clock.at = new Date('2026-11-13T10:05:00Z');
    await service.save(assessorB(), 'ASSESSOR', 'Second text', 'r2');
    clock.at = new Date('2026-11-13T10:10:00Z');
    await service.save(assessorA(), 'ASSESSOR', 'Third text', 'r3');
    expect(
      savedOnly(await service.list(assessorA(), 'ASSESSOR')).map((q) => q.body),
    ).toEqual(['Third text', 'Second text', 'First text']);
  });
});

describe('FR-12: the same text twice keeps one entry', () => {
  it('a second save of the same trimmed text returns the existing row, created false, and writes no second audit row', async () => {
    const { world, service } = setup();
    const first = await service.save(
      assessorA(),
      'ASSESSOR',
      'Please add the evidence link',
      'req-1',
    );
    const second = await service.save(
      assessorB(),
      'ASSESSOR',
      '   Please add the evidence link  ',
      'req-2',
    );

    expect(first.created).toBe(true);
    // Same entry; only `editable` differs, it is per caller (B did not save it).
    expect(second).toEqual({
      comment: { ...first.comment, editable: false },
      created: false,
    });
    expect(world.quickComments).toHaveLength(1);
    expect(world.quickComments[0]).toMatchObject({
      roleCode: 'ASSESSOR',
      body: 'Please add the evidence link',
      bodyHash: SHA_EVIDENCE,
      createdBy: 10,
    });
    expect(world.audits).toHaveLength(1);
  });

  it('is case-sensitive, and the same text under two roles is two rows', async () => {
    const { world, service } = setup();
    const both = userOf(30, [grant('ASSESSOR'), grant('TPB')]);
    await service.save(both, 'ASSESSOR', 'Same text', 'r1');
    await service.save(both, 'ASSESSOR', 'same text', 'r2');
    await service.save(both, 'TPB', 'Same text', 'r3');
    expect(world.quickComments.map((q) => [q.roleCode, q.body])).toEqual([
      ['ASSESSOR', 'Same text'],
      ['ASSESSOR', 'same text'],
      ['TPB', 'Same text'],
    ]);
  });
});

describe('FR-21: the audit of a quick-comment save', () => {
  it('writes one row per saved text: actor, action, request id, no assessment, no comment id, and never the text', async () => {
    const { world, service } = setup();
    await service.save(assessorA(), 'ASSESSOR', 'A text to reuse', 'req-77');
    expect(world.audits).toEqual([
      {
        assessmentId: null,
        actorId: 10,
        action: 'quick_comment_save',
        fieldKeys: null,
        commentId: null,
        requestId: 'req-77',
        at: new Date('2026-11-13T10:00:00.500Z'),
      },
    ]);
    expect(JSON.stringify(world.audits)).not.toContain('A text to reuse');
  });

  it('reads the clock once per save and stores the whole second', async () => {
    const { world, service, clock } = setup();
    const saved = await service.save(assessorA(), 'ASSESSOR', 'A text', 'r1');
    expect(clock.calls).toBe(1);
    expect(saved.comment.createdAt).toBe('2026-11-13T10:00:00.000Z');
    expect(world.quickComments[0]!.createdAt).toEqual(
      new Date('2026-11-13T10:00:00.000Z'),
    );
  });
});

describe('F-006: the fixed quick comments of the old QA platform', () => {
  // Expected texts copied from the old platform's
  // QA/server/sql/2025/QA_PROCCES_2025/9.QUICK_COMMENTS.txt, not from the code.
  const OLD_ASSESSOR = [
    'One of the links is not working - [link]',
    'Check typo - [specify]',
    'Please spell out acronyms',
    'Please include updated reference link',
    'Please provide reason or justification',
    'Please provide publicly available evidence',
    'Please provide quantitative information',
    'This information/link to evidence is required',
    'Policy recommendations by CGIAR are not to be considered as Policy change, but could be reported as Innovation use',
    'It is/is not part of Web of Science (WOS) core collection',
    'It is/is not an open access journal article',
    'Please provide evidence for the Impact Area score 2',
    'Please make the title more informative and add the following aspects (select): “what it is”, “what it does”, “for what/whom” and “from/by whom”. Suggested title: (specify)',
    'The description is not clear enough to a non-specialist audience, please specify/clarify...',
  ];
  const OLD_TPB = [
    'The already reported data is correct - nothing to change',
    'Please implement the changes suggested by the assessor',
  ];

  it('an empty database still serves the old list: 14 texts to ASSESSOR and LEAD_ASSESSOR, 2 to TPB, none to PPU', async () => {
    const { world, service } = setup();
    const bodies = async (user: AuthenticatedUser, role: string) =>
      (await service.list(user, role)).map((q) => q.body);

    expect(await bodies(assessorA(), 'ASSESSOR')).toEqual(OLD_ASSESSOR);
    expect(
      await bodies(userOf(40, [grant('LEAD_ASSESSOR')]), 'LEAD_ASSESSOR'),
    ).toEqual(OLD_ASSESSOR);
    expect(await bodies(tpb(), 'TPB')).toEqual(OLD_TPB);
    expect(await bodies(userOf(41, [grant('PPU')]), 'PPU')).toEqual([]);
    // Nothing was written to serve them.
    expect(world.quickComments).toEqual([]);
    expect(world.audits).toEqual([]);
  });

  it('fixed entries have unique negative ids and a fixed date, and the role check still applies', async () => {
    const { service } = setup();
    const list = await service.list(assessorA(), 'ASSESSOR');
    const ids = list.map((q) => q.id);
    expect(ids.every((id) => id < 0)).toBe(true);
    expect(new Set(ids).size).toBe(ids.length);
    expect(list[0]).toEqual({
      id: -1,
      body: 'One of the links is not working - [link]',
      createdAt: '2021-10-27T00:00:00.000Z',
      editable: false,
    });
    expect(list.every((q) => q.editable === false)).toBe(true);
    expect(await refusal(service.list(tpb(), 'ASSESSOR'))).toMatchObject({
      status: 403,
    });
  });

  it('saved texts come first, newest first, then the fixed list', async () => {
    const { service } = setup();
    await service.save(assessorA(), 'ASSESSOR', 'A team text', 'r1');
    const bodies = (await service.list(assessorB(), 'ASSESSOR')).map(
      (q) => q.body,
    );
    expect(bodies).toEqual(['A team text', ...OLD_ASSESSOR]);
  });

  it('saving a fixed text answers the fixed entry, created false, and writes nothing', async () => {
    const { world, service } = setup();
    const again = await service.save(
      assessorA(),
      'ASSESSOR',
      '  Please spell out acronyms ',
      'r1',
    );
    expect(again).toEqual({
      comment: {
        id: -3,
        body: 'Please spell out acronyms',
        createdAt: '2021-10-27T00:00:00.000Z',
        editable: false,
      },
      created: false,
    });
    expect(world.quickComments).toEqual([]);
    expect(world.audits).toEqual([]);
    // The same text is a fixed one only for its role: the TPB saves it as a new text.
    const forTpb = await service.save(
      tpb(),
      'TPB',
      'Please spell out acronyms',
      'r2',
    );
    expect(forTpb.created).toBe(true);
  });
});

describe('F-006: edit and delete of a saved quick comment', () => {
  const saveAs = async (
    service: QuickCommentsService,
    user: AuthenticatedUser,
    text: string,
    role = 'ASSESSOR',
  ) => (await service.save(user, role, text, 'seed')).comment;

  it('the list marks as editable only what the caller saved; fixed texts never', async () => {
    const { service } = setup();
    await saveAs(service, assessorA(), 'Mine');
    await saveAs(service, assessorB(), 'Theirs');
    const forA = await service.list(assessorA(), 'ASSESSOR');
    expect(
      savedOnly(forA)
        .map((q) => [q.body, q.editable])
        .sort((x, y) => String(x[0]).localeCompare(String(y[0]))),
    ).toEqual([
      ['Mine', true],
      ['Theirs', false],
    ]);
    expect(forA.filter((q) => q.id < 0).every((q) => !q.editable)).toBe(true);
  });

  it('a POST of a text someone else saved answers it as not editable; of the caller own, as editable', async () => {
    const { service } = setup();
    const first = await service.save(assessorA(), 'ASSESSOR', 'Shared', 'r1');
    expect(first.comment.editable).toBe(true);
    const again = await service.save(assessorB(), 'ASSESSOR', 'Shared', 'r2');
    expect(again.created).toBe(false);
    expect(again.comment.editable).toBe(false);
  });

  describe('edit', () => {
    it('the owner changes the text: same id, same place, new trimmed text and its sha-256; others see it; no audit row', async () => {
      const { world, service, clock } = setup(new Date('2026-11-13T10:00:00Z'));
      const mine = await saveAs(service, assessorA(), 'Old text');
      clock.at = new Date('2026-11-13T12:00:00Z');
      const edited = await service.edit(
        assessorA(),
        mine.id,
        '  Please add the evidence link  ',
        'req-e1',
      );
      expect(edited).toEqual({
        id: mine.id,
        body: 'Please add the evidence link',
        createdAt: '2026-11-13T10:00:00.000Z',
        editable: true,
      });
      expect(world.quickComments).toHaveLength(1);
      expect(world.quickComments[0]).toMatchObject({
        id: mine.id,
        body: 'Please add the evidence link',
        bodyHash: SHA_EVIDENCE,
        createdBy: 10,
      });
      expect(
        savedOnly(await service.list(assessorB(), 'ASSESSOR')).map(
          (q) => q.body,
        ),
      ).toEqual(['Please add the evidence link']);
      // Only the save wrote an audit row (the audit enum has no edit value yet).
      expect(world.audits.map((a) => a.action)).toEqual(['quick_comment_save']);
    });

    it('another user of the role gets 403 ASSESSMENT_QUICK_COMMENT_NOT_OWNER and nothing changes', async () => {
      const { world, service } = setup();
      const mine = await saveAs(service, assessorA(), 'Mine');
      expect(
        await refusal(service.edit(assessorB(), mine.id, 'Hijacked', 'r')),
      ).toMatchObject({
        status: 403,
        body: { code: 'ASSESSMENT_QUICK_COMMENT_NOT_OWNER' },
      });
      expect(world.quickComments[0]!.body).toBe('Mine');
    });

    it('a QA Admin has no special right over a text it did not save (own-only)', async () => {
      const { world, service } = setup();
      const mine = await saveAs(service, assessorA(), 'Mine');
      expect(
        await refusal(
          service.edit(userOf(22, [grant('ADMIN')]), mine.id, 'Edited', 'r'),
        ),
      ).toMatchObject({
        status: 403,
        body: { code: 'ASSESSMENT_QUICK_COMMENT_NOT_OWNER' },
      });
      // An Admin edits what it saved itself.
      const own = await saveAs(
        service,
        userOf(22, [grant('ADMIN')]),
        'Admin text',
        'LEAD_ASSESSOR',
      );
      const edited = await service.edit(
        userOf(22, [grant('ADMIN')]),
        own.id,
        'Admin text v2',
        'r',
      );
      expect(edited.body).toBe('Admin text v2');
      expect(world.quickComments.map((q) => q.body)).toEqual([
        'Mine',
        'Admin text v2',
      ]);
    });

    it('a user with no live grant of the row role gets the 403 of the list, and learns nothing', async () => {
      const { world, service } = setup();
      const mine = await saveAs(service, assessorA(), 'Mine');
      for (const outsider of [
        tpb(),
        userOf(50, []),
        userOf(51, [grant('ASSESSOR', false)]),
      ]) {
        expect(
          await refusal(service.edit(outsider, mine.id, 'X', 'r')),
        ).toMatchObject({
          status: 403,
          body: { code: 'AUTH_PERMISSION_DENIED' },
        });
      }
      expect(world.quickComments[0]!.body).toBe('Mine');
    });

    it('a fixed text (negative id) is refused with 409 ASSESSMENT_QUICK_COMMENT_FIXED, whoever asks', async () => {
      const { world, service } = setup();
      for (const caller of [assessorA(), userOf(22, [grant('ADMIN')])]) {
        expect(
          await refusal(service.edit(caller, -3, 'Changed', 'r')),
        ).toMatchObject({
          status: 409,
          body: { code: 'ASSESSMENT_QUICK_COMMENT_FIXED' },
        });
      }
      expect(world.quickComments).toEqual([]);
    });

    it('an id that is not there is 404 ASSESSMENT_QUICK_COMMENT_NOT_FOUND', async () => {
      const { service } = setup();
      expect(
        await refusal(service.edit(assessorA(), 424242, 'Text', 'r')),
      ).toMatchObject({
        status: 404,
        body: { code: 'ASSESSMENT_QUICK_COMMENT_NOT_FOUND' },
      });
    });

    it('a text equal to another saved entry of the role is 409 DUPLICATE and nothing changes', async () => {
      const { world, service } = setup();
      const mine = await saveAs(service, assessorA(), 'Mine');
      await saveAs(service, assessorB(), 'Taken');
      expect(
        await refusal(service.edit(assessorA(), mine.id, ' Taken ', 'r')),
      ).toMatchObject({
        status: 409,
        body: { code: 'ASSESSMENT_QUICK_COMMENT_DUPLICATE' },
      });
      expect(world.quickComments.map((q) => q.body)).toEqual(['Mine', 'Taken']);
    });

    it('a text equal to a fixed text of the role is 409 DUPLICATE too', async () => {
      const { service } = setup();
      const mine = await saveAs(service, assessorA(), 'Mine');
      expect(
        await refusal(
          service.edit(assessorA(), mine.id, 'Please spell out acronyms', 'r'),
        ),
      ).toMatchObject({
        status: 409,
        body: { code: 'ASSESSMENT_QUICK_COMMENT_DUPLICATE' },
      });
    });

    it('the same text as now is a no-op: the entry comes back and nothing is written', async () => {
      const { world, service } = setup();
      const mine = await saveAs(service, assessorA(), 'Mine');
      world.writeLog.length = 0;
      expect(await service.edit(assessorA(), mine.id, ' Mine ', 'r')).toEqual(
        mine,
      );
      expect(world.writeLog).not.toContain('updateQuickComment');
    });

    it('the same text under another role is not a duplicate', async () => {
      const { service } = setup();
      const both = userOf(30, [grant('ASSESSOR'), grant('TPB')]);
      const forTpb = await saveAs(service, both, 'Shared words', 'TPB');
      await saveAs(service, both, 'Other words', 'ASSESSOR');
      const edited = await service.edit(both, forTpb.id, 'Other words', 'r');
      expect(edited.body).toBe('Other words');
    });

    it('a Lead assessor edits a text it saved into the ASSESSOR list (F-036)', async () => {
      const { service } = setup();
      const lead = userOf(30, [grant('LEAD_ASSESSOR')]);
      const mine = await saveAs(service, lead, 'Lead text');
      expect((await service.edit(lead, mine.id, 'Lead text 2', 'r')).body).toBe(
        'Lead text 2',
      );
    });
  });

  describe('delete', () => {
    it('the owner deletes: the row is gone for everyone and the answer is its id', async () => {
      const { world, service } = setup();
      const mine = await saveAs(service, assessorA(), 'Mine');
      await saveAs(service, assessorB(), 'Theirs');
      expect(await service.remove(assessorA(), mine.id, 'req-d1')).toEqual({
        id: mine.id,
      });
      expect(world.quickComments.map((q) => q.body)).toEqual(['Theirs']);
      expect(
        savedOnly(await service.list(assessorB(), 'ASSESSOR')).map(
          (q) => q.body,
        ),
      ).toEqual(['Theirs']);
    });

    it('a second delete of the same id is 404 and deletes nothing else', async () => {
      const { world, service } = setup();
      const mine = await saveAs(service, assessorA(), 'Mine');
      await saveAs(service, assessorA(), 'Keep me');
      await service.remove(assessorA(), mine.id, 'r1');
      expect(
        await refusal(service.remove(assessorA(), mine.id, 'r2')),
      ).toMatchObject({
        status: 404,
        body: { code: 'ASSESSMENT_QUICK_COMMENT_NOT_FOUND' },
      });
      expect(world.quickComments.map((q) => q.body)).toEqual(['Keep me']);
    });

    it('another user, an Admin who did not save it, an outsider: refused, row kept', async () => {
      const { world, service } = setup();
      const mine = await saveAs(service, assessorA(), 'Mine');
      expect(
        await refusal(service.remove(assessorB(), mine.id, 'r')),
      ).toMatchObject({
        status: 403,
        body: { code: 'ASSESSMENT_QUICK_COMMENT_NOT_OWNER' },
      });
      expect(
        await refusal(
          service.remove(userOf(22, [grant('ADMIN')]), mine.id, 'r'),
        ),
      ).toMatchObject({
        status: 403,
        body: { code: 'ASSESSMENT_QUICK_COMMENT_NOT_OWNER' },
      });
      expect(await refusal(service.remove(tpb(), mine.id, 'r'))).toMatchObject({
        status: 403,
        body: { code: 'AUTH_PERMISSION_DENIED' },
      });
      expect(world.quickComments).toHaveLength(1);
    });

    it('a fixed text is refused with 409 ASSESSMENT_QUICK_COMMENT_FIXED', async () => {
      const { service } = setup();
      expect(await refusal(service.remove(assessorA(), -1, 'r'))).toMatchObject(
        {
          status: 409,
          body: { code: 'ASSESSMENT_QUICK_COMMENT_FIXED' },
        },
      );
    });

    it('after a delete the same text can be saved again as a new entry (the unique key is free)', async () => {
      const { service } = setup();
      const mine = await saveAs(service, assessorA(), 'Again');
      await service.remove(assessorA(), mine.id, 'r1');
      const second = await service.save(assessorA(), 'ASSESSOR', 'Again', 'r2');
      expect(second.created).toBe(true);
      expect(second.comment.id).not.toBe(mine.id);
    });
  });
});
