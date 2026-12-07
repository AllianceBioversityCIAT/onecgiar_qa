// @akili-spec assessment/ai-suggestions
import { describe, expect, it } from 'vitest';
import type { ConfigItem } from '../admin-config/field-config/field-config-diff.js';
import {
  AI_LEVEL_FIELDS,
  AI_LEVEL_NUMBER_KEYS,
  aiRunIdOf,
  eligibleFields,
  reportedLevelFrom,
} from './ai-config.js';

const item = (
  fieldKey: string,
  over: Partial<ConfigItem> = {},
): ConfigItem => ({
  resultTypeKey: 'innovation_dev',
  fieldKey,
  visibility: 'assessed',
  isCore: false,
  isAiInput: true,
  ...over,
});

describe('eligibleFields (FR-1)', () => {
  it('keeps the Assessed production fields, in production order', () => {
    expect(
      eligibleFields([
        item('innovation_dev.readiness_level'),
        item('general.climate_tag'),
        item('general.gender_tag'),
      ]),
    ).toEqual([
      'general.gender_tag',
      'general.climate_tag',
      'innovation_dev.readiness_level',
    ]);
  });

  it('ignores the AI input flag: an Assessed field counts, marked or not', () => {
    expect(
      eligibleFields([
        item('general.gender_tag', { isAiInput: false }),
        item('general.poverty_tag'),
      ]),
    ).toEqual(['general.gender_tag', 'general.poverty_tag']);
  });

  it('drops a View only field', () => {
    expect(
      eligibleFields([item('general.gender_tag', { visibility: 'view_only' })]),
    ).toEqual([]);
  });

  it('drops a Hidden field', () => {
    expect(
      eligibleFields([item('general.gender_tag', { visibility: 'hidden' })]),
    ).toEqual([]);
  });

  it('drops an Assessed field that is not in production (no job, no pending)', () => {
    expect(eligibleFields([item('general.title')])).toEqual([]);
  });

  it('a field the type does not have is absent from its items, so absent here', () => {
    // innovation_dev has no IUL item: no IUL job.
    expect(eligibleFields([item('innovation_dev.readiness_level')])).toEqual([
      'innovation_dev.readiness_level',
    ]);
  });
});

describe('aiRunIdOf (DD-1)', () => {
  it('is one run per load', () => {
    expect(aiRunIdOf(42)).toBe('load-42');
  });
});

describe('reportedLevelFrom (ai-reason-level-number FR-1, FR-2)', () => {
  const IRL = 'innovation_dev.readiness_level';
  const IUL = 'innovation_use.use_level.innovation_use_level';

  it('names the PRMS number key of each level field', () => {
    expect(AI_LEVEL_NUMBER_KEYS).toEqual({
      [IRL]: 'innovation_dev.readiness_level_number',
      [IUL]: 'innovation_use.use_level.innovation_use_level_number',
    });
  });

  it('maps every AI level field', () => {
    for (const key of AI_LEVEL_FIELDS) {
      expect(Object.hasOwn(AI_LEVEL_NUMBER_KEYS, key)).toBe(true);
    }
  });

  it('reads the number, not the option id', () => {
    expect(
      reportedLevelFrom(IRL, {
        [IRL]: 18,
        'innovation_dev.readiness_level_number': 7,
      }),
    ).toBe(7);
    expect(
      reportedLevelFrom(IUL, {
        [IUL]: 6,
        'innovation_use.use_level.innovation_use_level_number': 5,
      }),
    ).toBe(5);
  });

  it('keeps level 0', () => {
    expect(
      reportedLevelFrom(IRL, { 'innovation_dev.readiness_level_number': 0 }),
    ).toBe(0);
  });

  it.each([
    ['null', null],
    ['10', 10],
    ['-1', -1],
    ['7.5', 7.5],
    ["'7'", '7'],
  ])('gives null for a number of %s', (_label, value) => {
    expect(
      reportedLevelFrom(IRL, {
        [IRL]: 18,
        'innovation_dev.readiness_level_number': value,
      }),
    ).toBeNull();
  });

  it('gives null when the number key is absent, never the raw value 18', () => {
    expect(reportedLevelFrom(IRL, { [IRL]: 18 })).toBeNull();
  });

  it('gives null for a field that is not a level field', () => {
    expect(reportedLevelFrom('general.title', { 'general.title': 3 })).toBeNull();
  });
});
