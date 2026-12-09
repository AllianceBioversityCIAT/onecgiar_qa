// @akili-spec changes/round-one-shared-assessment
import { reviewerAuthor, type ReviewerAuthor } from './assessment-view.js';
import type { ReviewerRecord } from './assessment.store.js';

// "Assessed by", the sign-offs and "changed later by" of a round-1 assessment
// (FR-4, FR-5, design 5, 6 and 7.10), as pure functions over the
// `assessment_reviewers` rows. Names go out as nicknames; a QA Admin acting as a
// reviewer carries `admin: true`. Never read by the program (SP) view (P-5).

/** One sign-off: the reviewer, when it was signed, and who changed the assessment afterwards. */
export interface Signoff extends ReviewerAuthor {
  signedAt: string;
  /** The OTHER reviewers who validated, checked all or commented after `signedAt`, in order of first action. */
  changedLaterBy: ReviewerAuthor[];
}

export interface ReviewersView {
  /** Every reviewer who wrote or signed, in order of first action (FR-5). */
  assessedBy: ReviewerAuthor[];
  /** The reviewers who signed off, oldest sign-off first, each once (FR-2 "Signing off again"). */
  signoffs: Signoff[];
}

const authorOf = (r: ReviewerRecord): ReviewerAuthor =>
  reviewerAuthor(r.userId, r.nickname, r.asAdmin);

/**
 * `assessedBy` is every row ordered by first action. `changedLaterBy` of a
 * sign-off is each other reviewer whose `lastChangeAt` is after that `signedAt`
 * (FR-4): the signer's own later write does not count, and a sign-off alone is not
 * a change, because `lastChangeAt` never moves on one (it stays null for a
 * reviewer who only signed).
 */
export function reviewersView(
  records: readonly ReviewerRecord[],
): ReviewersView {
  // The store orders them; ordering again keeps this function true on its own.
  const byFirst = [...records].sort(
    (x, y) => x.firstAt.getTime() - y.firstAt.getTime() || x.userId - y.userId,
  );
  const signoffs = byFirst
    .filter(
      (r): r is ReviewerRecord & { signedAt: Date } => r.signedAt !== null,
    )
    .sort(
      (x, y) =>
        x.signedAt.getTime() - y.signedAt.getTime() || x.userId - y.userId,
    )
    .map((signer) => ({
      ...authorOf(signer),
      signedAt: signer.signedAt.toISOString(),
      changedLaterBy: byFirst
        .filter(
          (other) =>
            other.userId !== signer.userId &&
            other.lastChangeAt !== null &&
            other.lastChangeAt.getTime() > signer.signedAt.getTime(),
        )
        .map(authorOf),
    }));
  return { assessedBy: byFirst.map(authorOf), signoffs };
}
