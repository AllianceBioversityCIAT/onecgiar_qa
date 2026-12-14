// @akili-spec assessment/ai-suggestions
import { Injectable, computed, effect, inject, untracked } from '@angular/core';
import type { AssessmentField, AssessmentView } from '../../../../core/api/assessment.models';
import { isAssessed, isGreen } from '../../../../core/domain/field-state';
import { ReviewStore } from '../review-store';
import type { AiChipVm, AiReported } from './ai-chip.vm';
import { reportedUseRows } from './ai-chip.vm';
import { needsReason, normalizeReason, reportedLevelOf } from './ai-reason';
import { AiSuggestionsStore } from './ai-suggestions-store';

const RESULT_TYPE = 'general.result_type';
const USE_ACTORS = 'innovation_use.current_use.actors';
const USE_ORGANIZATIONS = 'innovation_use.current_use.organizations';
const USE_MEASURES = 'innovation_use.current_use.measures';
/** The Review store's key for Check all (`ALL_FIELDS`). */
const ALL = '*';

/** What the reason dialog needs before an IRL / IUL validation 2+ levels above the AI (FR-10). */
export interface AiReasonAsk {
  readonly fieldKey: string;
  readonly aiLevel: number;
  readonly reportedLevel: number;
}

/**
 * P2-3918 plan A: the AI side of the Review page, kept out of the Review files. The page provides
 * `REVIEW_AI_PROVIDERS`, reads `chip(key)` for each field card and forwards the chip's `shown` and
 * "Copy to comment". It loads the suggestions of the result the Review page loaded (same timeline and
 * code), gives indicative chips what was reported (the category label, the use-number rows), and never
 * validates or comments on its own (AC6): "Copy to comment" only returns the text for the comment box.
 */
@Injectable()
export class ReviewAiHook {
  private readonly review = inject(ReviewStore);
  private readonly ai = inject(AiSuggestionsStore);

  /**
   * TPB and ADMIN read the suggestion; only a writable page offers "Copy to comment". The TPB writes on its page but
   * never comments (P2-3916 § 4: AI usage events are 403 for it), so its page is read only here too.
   */
  readonly readOnly = computed(() => this.review.readOnly() || !(this.review.view()?.writable ?? false) || this.judge());

  /** P2-3916 / P2-3917: the TPB reads the suggestion only; the PPU has none (403 `AI_SUGGESTIONS_FORBIDDEN`). */
  private readonly judge = computed(() => this.review.mode() === 'tpb' || this.review.mode() === 'ppu');
  private readonly noAi = computed(() => this.review.mode() === 'ppu');

  /**
   * Read only for one field: the page's rule, and in round 2 a field that is not actionable (not core) is context for
   * the Lead, which can neither comment nor validate it (`ASSESSMENT_FIELD_NOT_CORE`), so no "Copy to comment".
   */
  readOnlyFor(fieldKey: string): boolean {
    return this.readOnly() || !this.actionable(fieldKey);
  }

  /** Round 2: only an `actionable` field takes a write (contract § 3). Round 1: every field as sent. */
  private actionable(fieldKey: string): boolean {
    return this.review.view()?.round !== 2 || this.fields().get(fieldKey)?.actionable !== false;
  }

  private readonly fields = computed<ReadonlyMap<string, AssessmentField>>(() => {
    const view = this.review.view();
    const map = new Map<string, AssessmentField>();
    for (const section of view?.sections ?? []) for (const f of section.fields) map.set(f.key, f);
    return map;
  });

  private readonly chips = computed<ReadonlyMap<string, AiChipVm>>(() => {
    const map = new Map<string, AiChipVm>();
    for (const key of this.ai.byField().keys()) {
      const chip = this.ai.chipFor(key, true, this.reportedFor(key));
      if (chip) map.set(key, chip);
    }
    return map;
  });

  /** Fields whose reason the server already stored for this result: it is not asked twice. */
  private readonly reasonGiven = new Set<string>();

  constructor() {
    // One load per result the Review page shows; a new result replaces the chips.
    effect(() => {
      const view = this.review.view();
      const timelineId = this.review.timelineId();
      if (view === null || timelineId === null) return;
      const resultCode = view.header.resultCode;
      // The PPU has no AI suggestion: the route answers 403, so it is not asked.
      if (this.noAi()) return;
      untracked(() => {
        if (!this.ai.isLoaded(timelineId, resultCode)) this.reasonGiven.clear();
        void this.ai.load(timelineId, resultCode);
      });
    });
  }

