import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { AccessControl } from '../../../core/access/access-control';
import { WorklistRow } from '../../../core/api/assessment.models';
import { ReviewerNames } from '../../../core/api/reviewer-names';
import { UsersApi } from '../../../core/api/users-api';
import type { UserSummary } from '../../../core/api/users.models';
import { AuthSession } from '../../../core/auth/auth-session';
import { toRowVm } from '../results/results.mapper';
import { comment, viewFixture } from './review.api-fixture';
import { signoffLines, toCommentVm, toHeaderVm, toReviewVm } from './review.mapper';

const NOW = '2026-12-09T10:00:00.000Z';
const person = (id: number, firstName: string, lastName: string, nickname: string | null) =>
  ({ id, firstName, lastName, nickname }) as UserSummary;
const TEAM = [person(1060, 'Mariagiulia', 'Mariani', 'Assessor MC'), person(1064, 'Camila', 'Arango', 'Assessor CA'), person(5, 'Carla', 'Admin', null)];
const MC = { id: 1060, nickname: 'Assessor MC' };
const CA = { id: 1064, nickname: 'Assessor CA' };

const ended = () =>
  viewFixture({
    writable: false,
    readOnlyReason: 'finished',
    assessment: {
      status: 'returned',
      assessedBy: [MC, CA],
      signoffs: [{ ...MC, signedAt: NOW, changedLaterBy: [CA, { id: 5, nickname: null, admin: true }] }],
      finishedAt: NOW,
    },
  });
const row = (): WorklistRow => ({
  membershipId: 1,
  resultCode: 9128,
  title: 'Result 9128',
  updated: false,
  program: { id: 1, code: 'SP01', name: 'Breeding' },
  resultType: { key: 'innovation_development', label: 'Innovation development' },
  comments: 0,
  answeredBySp: 0,
  assessedBy: [MC, CA],
  status: 'quality_assessed',
  canOpen: true,
  readOnlyReason: null,
});

/**
 * F-055 (Yeck, 11-dic-2026): every place of the Review and Results pages that names a reviewer says "First Last (alias)"
 * to a QA Admin, and stays as before for anyone else. The names come from `ReviewerNames` (the Admin's users list).
 */
describe('who assessed, by name for the QA Admin (F-055)', () => {
  const setup = async (admin: boolean) => {
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthSession, useValue: { user: signal({ id: admin ? 5 : 1064 }) } },
        { provide: AccessControl, useValue: { isAdmin: signal(admin) } },
        { provide: UsersApi, useValue: { listAll: vi.fn(() => of(TEAM)) } },
      ],
    });
    TestBed.inject(ReviewerNames);
    TestBed.tick();
    // The resource hands its first value over in a microtask.
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    TestBed.tick();
  };

  describe('an Admin', () => {
    beforeEach(() => setup(true));

    it('"Assessed by" in the header and the end banner', () => {
      const view = ended();
      expect(toHeaderVm(view).details.find((d) => d.label === 'Assessed by')?.value).toBe('Mariagiulia Mariani (Assessor MC), Camila Arango (Assessor CA)');
      expect(toReviewVm(view).banner).toBe('Finished by Mariagiulia Mariani (Assessor MC), Camila Arango (Assessor CA) on 09 Dec 2026.');
    });

    it('"Finished by" and "changed later by" of each sign-off, the Admin acting as a role with the Admin mark', () => {
      expect(signoffLines(ended())).toEqual([
        'Finished by Mariagiulia Mariani (Assessor MC) on 09 Dec 2026 · changed later by Camila Arango (Assessor CA); Admin · Carla Admin',
      ]);
    });

    it('the author of a comment', () => {
      expect(toCommentVm(comment({ author: CA })).who).toBe('Camila Arango (Assessor CA)');
    });

    it('a Results row', () => {
      expect(toRowVm(row()).meta).toBe('SP01 · Mariagiulia Mariani (Assessor MC), Camila Arango (Assessor CA)');
    });
  });

  describe('anyone else (assessor, TPB, PPU, program)', () => {
    beforeEach(() => setup(false));

    it('keeps the alias only: no name anywhere', () => {
      const view = ended();
      expect(toHeaderVm(view).details.find((d) => d.label === 'Assessed by')?.value).toBe('Assessor MC, Assessor CA');
      expect(signoffLines(view)).toEqual(['Finished by Assessor MC on 09 Dec 2026 · changed later by Assessor CA; Admin']);
      expect(toCommentVm(comment({ author: CA })).who).toBe('Assessor CA');
      expect(toRowVm(row()).meta).toBe('SP01 · Assessor MC, Assessor CA');
      expect(TestBed.inject(UsersApi).listAll).not.toHaveBeenCalled();
    });
  });
});
