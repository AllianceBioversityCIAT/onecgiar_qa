// @akili-spec changes/review-live-presence
import { Inject, Injectable } from '@nestjs/common';
import {
  ADMIN_CONFIG_CLOCK,
  type AdminConfigClock,
} from '../admin-config/admin-config.clock.js';
import type { ReviewerCaller } from './acting-role.js';
import type { ReviewerAuthor } from './assessment-view.js';
import { AssessmentService } from './assessment.service.js';
import { changesSince, liveCutoff, othersPresent } from './presence-rules.js';
import { PRESENCE_STORE, type PresenceStore } from './presence.store.js';

/** The answer of a beat (design 6): the other reviewers here now, and who changed the round-1 result since the page read it. */
export interface PresenceAnswer {
  present: ReviewerAuthor[];
  changes: { author: ReviewerAuthor; at: string }[];
}

/**
 * The live presence of the review page (spec changes/review-live-presence,
 * FR-1, FR-2, FR-4, DD-3, DD-5). The scope, the 404 that tells nothing and the
 * "may this caller write now" rule are `AssessmentService.resolvePresence`'s,
 * the same ones the view applies. Time comes only through the module clock.
 * Nothing is logged per beat, and no email or name leaves here (NFR-3).
 */
@Injectable()
export class PresenceService {
  constructor(
    @Inject(AssessmentService) private readonly assessments: AssessmentService,
    @Inject(PRESENCE_STORE) private readonly store: PresenceStore,
    @Inject(ADMIN_CONFIG_CLOCK) private readonly clock: AdminConfigClock,
  ) {}

  /**
   * One beat: a caller who may write and has not finished is recorded as
   * present; anyone else (a read-only Admin, a closed step, a finished review,
   * an Act-as turned to Read only) has its row removed, and still gets the list
   * (W-4). Round 1 with `since` also lists the changes by the other reviewers.
   */
  async beat(
    user: ReviewerCaller,
    timelineId: number,
    resultCode: number,
    round: number | null,
    since: Date | undefined,
  ): Promise<PresenceAnswer> {
    const now = this.clock();
    const presence = await this.assessments.resolvePresence(
      user,
      timelineId,
      resultCode,
      round,
    );
    if (presence.writable) {
      await this.store.upsert(
        presence.membershipId,
        user.id,
        presence.asAdmin,
        now,
      );
    } else {
      await this.store.drop(presence.membershipId, user.id);
    }
    const rows = await this.store.live(presence.membershipId, liveCutoff(now));
    return {
      present: othersPresent(rows, user.id),
      changes: changesSince(
        presence.reviewers,
        user.id,
        since,
        presence.round,
      ).map((change) => ({
        author: change.author,
        at: change.at.toISOString(),
      })),
    };
  }

  /** The page leaves or switches result (FR-4): the same scope and 404, then the row goes; a caller with no row is a no-op. */
  async leave(
    user: ReviewerCaller,
    timelineId: number,
    resultCode: number,
    round: number | null,
  ): Promise<void> {
    const presence = await this.assessments.resolvePresence(
      user,
      timelineId,
      resultCode,
      round,
    );
    await this.store.drop(presence.membershipId, user.id);
  }
}
