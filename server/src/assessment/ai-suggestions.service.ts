// @akili-spec assessment/ai-suggestions
import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  eligibleFields,
  AI_ELIGIBLE_STATUS,
  AI_LEVEL_FIELDS,
  reportedLevelFrom,
} from '../ai-suggestions/ai-config.js';
import {
  AI_SUGGESTION_STORE,
  type AiSuggestionItem,
  type AiSuggestionStore,
} from '../ai-suggestions/ai-suggestion.store.js';
import { productionFieldOf } from '../ai-suggestions/ai-config.js';
import {
  AI_RUN_STORE,
  type AiRunStore,
} from '../ai-suggestions/ai-run.store.js';
import {
  ADMIN_CONFIG_CLOCK,
  type AdminConfigClock,
} from '../admin-config/admin-config.clock.js';
import { snapshotKeyOf } from '../ingestion/load-rules.js';
import {
  aiAudienceOf,
  aiRunIdOfSnapKey,
  checkAboveAi,
  isEdited,
  missingFieldStatus,
  toSuggestionViews,
  type MissingFieldStatus,
  type AiSignalValue,
  type AiSuggestionView,
} from './ai-suggestions-rules.js';
import type { ReviewerCaller } from './acting-role.js';
import {
  AiEventInvalidError,
  AiSuggestionNotFoundError,
  AiSuggestionsForbiddenError,
  AiSuggestionsUnavailableError,
} from './ai-suggestions.errors.js';
import {
  AI_USAGE_STORE,
  type AiUsageStore,
  type MissingReasonsRow,
} from './ai-usage.store.js';
import {
  AssessmentNotFoundError,
  AssessmentReadOnlyError,
} from './assessment.errors.js';
import { AssessmentService, membershipFacts } from './assessment.service.js';
import { ASSESSMENT_STORE, type AssessmentStore } from './assessment.store.js';
import { actsAsAdmin } from './scope.js';
import type { AiSuggestionEventBody } from './dto/ai-suggestion-event.body.js';

/**
 * The AI suggestion routes (ai-suggestions FR-4, FR-5, FR-8, FR-9, FR-11).
 * Scope and the 404 come from `AssessmentService.resolveForAi`; the audience
 * decides the rest. A suggestion is read from DynamoDB (one Query) and never
 * changes an assessment: the AI never validates or comments (AC6).
 *
 * Usage rows measure the AI, never the reviewers (NFR-3): they carry the role
 * and the membership, no user, and no route returns them per reviewer.
 */
@Injectable()
export class AiSuggestionsService {
  private readonly logger = new Logger(AiSuggestionsService.name);

  constructor(
    @Inject(AssessmentService) private readonly assessments: AssessmentService,
    @Inject(AI_SUGGESTION_STORE)
    private readonly suggestions: AiSuggestionStore,
    @Inject(AI_USAGE_STORE) private readonly usage: AiUsageStore,
    @Inject(ASSESSMENT_STORE) private readonly store: AssessmentStore,
    @Inject(AI_RUN_STORE) private readonly runs: AiRunStore,
    @Inject(ADMIN_CONFIG_CLOCK) private readonly clock: AdminConfigClock,
  ) {}

  /** FR-4, FR-5, FR-9. */
  async list(
    user: ReviewerCaller,
    timelineId: number,
    resultCode: number,
  ): Promise<AiSuggestionView[]> {
    const context = await this.assessments.resolveForAi(
      user,
      timelineId,
      resultCode,
    );
    const audience = aiAudienceOf(
      context.access,
      membershipFacts(context.membership),
    );
    if (audience.kind === 'forbidden') throw new AiSuggestionsForbiddenError();
    if (audience.kind === 'none') throw new AssessmentNotFoundError();
    // FR-1: an auto-validated or not-in-QA membership got no job.
    if (context.membership.status !== AI_ELIGIBLE_STATUS) return [];
    const fields = eligibleFields(context.config);
    if (fields.length === 0) return [];
    const items = await this.itemsOf(context.membership);
    const marks =
      audience.kind === 'tpb'
        ? await this.usage.marksFor(
            items
              .filter((item) => item.status === 'available')
              .map((item) => item.suggestionId),
          )
        : undefined;
    const defects: string[] = [];
    const stored = new Set(items.map((item) => item.fieldKey));
    const missing = fields.some((key) => !stored.has(key))
      ? await this.missingStatusOf(context.membership)
      : 'pending';
    const views = toSuggestionViews(fields, items, marks, defects, missing);
    if (defects.length > 0) {
      this.logger.warn(
        `ai_suggestion_shape_repaired membership=${context.membership.membershipId} suggestions=${defects.join(',')}`,
      );
    }
    return views;
  }

