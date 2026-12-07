// @akili-spec bugfix/ai-reason-level-number
import { Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AiRunStore } from '../ai-suggestions/ai-run.store.js';
import type {
  AiSuggestionItem,
  AiSuggestionStore,
} from '../ai-suggestions/ai-suggestion.store.js';
import type { AuthenticatedUser } from '../users/current-user.cache.js';
import { RoleCode } from '../users/permissions.js';
import { AiEventInvalidError } from './ai-suggestions.errors.js';
import { AiSuggestionsService } from './ai-suggestions.service.js';
import type { AiUsageRow, AiUsageStore } from './ai-usage.store.js';
import type { AssessmentService } from './assessment.service.js';
import type { AssessmentStore } from './assessment.store.js';
import type { AiSuggestionEventBody } from './dto/ai-suggestion-event.body.js';

// The AI event route reads the level NUMBER of a level field from the
// snapshot (never from the worker's `reportedValue`, an option id) and only
// in the cases that need it (design DD-3, DD-5). Fakes stand at the edges:
// `AssessmentService` (scope + snapshot values), the item store, the usage
// store. Expected values are written out.

const IRL = 'innovation_dev.readiness_level';
const IUL = 'innovation_use.use_level.innovation_use_level';
const GENDER = 'general.gender_tag';
const MEMBERSHIP_ID = 77;
const SUGGESTION = 'a'.repeat(32);
const PROMPT = 'v2-1.0.0';

const user = { id: 1 } as unknown as AuthenticatedUser;

function itemOf(
  fieldKey: string,
  over: Record<string, unknown> = {},
): AiSuggestionItem {
  return {
    fieldKey,
    suggestionId: SUGGESTION,
    status: 'available',
    signal: 'amber',
    promptVersion: PROMPT,
    suggestedValue: 4,
    reportedValue: 18,
    explanation: 'The evidence supports level 4.',
    ...over,
  } as unknown as AiSuggestionItem;
}

function build(options: {
  item: AiSuggestionItem;
  snapshotValues?: Record<string, unknown> | Error;
}) {
  const snapshotValuesFor = vi.fn(() => {
    const values = options.snapshotValues ?? {};
    return values instanceof Error
      ? Promise.reject(values)
      : Promise.resolve(values);
  });
  const membership = {
    membershipId: MEMBERSHIP_ID,
    resultCode: 31823,
    resultTypeKey: 'policy_change',
    programId: 1,
    round: 1,
    status: 'pending',
    ended: false,
    endReason: null,
    snapshotSk: 'SNAP#2026#1',
  };
  const assessments = {
    resolveForAi: vi.fn(() =>
      Promise.resolve({
        timeline: { id: 1 },
        access: {
          reviewerRows: [
            {
              role: RoleCode.ASSESSOR,
              round: 1,
              audience: 'assessors',
              resultTypes: 'all',
              programs: { mode: 'all', excluded: [] },
            },
          ],
          admin: false,
          disabledRoles: [],
        },
        stepPosition: 1,
        membership,
        config: [
          {
            resultTypeKey: 'policy_change',
            fieldKey: options.item.fieldKey,
            visibility: 'assessed',
            isCore: false,
            isAiInput: false,
          },
        ],
      }),
    ),
    snapshotValuesFor,
  };
  const rows: AiUsageRow[] = [];
  const usage = {
    record: vi.fn((row: AiUsageRow) => {
      rows.push(row);
      return Promise.resolve('inserted' as const);
    }),
  };
  const suggestions: AiSuggestionStore = {
    listForSnapshot: vi.fn(() => Promise.resolve([options.item])),
  };
  const service = new AiSuggestionsService(
    assessments as unknown as AssessmentService,
    suggestions,
    usage as unknown as AiUsageStore,
    {} as AssessmentStore,
    {} as AiRunStore,
    () => new Date('2026-12-06T10:00:00Z'),
  );
  const send = (event: AiSuggestionEventBody) =>
    service.record(user, 1, 31823, SUGGESTION, event);
  return { send, rows, snapshotValuesFor };
}

const aboveAi = (validatedLevel: number): AiSuggestionEventBody =>
  ({
    action: 'validated_above_ai',
    aiLevel: 4,
    validatedLevel,
    reason: 'evidence holds',
  }) as AiSuggestionEventBody;

afterEach(() => {
  vi.restoreAllMocks();
});