  /** The chip of a field card (`FieldVm.id` is the field key), or null when the AI does not cover it. */
  chip(fieldKey: string): AiChipVm | null {
    if (this.noAi()) return null;
    return this.chips().get(fieldKey) ?? null;
  }

  /** `shown` is a usage event: never for the TPB or the PPU (403). */
  shown(fieldKey: string): void {
    if (this.judge()) return;
    this.ai.markShown(fieldKey);
  }

  /** "Copy to comment": records `copied` and returns the text for the comment box (null if none). */
  copy(fieldKey: string): string | null {
    if (this.readOnlyFor(fieldKey)) return null;
    return this.ai.copied(fieldKey);
  }

  /** After a comment on the field was saved (wired with the comment save of T-20). */
  commentSaved(fieldKey: string, commentId: number): void {
    this.ai.commentSaved(fieldKey, commentId);
  }

  /**
   * FR-10: the optional reason to ask before this green write (a field key, or `*` for Check all), or null. Only an
   * Assessed IRL / IUL that is not green yet, reported 2+ levels above the AI's available level, and with no
   * reason stored on this result. Check all asks for the first such field (a result has one level field).
   */
  reasonAsk(key: string): AiReasonAsk | null {
    if (this.readOnly()) return null;
    for (const field of this.fields().values()) {
      if (key !== ALL && field.key !== key) continue;
      // Already green (round 2: a carried green counts, `effectiveValidated`): nothing to validate, nothing to ask.
      if (!isAssessed(field) || !this.actionable(field.key) || isGreen(field) || this.reasonGiven.has(field.key)) continue;
      const reportedLevel = reportedLevelOf(field);
      const ai = this.ai.availableView(field.key);
      if (!needsReason(field.key, reportedLevel, ai) || ai?.valueKind !== 'level') continue;
      return { fieldKey: field.key, aiLevel: ai.suggestedValue, reportedLevel: reportedLevel! };
    }
    return null;
  }

  /**
   * Posts `validated_above_ai`; `true` once stored. An empty reason posts nothing (the server refuses it,
   * `checkAboveAi` `reason_not_one_line`) and returns `false`. The page validates either way.
   */
  async recordReason(ask: AiReasonAsk, reason: string): Promise<boolean> {
    const text = normalizeReason(reason);
    if (text === '') return false;
    const stored = await this.ai.validatedAbove(ask.fieldKey, ask.reportedLevel, text);
    if (stored) this.reasonGiven.add(ask.fieldKey);
    return stored;
  }

  private reportedFor(fieldKey: string): AiReported {
    if (fieldKey === RESULT_TYPE)
      return reportedCategory(this.fields().get(RESULT_TYPE), this.review.view());
    if (fieldKey === USE_ACTORS) {
      const fields = this.fields();
      const pick = (key: string) => fields.get(key);
      return reportedUseRows(
        {
          actors: pick(USE_ACTORS)?.value,
          organizations: pick(USE_ORGANIZATIONS)?.value,
          measures: pick(USE_MEASURES)?.value,
        },
        flatLabels(pick(USE_ACTORS), pick(USE_ORGANIZATIONS), pick(USE_MEASURES)),
      );
    }
    return null;
  }
}

/** The page provides both: the suggestions store and this hook, per Review page. */
export const REVIEW_AI_PROVIDERS = [AiSuggestionsStore, ReviewAiHook];

/** The reported result type as a name: its label from Reporting, else the header's result type, else the raw value. */
export function reportedCategory(
  field: AssessmentField | undefined,
  view: AssessmentView | null,
): string | null {
  if (field === undefined || field.value === null || field.value === undefined) return null;
  const id = String(field.value);
  for (const list of Object.values(field.labels ?? {})) {
    const name = list[id];
    if (typeof name === 'string' && name.trim() !== '') return name;
  }
  if (view && view.header.resultType.key === id) return view.header.resultType.label;
  return typeof field.value === 'string' || typeof field.value === 'number' ? id : null;
}

/** All control-list labels of the given fields as one id → name map (what `reportedUseRows` reads). */
export function flatLabels(...fields: (AssessmentField | undefined)[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of fields) {
    for (const list of Object.values(f?.labels ?? {})) {
      for (const [id, name] of Object.entries(list)) if (typeof name === 'string') out[id] = name;
    }
  }
  return out;
}
