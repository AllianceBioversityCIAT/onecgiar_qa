// @akili-spec assessment/step-1-assessment
import { createHash } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  ADMIN_CONFIG_CLOCK,
  type AdminConfigClock,
} from '../admin-config/admin-config.clock.js';
import { isLiveAssignment } from '../users/current-user.cache.js';
import type { AuthenticatedUser } from '../users/current-user.cache.js';
import { RoleCode, roleCovers } from '../users/permissions.js';
import {
  AssessmentQuickCommentDuplicateError,
  AssessmentQuickCommentFixedError,
  AssessmentQuickCommentNotFoundError,
  AssessmentQuickCommentNotOwnerError,
  AssessmentQuickCommentsForbiddenError,
} from './assessment.errors.js';
import { loggedWrite } from './assessment-log.js';
import { fixedQuickComments } from './quick-comments.fixed.js';
import {
  ASSESSMENT_STORE,
  type AssessmentStore,
  type AssessmentWriteStore,
  type LockedQuickComment,
  type QuickCommentRecord,
} from './assessment.store.js';
import {
  ASSESSMENT_UNIT_OF_WORK,
  type AssessmentUnitOfWork,
} from './assessment.unit-of-work.js';
import { ROLE_STEPS } from './role-steps.js';

/** The roles that write assessment comments: the ones that can hold quick comments (design 7.1). */
export const QUICK_COMMENT_ROLES: readonly string[] = ROLE_STEPS.filter(
  (row) => row.access === 'write',
).map((row) => row.role);

/** A quick comment as the routes answer it (design 6). */
export interface QuickCommentView {
  id: number;
  body: string;
  createdAt: string;
  /** True when the caller saved it and may edit or delete it; false for another user's text and for every fixed text (F-006). */
  editable: boolean;
}

/** The answer of a save: the row, and whether this call made it (201) or it already existed (200). */
export interface QuickCommentSaved {
  comment: QuickCommentView;
  created: boolean;
}

const toView = (
  row: QuickCommentRecord,
  callerId: number,
): QuickCommentView => ({
  id: row.id,
  body: row.body,
  createdAt: row.createdAt.toISOString(),
  editable: row.createdBy === callerId,
});

const sha256 = (text: string): string =>
  createHash('sha256').update(text).digest('hex');

/** A datetime column keeps whole seconds, so a stamp is cut to them: what an answer says is then what a re-read gives. */
const wholeSecond = (at: Date): Date =>
  new Date(Math.floor(at.getTime() / 1000) * 1000);

/**
 * Quick comments, shared by role (FR-12, FR-21; design 6, 7.7). Every user
 * with a live grant of the role reads and saves the role's list; a user of
 * another role is refused (403), so a TPB user never sees the ASSESSOR list.
 * No assessment is involved: the list belongs to the role.
 */
@Injectable()
export class QuickCommentsService {
  private readonly logger = new Logger(QuickCommentsService.name);

  constructor(
    @Inject(ASSESSMENT_STORE) private readonly store: AssessmentStore,
    @Inject(ASSESSMENT_UNIT_OF_WORK)
    private readonly unitOfWork: AssessmentUnitOfWork,
    @Inject(ADMIN_CONFIG_CLOCK) private readonly clock: AdminConfigClock,
  ) {}

  /**
   * The role's quick comments: the saved ones newest first, then the fixed
   * list of the old platform in its order (F-006). A saved text equal to a
   * fixed one is shown once, as the fixed entry. One statement.
   */
  async list(
    user: AuthenticatedUser,
    role: string,
  ): Promise<QuickCommentView[]> {
    this.assertGrant(user, role);
    const fixed = fixedQuickComments(role).map((text) => ({
      ...text,
      editable: false,
    }));
    const fixedBodies = new Set(fixed.map((text) => text.body));
    const saved = (await this.store.listQuickComments(role))
      .filter((row) => !fixedBodies.has(row.body))
      .map((row) => toView(row, user.id));
    return [...saved, ...fixed];
  }

  /**
   * Saves a text for the role. The body is trimmed again here, and its sha-256
   * is the key with the role: a text that is already saved answers the
   * existing row with `created: false` and writes no audit row (a no-op
   * writes none, FR-21). A new text writes its row and its `quick_comment_save`
   * audit row in one transaction. The audit row never holds the text. The clock
   * is read once.
   */
  async save(
    user: AuthenticatedUser,
    role: string,
    body: string,
    requestId: string,
  ): Promise<QuickCommentSaved> {
    return await loggedWrite(
      this.logger,
      { action: 'quick_comment_save', actorId: user.id, requestId },
      () => this.saveAt(user, role, body, requestId),
    );
  }