describe('AiSuggestionsService.record reads the level from the snapshot', () => {
  // FR-4 Scenario: Shown on 31823 (item holds 18, snapshot level 7).
  it('records shown on IRL with the snapshot level 7 when the item holds 18', async () => {
    const t = build({
      item: itemOf(IRL),
      snapshotValues: { 'innovation_dev.readiness_level_number': 7 },
    });

    await t.send({ action: 'shown' } as AiSuggestionEventBody);

    expect(t.rows).toEqual([
      expect.objectContaining({
        action: 'shown',
        fieldKey: IRL,
        aiLevel: 4,
        reportedLevel: 7,
      }),
    ]);
    expect(t.snapshotValuesFor).toHaveBeenCalledTimes(1);
  });

  it('records shown on IUL with the IUL level number', async () => {
    const t = build({
      item: itemOf(IUL, { suggestedValue: 2, reportedValue: 6 }),
      snapshotValues: {
        'innovation_use.use_level.innovation_use_level_number': 5,
        'innovation_dev.readiness_level_number': 9,
      },
    });

    await t.send({ action: 'shown' } as AiSuggestionEventBody);

    expect(t.rows).toEqual([
      expect.objectContaining({ aiLevel: 2, reportedLevel: 5 }),
    ]);
  });

  it('records shown with a null level when the snapshot has no number (FR-2)', async () => {
    const t = build({ item: itemOf(IRL), snapshotValues: {} });

    await t.send({ action: 'shown' } as AiSuggestionEventBody);

    expect(t.rows).toEqual([
      expect.objectContaining({ aiLevel: 4, reportedLevel: null }),
    ]);
  });

  // FR-3 Scenario: Reason for a real gap is stored.
  it('stores validated_above_ai when the validated level is the snapshot level, not the stored 18', async () => {
    const t = build({
      item: itemOf(IRL),
      snapshotValues: { 'innovation_dev.readiness_level_number': 7 },
    });

    await t.send(aboveAi(7));

    expect(t.rows).toEqual([
      expect.objectContaining({
        action: 'validated_above_ai',
        aiLevel: 4,
        validatedLevel: 7,
        reason: 'evidence holds',
      }),
    ]);
  });

  // FR-3 Scenario: Client sends a level the snapshot does not hold.
  it('refuses a validated level the snapshot does not hold, read from the snapshot not the request', async () => {
    const t = build({
      item: itemOf(IRL),
      snapshotValues: { 'innovation_dev.readiness_level_number': 7 },
    });

    await expect(t.send(aboveAi(8))).rejects.toMatchObject({
      rule: 'reported_level_mismatch',
    });
    expect(t.rows).toEqual([]);
  });

  it('copied reads no snapshot', async () => {
    const t = build({ item: itemOf(IRL) });

    await t.send({ action: 'copied' } as AiSuggestionEventBody);

    expect(t.rows).toEqual([expect.objectContaining({ action: 'copied' })]);
    expect(t.snapshotValuesFor).toHaveBeenCalledTimes(0);
  });

  it('shown on a field that is not a level field reads no snapshot and keeps the stored item levels', async () => {
    const t = build({
      item: itemOf(GENDER, { suggestedValue: 1, reportedValue: 2 }),
    });

    await t.send({ action: 'shown' } as AiSuggestionEventBody);

    expect(t.rows).toEqual([
      expect.objectContaining({
        action: 'shown',
        fieldKey: GENDER,
        aiLevel: 1,
        reportedLevel: 2,
      }),
    ]);
    expect(t.snapshotValuesFor).toHaveBeenCalledTimes(0);
  });

  describe('snapshot miss (DD-3)', () => {
    it('refuses validated_above_ai, records shown with null, and logs one error per event', async () => {
      const error = vi
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => undefined);
      const miss = new Error('assessment_snapshot_missing');
      const t = build({ item: itemOf(IRL), snapshotValues: miss });

      const refused = await t.send(aboveAi(7)).catch((e: unknown) => e);
      expect(refused).toBeInstanceOf(AiEventInvalidError);
      expect(refused).toMatchObject({ rule: 'reported_level_mismatch' });
      expect(t.rows).toEqual([]);
      expect(error).toHaveBeenCalledTimes(1);
      expect(error).toHaveBeenCalledWith(
        `ai_level_snapshot_missing membership=${MEMBERSHIP_ID}`,
      );

      error.mockClear();
      await t.send({ action: 'shown' } as AiSuggestionEventBody);
      expect(t.rows).toEqual([
        expect.objectContaining({ action: 'shown', reportedLevel: null }),
      ]);
      expect(error).toHaveBeenCalledTimes(1);
      expect(error).toHaveBeenCalledWith(
        `ai_level_snapshot_missing membership=${MEMBERSHIP_ID}`,
      );
    });
  });
});
