import { Injectable, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { AiSuggestionsApi } from '../../../../core/api/ai-suggestions-api';
import type {
  AiSuggestionEvent,
  AiSuggestionView,
} from '../../../../core/api/ai-suggestions.models';
import type { AssessmentView } from '../../../../core/api/assessment.models';
import { field, viewFixture } from '../review.api-fixture';
import { ReviewStore } from '../review-store';
import { ReviewFieldCard } from '../review-field-card';
import { toFieldVm } from '../review.mapper';
import { RESULT_CATEGORY_VIEW, USE_NUMBERS_VIEW } from './ai-chip.indicative.fixtures';
import { REVIEW_AI_PROVIDERS, ReviewAiHook, reportedCategory } from './review-ai-hook';

const GENDER: AiSuggestionView = {
  status: 'available',
  fieldKey: 'general.gender_tag',
  suggestionId: 'g1',
  signal: 'red',
  valueKind: 'level',
  suggestedValue: 0,
  explanation: 'The evidence does not mention gender.',
  evidenceQuote: 'trained farmers',
  quoteVerified: true,
  evidenceSource: null,
  promptVersion: 'v2-1.0.0',
  modelId: 'anthropic.claude-haiku-5-5',
};

/** The Review store as the hook reads it: the loaded view and its timeline. */
@Injectable()
class FakeReviewStore {
  readonly view = signal<AssessmentView | null>(null);
  readonly timelineId = signal<number | null>(null);
  readonly mode = signal<'assessor' | 'lead' | 'tpb' | 'ppu'>('assessor');
  readonly readOnly = signal(false);
}

function setup(views: AiSuggestionView[] = [GENDER, RESULT_CATEGORY_VIEW, USE_NUMBERS_VIEW]) {
  const lists: [number, number][] = [];
  const events: AiSuggestionEvent[] = [];
  TestBed.configureTestingModule({
    providers: [
      ...REVIEW_AI_PROVIDERS,
      { provide: ReviewStore, useClass: FakeReviewStore },
      {
        provide: AiSuggestionsApi,
        useValue: {
          list: (t: number, r: number) => {
            lists.push([t, r]);
            return of(views);
          },
          sendEvent: (_t: number, _r: number, _id: string, e: AiSuggestionEvent) => {
            events.push(e);
            return of(undefined);
          },
        },
      },
    ],
  });
  const review = TestBed.inject(ReviewStore) as unknown as FakeReviewStore;
  const hook = TestBed.inject(ReviewAiHook);
  return { review, hook, lists, events };
}

const aiView = (writable = true): AssessmentView =>
  viewFixture({
    writable,
    sections: [
      {
        key: 'general_information',
        label: 'General information',
        fields: [
          field({ key: 'general.gender_tag', label: 'Gender tag', value: 1 }),
          field({
            key: 'general.result_type',
            label: 'Result type',
            value: 5,
            labels: { result_types: { '5': 'Policy change' } },
          }),
        ],
      },
      {
        key: 'innovation_use',
        label: 'Innovation use',
        fields: [
          field({
            key: 'innovation_use.current_use.actors',
            label: 'Actors',
            type: 'list',
            value: [{ actor_type: 1, how_many: 1000 }],
            labels: { actor_types: { '1': 'Farmers' } },
          }),
          field({
            key: 'innovation_use.current_use.organizations',
            label: 'Organizations',
            type: 'list',
            value: [],
          }),
          field({
            key: 'innovation_use.current_use.measures',
            label: 'Measures',
            type: 'list',
            value: [{ quantity: 40, unit_of_measure: 'hectares' }],
          }),
        ],
      },
    ],
  });

async function loaded(writable = true, views?: AiSuggestionView[]) {
  const s = setup(views);
  s.review.timelineId.set(27);
  s.review.view.set(aiView(writable));
  TestBed.tick();
  await Promise.resolve();
  await Promise.resolve();
  return s;
}

describe('ReviewAiHook (P2-3918 plan A)', () => {
  it('loads the suggestions of the result the Review page loaded, once per result', async () => {
    const { lists } = await loaded();
    expect(lists).toEqual([[27, 9890]]);
  });

  it('gives each covered field its chip, and none to a field the AI does not cover', async () => {
    const { hook } = await loaded();
    expect(hook.chip('general.gender_tag')).toMatchObject({ kind: 'available', signal: 'red' });
    expect(hook.chip('general.title')).toBeNull();
  });

  it('passes the reported category label to the result-type chip', async () => {
    const { hook } = await loaded();
    expect(hook.chip('general.result_type')).toMatchObject({
      kind: 'available',
      indicative: { kind: 'category', suggested: 'Innovation', reported: 'Policy change' },
    });
  });

  it('passes the reported use numbers (actors, organizations, measures) to the use-numbers chip', async () => {
    const { hook } = await loaded();
    const chip = hook.chip('innovation_use.current_use.actors');
    expect(chip).toMatchObject({ kind: 'available', indicative: { kind: 'use_numbers' } });
    const reported =
      chip?.kind === 'available' && chip.indicative?.kind === 'use_numbers'
        ? chip.indicative.reported
        : [];
    expect(reported.length).toBeGreaterThan(0);
  });

  it('is read only where the page is not writable (TPB, ADMIN)', async () => {
    expect((await loaded(false)).hook.readOnly()).toBe(true);
    TestBed.resetTestingModule();
    expect((await loaded(true)).hook.readOnly()).toBe(false);
  });

  it('"Copy to comment" posts copied once and returns the text; it never comments or validates (AC6)', async () => {
    const { hook, events } = await loaded();
    expect(hook.copy('general.gender_tag')).toContain('The evidence does not mention gender.');
    hook.copy('general.gender_tag');
    expect(events).toEqual([{ action: 'copied' }]);
  });

  it('round 2: no reason is asked on an IRL already green, carried green included (reads effectiveValidated)', async () => {
    const IRL = 'innovation_dev.readiness_level';
    const irl: AiSuggestionView = { ...GENDER, fieldKey: IRL, suggestionId: 's-irl', suggestedValue: 3 };
    const s = setup([irl]);
    const view = (effective: boolean) =>
      viewFixture({
        round: 2,
        sections: [{ key: 'general_information', label: 'General information', fields: [field({ key: IRL, label: 'Readiness level', type: 'number', core: true, value: 6, reportedLevel: 6, validated: false, effectiveValidated: effective, carried: effective })] }],
      });
    s.review.timelineId.set(27);
    s.review.view.set(view(true));
    TestBed.tick();
    await Promise.resolve();
    await Promise.resolve();
    expect(s.hook.reasonAsk(IRL)).toBeNull();
    expect(s.hook.reasonAsk('*')).toBeNull();
    // The same field grey still asks (the check is the green, not the field).
    s.review.view.set(view(false));
    TestBed.tick();
    expect(s.hook.reasonAsk(IRL)).not.toBeNull();
  });

  it('recordReason: a blank reason posts nothing (the server refuses it); a typed one goes as one line', async () => {
    const IRL = 'innovation_dev.readiness_level';
    const irl: AiSuggestionView = { ...GENDER, fieldKey: IRL, suggestionId: 's-irl', suggestedValue: 3 };
    const s = setup([irl]);
    s.review.timelineId.set(27);
    s.review.view.set(
      viewFixture({
        sections: [{ key: 'general_information', label: 'General information', fields: [field({ key: IRL, label: 'Readiness level', type: 'number', core: true, value: 6, reportedLevel: 6 })] }],
      }),
    );
    TestBed.tick();
    await Promise.resolve();
    await Promise.resolve();
    const ask = s.hook.reasonAsk(IRL)!;
    await expect(s.hook.recordReason(ask, ' \n ')).resolves.toBe(false);
    expect(s.events).toEqual([]);
    await expect(s.hook.recordReason(ask, 'Second\npilot')).resolves.toBe(true);
    expect(s.events).toEqual([{ action: 'validated_above_ai', aiLevel: 3, validatedLevel: 6, reason: 'Second pilot' }]);
  });

  describe('reason ask reads the reported level, never an option id (bugfix/ai-reason-reported-level)', () => {
    const IRL = 'innovation_dev.readiness_level';
    const irlView = (aiLevel: number): AiSuggestionView => ({
      ...GENDER,
      fieldKey: IRL,
      suggestionId: 's-irl',
      suggestedValue: aiLevel,
    });
    const run = async (aiLevel: number, irlField: ReturnType<typeof field>, round?: 2) => {
      const s = setup([irlView(aiLevel)]);
      s.review.timelineId.set(27);
      s.review.view.set(
        viewFixture({
          ...(round ? { round } : {}),
          sections: [{ key: 'general_information', label: 'General information', fields: [irlField] }],
        }),
      );
      TestBed.tick();
      await Promise.resolve();
      await Promise.resolve();
      return s.hook;
    };
    const base = { key: IRL, label: 'Readiness level', type: 'number' as const, core: true, validated: false, effectiveValidated: false };
    const captured = { ...base, value: 16, labels: { readiness_levels: { '16': 'Model/Early Prototype' } } };

    it('(a) a captured IRL (option id 16 with labels) is not read as level 16: no reason is asked', async () => {
      const hook = await run(2, field(captured));
      expect(hook.reasonAsk(IRL)).toBeNull();
      expect(hook.reasonAsk('*')).toBeNull();
    });

    it('(b) no member: the raw value 13 is never read as a level', async () => {
      const hook = await run(2, field({ ...base, value: 13 }));
      expect(hook.reasonAsk(IRL)).toBeNull();
    });

    it('(b2) no member: the raw value 6 against AI 3 is never read as a level', async () => {
      const hook = await run(3, field({ ...base, value: 6 }));
      expect(hook.reasonAsk(IRL)).toBeNull();
    });

    it('(c) PROD 31823: value 18 with labels, level 7 against AI 7 asks nothing', async () => {
      const hook = await run(7, field({ ...base, value: 18, labels: { readiness_levels: { '18': 'Prototype' } }, reportedLevel: 7 }));
      expect(hook.reasonAsk(IRL)).toBeNull();
    });

    it('(d) value 18 with labels, level 7 against AI 4 asks with 7', async () => {
      const hook = await run(4, field({ ...base, value: 18, labels: { readiness_levels: { '18': 'Prototype' } }, reportedLevel: 7 }));
      expect(hook.reasonAsk(IRL)).toEqual({ fieldKey: IRL, aiLevel: 4, reportedLevel: 7 });
    });

    it('(e) IUL value 6, level 5 against AI 4 asks nothing', async () => {
      const IUL = 'innovation_use.use_level.innovation_use_level';
      const s = setup([{ ...GENDER, fieldKey: IUL, suggestionId: 's-iul', suggestedValue: 4 }]);
      s.review.timelineId.set(27);
      s.review.view.set(
        viewFixture({
          sections: [{ key: 'general_information', label: 'General information', fields: [field({ ...base, key: IUL, value: 6, reportedLevel: 5 })] }],
        }),
      );
      TestBed.tick();
      await Promise.resolve();
      await Promise.resolve();
      expect(s.hook.reasonAsk(IUL)).toBeNull();
    });

    it('(f) QA-14: level 7 against an AI 3 the chip does not show (quote not verified) asks nothing', async () => {
      const s = setup([{ ...(irlView(3) as Extract<AiSuggestionView, { status: 'available' }>), quoteVerified: false }]);
      s.review.timelineId.set(27);
      s.review.view.set(
        viewFixture({
          sections: [{ key: 'general_information', label: 'General information', fields: [field({ ...base, value: 18, labels: { readiness_levels: { '18': 'Prototype' } }, reportedLevel: 7 })] }],
        }),
      );
      TestBed.tick();
      await Promise.resolve();
      await Promise.resolve();
      expect(s.hook.chip(IRL)?.kind).toBe('unavailable');
      expect(s.hook.reasonAsk(IRL)).toBeNull();
      expect(s.hook.reasonAsk('*')).toBeNull();
    });

    it('round 2: the captured field with labels asks nothing either (P-10)', async () => {
      const hook = await run(2, field(captured), 2);
      expect(hook.reasonAsk(IRL)).toBeNull();
      expect(hook.reasonAsk('*')).toBeNull();
    });
  });

  describe('round 2: the Lead (P2-3912 tramo 6)', () => {
    const IRL = 'innovation_dev.readiness_level';
    const irl: AiSuggestionView = { ...GENDER, fieldKey: IRL, suggestionId: 's-irl', suggestedValue: 3 };
    /** Gender tag core (actionable), the IRL Assessed but not core: context only for the Lead. */
    const leadView = () =>
      viewFixture({
        round: 2,
        writable: true,
        sections: [
          {
            key: 'general_information',
            label: 'General information',
            fields: [
              field({ key: 'general.gender_tag', label: 'Gender tag', core: true, value: 1, actionable: true, effectiveValidated: false }),
              field({ key: IRL, label: 'Readiness level', type: 'number', core: false, value: 6, actionable: false, effectiveValidated: false }),
            ],
          },
        ],
      });
    const leadLoaded = async () => {
      const s = setup([GENDER, irl]);
      s.review.timelineId.set(27);
      s.review.view.set(leadView());
      TestBed.tick();
      await Promise.resolve();
      await Promise.resolve();
      return s;
    };

    it('a core field keeps its chip with "Copy to comment"; a context field shows its chip read only', async () => {
      const { hook } = await leadLoaded();
      expect(hook.chip('general.gender_tag')).toMatchObject({ kind: 'available' });
      expect(hook.readOnlyFor('general.gender_tag')).toBe(false);
      expect(hook.chip(IRL)).not.toBeNull();
      expect(hook.readOnlyFor(IRL)).toBe(true);
    });

    it('no reason is asked for a context field: it is never validated (Check all covers core fields only)', async () => {
      const { hook } = await leadLoaded();
      expect(hook.reasonAsk(IRL)).toBeNull();
      expect(hook.reasonAsk('*')).toBeNull();
    });

    it('round 1: every field follows the page (readOnlyFor = readOnly)', async () => {
      const { hook } = await loaded();
      expect(hook.readOnlyFor('general.gender_tag')).toBe(false);
    });
  });

  it('TPB (P2-3916): a writable page is still read only for the AI, and no usage event goes out', async () => {
    const s = setup();
    s.review.mode.set('tpb');
    s.review.timelineId.set(27);
    s.review.view.set(aiView(true));
    TestBed.tick();
    await Promise.resolve();
    await Promise.resolve();
    expect(s.hook.readOnlyFor('general.gender_tag')).toBe(true);
    expect(s.hook.chip('general.gender_tag')).not.toBeNull();
    s.hook.shown('general.gender_tag');
    expect(s.events).toEqual([]);
  });

  it('PPU (P2-3917): the suggestions are never read and no chip is drawn', async () => {
    const s = setup();
    s.review.mode.set('ppu');
    s.review.timelineId.set(27);
    s.review.view.set(aiView(true));
    TestBed.tick();
    await Promise.resolve();
    expect(s.lists).toEqual([]);
    expect(s.hook.chip('general.gender_tag')).toBeNull();
  });

  it('shown is posted once per suggestion', async () => {
    const { hook, events } = await loaded();
    hook.shown('general.gender_tag');
    hook.shown('general.gender_tag');
    expect(events).toEqual([{ action: 'shown' }]);
  });
});

describe('reportedCategory', () => {
  it("prefers Reporting's label, then the header type, then the raw value", () => {
    const view = viewFixture();
    expect(
      reportedCategory(
        field({
          key: 'general.result_type',
          label: 'R',
          value: 5,
          labels: { t: { '5': 'Innovation development' } },
        }),
        view,
      ),
    ).toBe('Innovation development');
    expect(
      reportedCategory(
        field({ key: 'general.result_type', label: 'R', value: 'policy_change' }),
        view,
      ),
    ).toBe('Policy change');
    expect(
      reportedCategory(field({ key: 'general.result_type', label: 'R', value: 7 }), view),
    ).toBe('7');
    expect(
      reportedCategory(field({ key: 'general.result_type', label: 'R', value: null }), view),
    ).toBeNull();
  });
});

describe('Review field card AI slot', () => {
  it('renders the chip when the page gives one, and nothing otherwise', async () => {
    TestBed.configureTestingModule({});
    const fixture = TestBed.createComponent(ReviewFieldCard);
    fixture.componentRef.setInput(
      'field',
      toFieldVm(field({ key: 'general.gender_tag', label: 'Gender tag', value: 1 }), true),
    );
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('qa-ai-chip')).toBeNull();

    fixture.componentRef.setInput('aiChip', {
      kind: 'pending',
      fieldKey: 'general.gender_tag',
      label: 'Suggestion in progress',
    });
    fixture.detectChanges();
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('qa-ai-chip')?.textContent).toContain(
      'Suggestion in progress',
    );
  });
});