  /** FR-8: one usage event. Nothing is returned (204); a repeat is a no-op. */
  async record(
    user: ReviewerCaller,
    timelineId: number,
    resultCode: number,
    suggestionId: string,
    event: AiSuggestionEventBody,
  ): Promise<void> {
    const context = await this.assessments.resolveForAi(
      user,
      timelineId,
      resultCode,
    );
    const audience = aiAudienceOf(
      context.access,
      membershipFacts(context.membership),
    );
    if (audience.kind === 'forbidden') throw new AiSuggestionsForbiddenError();
    if (audience.kind === 'none') throw new AssessmentNotFoundError();
    // A TPB or an ADMIN reads; only a reviewer's use measures the AI.
    if (audience.kind !== 'reviewer') throw new AssessmentReadOnlyError();
    const stepPosition = context.stepPosition;
    if (stepPosition === null) throw new AssessmentNotFoundError();

    const items = await this.itemsOf(context.membership);
    suggestionId = canonicalSuggestionId(suggestionId);
    const item = items.find((i) => i.suggestionId === suggestionId);
    if (
      item === undefined ||
      item.status !== 'available' ||
      !eligibleFields(context.config).includes(item.fieldKey)
    ) {
      throw new AiSuggestionNotFoundError();
    }

    // @akili-spec bugfix/ai-usage-admin-role-code
    // An acting Admin is stored as `ADMIN_AS_<role>`, so its use stays counted
    // but never takes a real reviewer's slot (the once-key holds the role code).
    const roleCode = actsAsAdmin(context.access)
      ? `ADMIN_AS_${audience.roleCode}`
      : audience.roleCode;
    const base = {
      suggestionId,
      timelineResultId: context.membership.membershipId,
      stepPosition,
      roleCode,
      fieldKey: item.fieldKey,
      promptVersion: item.promptVersion,
      signal: item.signal as AiSignalValue,
    };

    switch (event.action) {
      case 'shown':
        // The AI level is copied from the stored item, never from the client.
        // @akili-spec bugfix/ai-reason-level-number
        // On IRL / IUL the reported level is the snapshot's level NUMBER: the
        // worker's `reportedValue` is an option id (FR-4).
        await this.usage.record({
          ...base,
          action: 'shown',
          // Levels only: a category or use numbers (contract 2.0.0) has none.
          aiLevel: levelOrNull(item.suggestedValue),
          reportedLevel: AI_LEVEL_FIELDS.includes(item.fieldKey)
            ? await this.reportedLevelOf(context.membership, item.fieldKey)
            : levelOrNull(item.reportedValue),
        });
        return;
      case 'copied':
        await this.usage.record({ ...base, action: 'copied' });
        return;
      case 'comment_saved': {
        if (event.commentId == null) {
          throw new AiEventInvalidError('comment_id_required');
        }
        const comment = await this.store.findCommentContext(
          Number(event.commentId),
        );
        if (
          comment === null ||
          comment.timelineResultId !== context.membership.membershipId ||
          comment.stepPosition !== stepPosition ||
          comment.fieldKey !== item.fieldKey
        ) {
          throw new AiEventInvalidError('comment_not_of_field');
        }
        // Only whether it was edited is kept, never the text (NFR-2, NFR-3).
        await this.usage.record({
          ...base,
          action: 'comment_saved',
          commentId: comment.id,
          edited: isEdited(comment.body, item.explanation ?? ''),
        });
        return;
      }
      case 'validated_above_ai': {
        // @akili-spec bugfix/ai-reason-level-number
        // The level to match is read from the snapshot (FR-3), after the
        // field is known to be a level field; a non-level field is refused
        // by the rule without a read (NFR-4).
        const reportedLevel = AI_LEVEL_FIELDS.includes(item.fieldKey)
          ? await this.reportedLevelOf(context.membership, item.fieldKey)
          : null;
        const refusal = checkAboveAi(
          item,
          {
            aiLevel: event.aiLevel!,
            validatedLevel: event.validatedLevel!,
            reason: event.reason!,
          },
          reportedLevel,
        );
        if (refusal !== null) throw new AiEventInvalidError(refusal);
        await this.usage.record({
          ...base,
          action: 'validated_above_ai',
          aiLevel: event.aiLevel!,
          validatedLevel: event.validatedLevel!,
          reason: event.reason!.trim(),
        });
        return;
      }
    }
  }

