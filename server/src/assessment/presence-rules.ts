// @akili-spec changes/review-live-presence
import { reviewerAuthor, type ReviewerAuthor } from './assessment-view.js';
import type { ReviewerRecord } from './assessment.store.js';

// Pure rules of the review presence (design 5 and 6, DD-2, DD-6). Time is always a
// parameter: nothing here reads the clock (assessment/AGENTS.md clock rule).

/** A row is live while `seen_at` is newer than this long ago (DD-2). */
const LIVE_WINDOW_MS = 45_000;

/** One live `review_presence` row joined to the user's current nickname. */
export interface PresenceRow {
  id: number;
  nickname: string | null;
  asAdmin: boolean;
  arrivedAt: Date;
}

/** A change by another reviewer: who, and when (the notice names the most recent first). */
export interface PresenceChange {
  author: ReviewerAuthor;
  at: Date;
}

/** The single live cut-off: a row is live when `seen_at` is strictly after it. */
export function liveCutoff(now: Date): Date {
  return new Date(now.getTime() - LIVE_WINDOW_MS);
}

/** The other present reviewers, oldest arrival first; never the caller. */
export function othersPresent(
  rows: readonly PresenceRow[],
  callerId: number,
): ReviewerAuthor[] {
  return rows
    .filter((row) => row.id !== callerId)
    .sort((a, b) => a.arrivedAt.getTime() - b.arrivedAt.getTime())
    .map((row) => reviewerAuthor(row.id, row.nickname, row.asAdmin));
}

/**
 * Other reviewers who changed the round-1 result at or after `since`, most recent
 * first. A sign-off alone (`lastChangeAt` null) is not a change; round 2 has no
 * change record, and without `since` there is no baseline (design 6).
 */
export function changesSince(
  reviewers: readonly ReviewerRecord[],
  callerId: number,
  since: Date | undefined,
  round: number,
): PresenceChange[] {
  if (round !== 1 || since === undefined) return [];
  const changes: PresenceChange[] = [];
  for (const reviewer of reviewers) {
    if (reviewer.userId === callerId) continue;
    if (reviewer.lastChangeAt === null) continue;
    if (reviewer.lastChangeAt.getTime() < since.getTime()) continue;
    changes.push({
      author: reviewerAuthor(
        reviewer.userId,
        reviewer.nickname,
        reviewer.asAdmin,
      ),
      at: reviewer.lastChangeAt,
    });
  }
  return changes.sort((a, b) => b.at.getTime() - a.at.getTime());
}
