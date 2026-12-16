// F-061: the comments export port over the in-memory assessment world. The
// twin of `DrizzleCommentsExportStore.buildRowsQuery`: latest response and
// the clarification answer to that response, one decision per role, the field
// validation of the comment's assessment.
import type { CommentExportRecord } from '../../src/assessment/comments-export/comments-export.rows.js';
import type {
  CommentsExportFilter,
  CommentsExportStore,
} from '../../src/assessment/comments-export/comments-export.store.js';
import type { InMemoryAssessmentWorld } from './in-memory-assessment.js';

const latest = <T extends { id: number }>(rows: T[]): T | undefined =>
  rows.reduce<T | undefined>(
    (max, r) => (max === undefined || r.id > max.id ? r : max),
    undefined,
  );

export class InMemoryCommentsExportStore implements CommentsExportStore {
  constructor(private readonly world: InMemoryAssessmentWorld) {}

  findCycleYear(timelineId: number): Promise<number | null> {
    const timeline = this.world.timelines.find((t) => t.id === timelineId);
    return Promise.resolve(
      timeline === undefined ? null : (timeline.cycleYear ?? 2026),
    );
  }

  findRows(
    membershipIds: readonly number[],
    filter: CommentsExportFilter,
  ): Promise<CommentExportRecord[]> {
    const w = this.world;
    const out: CommentExportRecord[] = [];
    for (const c of w.comments) {
      const assessment = w.assessments.find((a) => a.id === c.assessmentId);
      if (assessment === undefined) continue;
      // LRL-R-2: a listed row's chain is itself and its previous membership.
      const owners = membershipIds.filter(
        (id) =>
          id === assessment.membershipId ||
          (w.memberships.find((m) => m.id === id)?.previousMembershipId ??
            null) === assessment.membershipId,
      );
      if (owners.length === 0) continue;
      const withdrawn = c.withdrawnAt != null;
      const deleted = c.deletedAt != null;
      if (filter.includeDeleted !== true && (withdrawn || deleted)) continue;
      const step = c.stepPosition ?? 1;
      if (filter.step !== undefined) {
        const keep =
          step === filter.step &&
          (filter.programsView !== true || c.visibleToProgramAt != null);
        if (!keep) continue;
      }
      const id = c.id ?? 0;
      const response = latest(w.spResponses.filter((r) => r.commentId === id));
      const answer =
        response === undefined
          ? undefined
          : w.clarificationAnswers.find((a) => a.responseId === response.id);
      const decision = (role: string) =>
        w.commentDecisions.find(
          (d) => d.commentId === id && d.roleCode === role,
        );
      const validation = w.validations.find(
        (v) => v.assessmentId === c.assessmentId && v.fieldKey === c.fieldKey,
      );
      for (const owner of owners)
        out.push({
          commentId: id,
          membershipId: owner,
          fieldKey: c.fieldKey ?? '',
          stepPosition: step,
          body: c.body ?? '',
          state: c.state,
          authorNickname:
            w.users.find((u) => u.id === c.authorId)?.nickname ?? null,
          authorAsAdmin: c.actedAsAdmin ?? false,
          createdAt: c.createdAt ?? new Date(0),
          withdrawn,
          deleted,
          validated: validation?.validated ?? null,
          responseKind: response?.kind ?? null,
          responseBody: response?.body ?? null,
          responderName: response?.responderName ?? null,
          respondedAt: response?.createdAt ?? null,
          clarificationAnswer: answer?.body ?? null,
          leadDecision: decision('LEAD_ASSESSOR')?.decision ?? null,
          leadBody: decision('LEAD_ASSESSOR')?.body ?? null,
          tpbDecision: decision('TPB')?.decision ?? null,
          tpbBody: decision('TPB')?.body ?? null,
          ppuDecision: decision('PPU')?.decision ?? null,
        });
    }
    return Promise.resolve(out);
  }
}