  // @akili-spec bugfix/ai-reason-level-number
  /**
   * DD-3: the level number the snapshot holds for a level field, one read.
   * A miss (a defect elsewhere: `snapshotOf` threw) is logged and gives null:
   * a usage event must not turn it into a 500.
   */
  private async reportedLevelOf(
    membership: Parameters<AssessmentService['snapshotValuesFor']>[0],
    fieldKey: string,
  ): Promise<number | null> {
    try {
      return reportedLevelFrom(
        fieldKey,
        await this.assessments.snapshotValuesFor(membership),
      );
    } catch {
      this.logger.error(
        `ai_level_snapshot_missing membership=${membership.membershipId}`,
      );
      return null;
    }
  }

  /** FR-11: counts only. */
  async missingReasons(): Promise<{
    basis: 'shown';
    fields: MissingReasonsRow[];
  }> {
    return { basis: 'shown', fields: await this.usage.missingReasons() };
  }

  /**
   * F-027: whether a field the worker has not stored can still come (`pending`)
   * or never will (`failed`), from the run of the snapshot's load (one GetItem,
   * only when a field is missing). A failed read keeps `pending`: the client
   * bounds its own wait, and the view never 503s for this.
   */
  private async missingStatusOf(membership: {
    snapshotSk: string;
    membershipId: number;
  }): Promise<MissingFieldStatus> {
    const runId = aiRunIdOfSnapKey(snapshotKeyOf(membership.snapshotSk));
    if (runId === null) return 'pending';
    try {
      const status = missingFieldStatus(
        await this.runs.get(runId),
        this.clock(),
      );
      if (status === 'failed') {
        this.logger.warn(
          `ai_suggestions_not_produced membership=${membership.membershipId} run=${runId}`,
        );
      }
      return status;
    } catch (error) {
      this.logger.warn(
        `ai_run_read_failed membership=${membership.membershipId} run=${runId} name=${(error as Error).name}`,
      );
      return 'pending';
    }
  }

  /** One Query on the membership's snapshot; a DynamoDB failure is a 503 (NFR-1). */
  private async itemsOf(membership: {
    resultCode: number;
    snapshotSk: string;
    membershipId: number;
  }): Promise<AiSuggestionItem[]> {
    try {
      const items = await this.suggestions.listForSnapshot(
        membership.resultCode,
        snapshotKeyOf(membership.snapshotSk),
        (fieldKey) => productionFieldOf(fieldKey)?.promptVersion,
      );
      // The contract's id is 32 lowercase hex; worker builds before 2026-11-17
      // stored the dashed UUID form. One form everywhere (route, usage table).
      return items.map((item) => ({
        ...item,
        suggestionId: canonicalSuggestionId(item.suggestionId),
      }));
    } catch (error) {
      this.logger.error(
        `ai_suggestions_read_failed membership=${membership.membershipId} name=${(error as Error).name}`,
      );
      throw new AiSuggestionsUnavailableError(error);
    }
  }
}

/** The contract's 32-hex form of a suggestion id: dashes dropped, lower case. */
export const canonicalSuggestionId = (id: string): string =>
  id.replaceAll('-', '').toLowerCase();

/** An integer level (0–9) or null: indicative values are not levels. */
function levelOrNull(value: unknown): number | null {
  return typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 9
    ? value
    : null;
}