  private async saveAt(
    user: AuthenticatedUser,
    role: string,
    body: string,
    requestId: string,
  ): Promise<QuickCommentSaved> {
    this.assertGrant(user, role);
    const text = body.trim();
    // A text of the fixed list is already there: answer it, write nothing.
    const fixed = fixedQuickComments(role).find((entry) => entry.body === text);
    if (fixed)
      return { comment: { ...fixed, editable: false }, created: false };
    const at = this.clock();
    const saved = await this.unitOfWork.run(async ({ assessments }) => {
      const row = await assessments.saveQuickComment({
        roleCode: role,
        body: text,
        bodyHash: sha256(text),
        createdBy: user.id,
        at: wholeSecond(at),
      });
      if (row.created) {
        await assessments.insertAudit({
          assessmentId: null,
          actorId: user.id,
          action: 'quick_comment_save',
          fieldKeys: null,
          commentId: null,
          requestId,
          at,
        });
      }
      return row;
    });
    return { comment: toView(saved, user.id), created: saved.created };
  }

  /**
   * Edits the text of a quick comment the caller saved (F-006). The row is
   * locked, so an edit and a delete of the same row serialise; the caller needs
   * a grant of the row's role (`assertGrant`) and must be the one who saved it:
   * the list is shared by role, so another user's text answers 403, not 404. A
   * negative id is a fixed text of the old platform (code, not a row): 409. The
   * body is trimmed again; a text equal to another entry of the role, saved or
   * fixed, is a 409 and nothing is written; the same text as now is a no-op
   * that answers the row. The row keeps its id and its place in the list. One
   * `assessment` log line, no audit row (`assessment_audit_events.action` is an
   * enum that has no value for it yet). No clock read: `created_at` stays.
   */
  async edit(
    user: AuthenticatedUser,
    id: number,
    body: string,
    requestId: string,
  ): Promise<QuickCommentView> {
    return await loggedWrite(
      this.logger,
      { action: 'quick_comment_edit', actorId: user.id, requestId },
      () => this.editAt(user, id, body),
    );
  }

  private async editAt(
    user: AuthenticatedUser,
    id: number,
    body: string,
  ): Promise<QuickCommentView> {
    if (id < 0) throw new AssessmentQuickCommentFixedError();
    const text = body.trim();
    return await this.unitOfWork.run(async ({ assessments }) => {
      const row = await this.lockOwned(assessments, user, id);
      if (row.body === text) return toView(row, user.id);
      // A fixed text of the role is already in the list: the same duplicate as a saved one.
      if (
        fixedQuickComments(row.roleCode).some((entry) => entry.body === text)
      ) {
        throw new AssessmentQuickCommentDuplicateError();
      }
      const outcome = await assessments.updateQuickComment(
        row.id,
        text,
        sha256(text),
      );
      if (outcome === 'duplicate')
        throw new AssessmentQuickCommentDuplicateError();
      return toView({ ...row, body: text }, user.id);
    });
  }

  /**
   * Deletes a quick comment the caller saved (F-006): the row goes (hard
   * delete; nothing refers to it, a comment copies the text when it is used).
   * Same checks as `edit`. A row that is already gone is a 404, so a repeat of
   * the call is refused, never a second delete.
   */
  async remove(
    user: AuthenticatedUser,
    id: number,
    requestId: string,
  ): Promise<{ id: number }> {
    return await loggedWrite(
      this.logger,
      { action: 'quick_comment_delete', actorId: user.id, requestId },
      () => this.removeAt(user, id),
    );
  }

  private async removeAt(
    user: AuthenticatedUser,
    id: number,
  ): Promise<{ id: number }> {
    if (id < 0) throw new AssessmentQuickCommentFixedError();
    return await this.unitOfWork.run(async ({ assessments }) => {
      const row = await this.lockOwned(assessments, user, id);
      await assessments.deleteQuickComment(row.id);
      return { id: row.id };
    });
  }

  /** The saved row `FOR UPDATE`, once the caller is known to hold a grant of its role and to have saved it. */
  private async lockOwned(
    assessments: AssessmentWriteStore,
    user: AuthenticatedUser,
    id: number,
  ): Promise<LockedQuickComment> {
    const row = await assessments.lockQuickComment(id);
    if (row === undefined) throw new AssessmentQuickCommentNotFoundError();
    // A caller with no grant of the row's role learns nothing about it: the 403 of the list.
    this.assertGrant(user, row.roleCode);
    if (row.createdBy !== user.id)
      throw new AssessmentQuickCommentNotOwnerError();
    return row;
  }

  /**
   * A role that writes comments, and a live grant of that role itself (not
   * ADMIN's every permission, P-35), of a role that stands for it (F-036: a
   * Lead assessor works step 1, so it uses the ASSESSOR list too) or a live
   * ADMIN grant: a QA Admin acting as a reviewer role uses that role's shared
   * list (admin/acts-as-reviewer).
   */
  private assertGrant(user: AuthenticatedUser, role: string): void {
    if (
      !QUICK_COMMENT_ROLES.includes(role) ||
      !user.assignments.some(
        (assignment) =>
          (roleCovers(assignment.roleCode, role) ||
            assignment.roleCode === RoleCode.ADMIN) &&
          isLiveAssignment(assignment),
      )
    ) {
      throw new AssessmentQuickCommentsForbiddenError();
    }
  }
}
