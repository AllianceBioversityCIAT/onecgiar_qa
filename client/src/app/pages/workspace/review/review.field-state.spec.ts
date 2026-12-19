// @akili-spec assessment/step-1-assessment
import { AssessmentField, AssessmentView, TOC_SECTION_KEY } from '../../../core/api/assessment.models';
import { comment, field, viewFixture } from './review.api-fixture';
import { FIELD_STATE_CASES } from './review.field-state-fixture';
import { toReviewVm } from './review.mapper';
import { threadItem } from './review.round2-fixture';

/*
 * T1 parity: the Review page counts, blocks and marks each field of the table exactly as `fieldState` says. A surface
 * that rebuilds the rule on its own (F-009, F-029, P2-4138) turns one of these red.
 */
const ME = 1053;

describe('Review page ↔ fieldState parity (T1)', () => {
  for (const c of FIELD_STATE_CASES) {
    describe(c.name, () => {
      const view = (key: string) =>
        viewFixture({ round: c.reader.round, leadScope: c.reader.scope, sections: [{ key, label: 'Section', fields: [c.field] }], other: [] });
      const assessed = c.expect.mark !== null;

      it('section pending, progress, Finish refusal and the card mark', () => {
        const vm = toReviewVm(view('general_information'), true, ME, c.reader.mode);
        if (c.expect.hiddenWhenEmpty) {
          // F-033: the only field is hidden, so the section goes too and nothing asks for attention.
          expect(vm.sections).toEqual([]);
          expect(vm.total).toBe(0);
          return;
        }
        const [section] = vm.sections;
        expect(section.open).toBe(assessed && !c.expect.handled ? 1 : 0);
        expect(vm.total).toBe(c.expect.counted ? 1 : 0);
        expect(vm.resolved).toBe(c.expect.counted && c.expect.handled ? 1 : 0);
        expect(vm.finishBlockedBy.length).toBe(c.expect.blocksFinish ? 1 : 0);
        const kinds = section.fields[0].states.map((s) => s.kind);
        const marks = kinds.filter((k) => k === 'ok' || k === 'not' || k === 'com');
        expect(marks).toEqual(
          c.expect.mark === 'validated' ? ['ok'] : c.expect.mark === 'not_validated' ? ['not'] : c.expect.mark === 'commented' ? ['com'] : [],
        );
      });

      it('the ToC "N reviewed"', () => {
        const vm = toReviewVm(view(TOC_SECTION_KEY), true, ME, c.reader.mode);
        expect(vm.sections[0].toc?.reviewed).toBe(assessed && c.expect.tocReviewed ? 1 : 0);
      });
    });
  }
});

// @akili-spec changes/round-one-finish-all-fields
// T-5 (RFA-R-2, RFA-R-3, RFA-NFR-1, DD-3, DD-5): in round 1 with step 1 open the page lists, before the click, every
// shown Assessed field not reviewed (the set the server's sign-off names); the show rules stay as they were.
describe('Round 1 Finish scope: every shown Assessed field (changes/round-one-finish-all-fields, T-5)', () => {
  const section = (key: string, fields: AssessmentField[]) => ({ key, label: key, fields });
  const viewOf = (sections: ReturnType<typeof section>[], over: Partial<AssessmentView> = {}) => viewFixture({ sections, other: [], ...over });
  /** The keys of the cards drawn on the page (the ToC section draws none here: its fields are asserted by the blocked list). */
  const cardIds = (view: AssessmentView, allAssessedAsked = false) =>
    toReviewVm(view, true, ME, 'assessor', allAssessedAsked).sections.flatMap((s) => s.fields.map((f) => f.id));
  const named = (view: AssessmentView, allAssessedAsked = false) =>
    toReviewVm(view, true, ME, 'assessor', allAssessedAsked).finishBlockedFields.map((f) => f.key);
  const KEY = 'general.optional';
  const general = (f: AssessmentField, over: Partial<AssessmentView> = {}) => viewOf([section('general_information', [f])], over);

  describe('RFA-R-2: the footer names a non-core field before the click', () => {
    it('an empty but required non-core grey field blocks Finish', () => {
      const vm = toReviewVm(general(field({ key: KEY, label: 'Optional one', required: true, value: null })), true, ME, 'assessor');
      expect(vm.finishBlockedBy).toEqual(['Optional one']);
      expect(vm.finishBlockedFields).toEqual([{ key: KEY, label: 'Optional one' }]);
      expect(vm.finishTo).toBe('');
    });

    it('a core and a non-core grey field: both are named, in page order (scenario "Footer before the click")', () => {
      const view = viewOf([
        section('general_information', [
          field({ key: 'general.title', label: 'Title of Result', core: true }),
          field({ key: 'general.description', label: 'Description of Result', value: 'A text' }),
        ]),
      ]);
      expect(toReviewVm(view, true, ME, 'assessor').finishBlockedBy).toEqual(['Title of Result', 'Description of Result']);
    });

    it('approving or commenting one removes it from the list (the same view model rebuilt, no reload)', () => {
      const core = field({ key: 'general.title', label: 'Title of Result', core: true });
      const other = field({ key: 'general.description', label: 'Description of Result' });
      const by = (a: AssessmentField, b: AssessmentField) =>
        toReviewVm(viewOf([section('general_information', [a, b])]), true, ME, 'assessor').finishBlockedBy;
      expect(by(core, other)).toEqual(['Title of Result', 'Description of Result']);
      expect(by(core, { ...other, validated: true })).toEqual(['Title of Result']);
      expect(by(core, { ...other, comments: [comment({ fieldKey: 'general.description' })] })).toEqual(['Title of Result']);
    });

    it('a hidden empty optional field is not listed and stays hidden (the mapper scope is untouched)', () => {
      const view = general(field({ key: KEY, label: 'Optional one', required: false, value: null }));
      expect(cardIds(view)).toEqual([]);
      expect(named(view)).toEqual([]);
    });

    it('a view field is never listed', () => {
      expect(named(general(field({ key: KEY, label: 'Context', mode: 'view', required: true, value: null })))).toEqual([]);
    });
  });

  describe('RFA-R-3: the other readers read what they read before', () => {
    const view = (round: 1 | 2, scope?: 'core' | 'all') =>
      viewOf(
        [
          section('general_information', [
            field({ key: 'general.title', label: 'Title of Result', core: true, effectiveValidated: false }),
            field({ key: 'general.description', label: 'Description of Result', actionable: true, effectiveValidated: false }),
          ]),
        ],
        { round, leadScope: scope },
      );

    it.each<[string, AssessmentView, 'lead' | 'tpb' | 'assessor', boolean, readonly string[]]>([
      ['round-2 Lead, core scope: core only', view(2, 'core'), 'lead', false, ['Title of Result']],
      ['round-2 Lead, absent scope: core only', view(2), 'lead', false, ['Title of Result']],
      ['round-2 Lead, all scope: every field (as before)', view(2, 'all'), 'lead', false, ['Title of Result', 'Description of Result']],
      ['round-2 TPB: nothing escalated, nothing blocks', view(2, 'all'), 'tpb', false, []],
      ['Admin after the close (step 1 closed or unknown): core only, as before', view(1), 'assessor', true, ['Title of Result']],
      ['round 1, step open: every field', view(1), 'assessor', false, ['Title of Result', 'Description of Result']],
    ])('%s', (_name, v, mode, closed, expected) => {
      expect(toReviewVm(v, true, ME, mode, closed).finishBlockedBy).toEqual(expected);
    });
  });

  // DD-5: the case table of `server/src/assessment/assessment-rules.spec.ts` (`drawnOnPage`, commit 015e4861), copied with
  // the same expected value per input. "drawn" is what the page draws AND, for a grey field, what its footer names.
  describe('DD-5 parity with the server `drawnOnPage` (RFA-NFR-1)', () => {
    const optional = (value: unknown, over: Partial<AssessmentField> = {}) =>
      field({ key: KEY, label: 'Optional one', required: false, value: value as never, ...over });
    const drawnAndNamed = (f: AssessmentField) => {
      const view = general(f);
      return { cards: cardIds(view), names: named(view) };
    };

    describe('rule 2: an optional field is dropped only when the page reads it as empty', () => {
      it.each<[string, unknown, boolean]>([
        ['null', null, false],
        ['undefined', undefined, false],
        ['empty string', '', false],
        ['empty list', [], false],
        ['whitespace string', '   ', true],
        ['zero', 0, true],
        ['false', false, true],
        ['true', true, true],
        ['plain text', 'a value', true],
        ['[null]', [null], false],
        ["['']", [''], false],
        ['[[]]', [[]], false],
        ['[{}, null]', [{}, null], false],
        ['[{ a: [null] }]', [{ a: [null] }], true],
        ['[null, null]', [null, null], true],
        ['[[null]]', [[null]], true],
        ['list of one blank object', [{}], false],
        ['list of blank-subfield objects', [{ a: null, b: '' }, { c: [] }], false],
        ['list with a nested blank entry', [{ a: [{ b: null }] }], false],
        ['list with one filled entry', [{ a: 1 }], true],
        ['list of 2 scalars', ['x', 'y'], true],
        ['object', { a: 1 }, true],
        ['empty object', {}, true],
      ])('%s -> drawn: %s', (_name, value, expected) => {
        const { cards, names } = drawnAndNamed(optional(value));
        expect(cards).toEqual(expected ? [KEY] : []);
        expect(names).toEqual(expected ? [KEY] : []);
      });

      // Amended 2026-12-19 (design 6.2, Santi, T-1 gate): the page compares the FORMATTED text with '—' (`emptyAndOptional`), so a
      // value that is literally the dash, or a select id whose label is the dash (`labelOf`), reads as empty too. Same rows and
      // expected values as the server's amended block in `assessment-rules.spec.ts` (T-4): [name, value, labels, drawn?].
      const LABELS = {
        tag_levels: { '0': '—', '1': 'Score 1', '2': null },
        other_list: { '7': '—' },
      };
      it.each<[string, unknown, Record<string, Record<string, string | null>> | null, boolean]>([
        ['scalar dash, no labels', '—', null, false],
        ['scalar dash, labels that do not list it (labelOf returns the id)', '—', LABELS, false],
        ['scalar dash among other text', 'a — b', null, true],
        ['hyphen is not the dash', '-', null, true],
        ['select id (number) whose label is the dash', 0, LABELS, false],
        ['select id (string) whose label is the dash', '0', LABELS, false],
        ['select id whose label is the dash in another list of the field', 7, LABELS, false],
        ['select id with a real label', 1, LABELS, true],
        ['select id with no label (the id itself)', 5, LABELS, true],
        ['select id whose label is null (labelOf skips it)', 2, LABELS, true],
        ['the same id with no labels is just a number', 0, null, true],
        ['list of one scalar dash', ['—'], null, false],
        ['list of one select id whose label is the dash', [0], LABELS, false],
        ['list of one select id with a real label', [1], LABELS, true],
        ['list of one dash beside a blank entry (blank entries are dropped)', [{}, '—'], null, false],
        ['list of two dashes', ['—', '—'], null, true],
        ['list of two select ids labelled with the dash', [0, 0], LABELS, true],
        ['list of one object holding a dash', [{ a: '—' }], null, true],
        ['object holding a dash', { a: '—' }, null, true],
      ])('%s -> drawn: %s', (_name, value, labels, expected) => {
        const { cards, names } = drawnAndNamed(optional(value, { labels }));
        expect(cards).toEqual(expected ? [KEY] : []);
        expect(names).toEqual(expected ? [KEY] : []);
      });

      it('notApplicable drops an optional field even with a value', () => {
        expect(drawnAndNamed(optional('x', { notApplicable: true }))).toEqual({ cards: [], names: [] });
      });

      it('notApplicable and empty: dropped', () => {
        expect(drawnAndNamed(optional(null, { notApplicable: true }))).toEqual({ cards: [], names: [] });
      });

      it('`required` undefined is required: an empty field is drawn (J-7)', () => {
        expect(drawnAndNamed(field({ key: KEY, label: 'Optional one', value: null }))).toEqual({ cards: [KEY], names: [KEY] });
      });

      it('`required` true: an empty field is drawn', () => {
        expect(drawnAndNamed(field({ key: KEY, label: 'Optional one', required: true, value: null }))).toEqual({ cards: [KEY], names: [KEY] });
      });

      it('`required` true and notApplicable: drawn', () => {
        expect(drawnAndNamed(field({ key: KEY, label: 'Optional one', required: true, notApplicable: true, value: null }))).toEqual({ cards: [KEY], names: [KEY] });
      });
    });

    describe('rule 1: a field that stays on the page is never dropped', () => {
      const stay = (over: Partial<AssessmentField>) => field({ key: KEY, label: 'Optional one', value: null, required: false, ...over });
      const changed = { detectedAt: '2026-12-03T10:00:00.000Z' };

      it('core Assessed field, empty and optional', () => {
        expect(drawnAndNamed(stay({ core: true }))).toEqual({ cards: [KEY], names: [KEY] });
      });

      it('a live comment: drawn, and reviewed (so not named)', () => {
        expect(drawnAndNamed(stay({ comments: [comment({ fieldKey: KEY })] }))).toEqual({ cards: [KEY], names: [] });
      });

      it('a withdrawn-only comment stays on the page and is NOT reviewed (J-9)', () => {
        const withdrawn = comment({ fieldKey: KEY, state: 'withdrawn', withdrawnAt: '2026-11-12T11:00:00.000Z' });
        expect(drawnAndNamed(stay({ comments: [withdrawn] }))).toEqual({ cards: [KEY], names: [KEY] });
      });

      it('a non-empty thread', () => {
        expect(drawnAndNamed(stay({ thread: [threadItem()] }))).toEqual({ cards: [KEY], names: [KEY] });
      });

      it('changedInReporting, also on an empty optional field', () => {
        expect(drawnAndNamed(stay({ changedInReporting: changed }))).toEqual({ cards: [KEY], names: [KEY] });
      });

      it('changedInReporting on a notApplicable optional field', () => {
        expect(drawnAndNamed(stay({ notApplicable: true, changedInReporting: changed }))).toEqual({ cards: [KEY], names: [KEY] });
      });

      it('a comment on a notApplicable optional field: drawn, reviewed', () => {
        expect(drawnAndNamed(stay({ notApplicable: true, comments: [comment({ fieldKey: KEY })] }))).toEqual({ cards: [KEY], names: [] });
      });
    });

    describe('which keys come back', () => {
      it('only Assessed keys, in view order across sections (a View field is drawn but never asked)', () => {
        const view = viewOf([
          section('general_information', [
            field({ key: 'general.title', label: 'Title', core: true, required: true }),
            field({ key: 'general.note', label: 'Note', mode: 'view', value: 'x' }),
          ]),
          section('evidence', [field({ key: 'evidence.link', label: 'Link', required: true })]),
        ]);
        expect(named(view)).toEqual(['general.title', 'evidence.link']);
      });

      it('no section: none', () => {
        expect(named(viewOf([]))).toEqual([]);
      });

      it('the rule reads each field on its own (an empty optional beside a filled one)', () => {
        const view = viewOf([
          section('general_information', [
            field({ key: 'a', label: 'A', required: false, value: null }),
            field({ key: 'b', label: 'B', required: false, value: 'x' }),
            field({ key: 'c', label: 'C', required: true, value: null }),
          ]),
        ]);
        expect(named(view)).toEqual(['b', 'c']);
      });
    });

    describe('rule 3: the ToC branch', () => {
      const PLANNED = 'toc.planned_result';
      const NARRATIVE = 'toc.narrative';
      const FINANCIAL = 'toc.program_invested_financial_resources';
      const ENTRIES = 'toc.entries';
      const PROGRAMS = 'contributors.science_programs';
      const tocWith = (planned: unknown, over: Record<string, Partial<AssessmentField>> = {}): AssessmentView =>
        viewOf([
          section(TOC_SECTION_KEY, [
            field({ key: PLANNED, label: PLANNED, required: true, value: planned as never, ...over[PLANNED] }),
            field({ key: FINANCIAL, label: FINANCIAL, required: true, value: 'x', ...over[FINANCIAL] }),
            field({ key: NARRATIVE, label: NARRATIVE, required: true, value: 'x', ...over[NARRATIVE] }),
            field({ key: ENTRIES, label: ENTRIES, required: true, value: [{ a: 1 }], ...over[ENTRIES] }),
            field({ key: PROGRAMS, label: PROGRAMS, required: true, value: [{ a: 1 }] }),
          ]),
        ]);

      it.each<[string, unknown]>([
        ['"Yes"', 'Yes'],
        ['true', true],
        ['1', 1],
        ['"1"', '1'],
        ['" yes " (trimmed, lower-cased)', ' yes '],
        ['"TRUE"', 'TRUE'],
      ])('Yes (%s) drops the No-branch questions and keeps entries', (_n, v) => {
        expect(named(tocWith(v))).toEqual([PLANNED, ENTRIES, PROGRAMS]);
      });

      it.each<[string, unknown]>([
        ['"No"', 'No'],
        ['false', false],
        ['0', 0],
        ['"0"', '0'],
        ['"FALSE"', 'FALSE'],
      ])('No (%s) drops the entries and keeps the No-branch questions', (_n, v) => {
        expect(named(tocWith(v))).toEqual([PLANNED, FINANCIAL, NARRATIVE, PROGRAMS]);
      });

      it.each<[string, unknown]>([
        ['null', null],
        ['undefined', undefined],
        ['empty string', ''],
        ['"maybe"', 'maybe'],
        ['2', 2],
      ])('an unknown answer (%s) drops nothing', (_n, v) => {
        expect(named(tocWith(v))).toEqual([PLANNED, FINANCIAL, NARRATIVE, ENTRIES, PROGRAMS]);
      });

      it('no toc.planned_result field in the view: drops nothing', () => {
        const view = viewOf([
          section(TOC_SECTION_KEY, [
            field({ key: NARRATIVE, label: NARRATIVE, required: true, value: 'x' }),
            field({ key: ENTRIES, label: ENTRIES, required: true, value: [{ a: 1 }] }),
          ]),
        ]);
        expect(named(view)).toEqual([NARRATIVE, ENTRIES]);
      });

      it('the answer is read from the field whatever its mode', () => {
        expect(named(tocWith('Yes', { [PLANNED]: { mode: 'view' } }))).toEqual([ENTRIES, PROGRAMS]);
      });

      // The server row `a dropped question with a live comment stays (staysOnPage, :246-247)` (`assessment-rules.spec.ts`,
      // `drawnOnPage` contains NARRATIVE). A live-commented question is reviewed, so the footer (`named`) never lists it and
      // cannot show it is drawn: the page's ToC section (`toc.groups`) does. The first card of a ToC field carries its key as
      // `id` (the next ones read `key#n`). Same expected value as the server's: drawn.
      it('a dropped question with a live comment stays (drawn on the page, not named: it is reviewed)', () => {
        const view = tocWith('Yes', { [NARRATIVE]: { comments: [comment({ fieldKey: NARRATIVE })] } });
        const toc = toReviewVm(view, true, ME, 'assessor').sections.find((s) => s.isToc)?.toc;
        const drawn = (toc?.groups ?? []).flatMap((g) => g.items.map((i) => i.id)).filter((id) => !id.includes('#'));
        // NARRATIVE stays; FINANCIAL (same Yes drop, no comment) is gone, so this read tells a drawn field from a dropped one.
        expect(drawn).toEqual([PLANNED, NARRATIVE, ENTRIES, PROGRAMS]);
        expect(named(view)).toEqual([PLANNED, ENTRIES, PROGRAMS]);
      });

      it('a dropped question with a withdrawn-only comment stays (and is not reviewed)', () => {
        const withdrawn = [comment({ fieldKey: NARRATIVE, state: 'withdrawn', withdrawnAt: '2026-11-12T11:00:00.000Z' })];
        expect(named(tocWith('Yes', { [NARRATIVE]: { comments: withdrawn } }))).toContain(NARRATIVE);
      });

      it('a dropped question with a thread stays', () => {
        expect(named(tocWith('No', { [ENTRIES]: { thread: [threadItem()] } }))).toContain(ENTRIES);
      });

      it('a dropped question changed in Reporting stays', () => {
        expect(named(tocWith('Yes', { [FINANCIAL]: { changedInReporting: { detectedAt: '2026-12-03T10:00:00.000Z' } } }))).toContain(FINANCIAL);
      });

      it('a dropped core question stays', () => {
        expect(named(tocWith('No', { [ENTRIES]: { core: true } }))).toContain(ENTRIES);
      });

      it('a ToC field that is empty and optional is NOT dropped by emptiness (the ToC section skips rule 2)', () => {
        const view = viewOf([
          section(TOC_SECTION_KEY, [
            field({ key: PLANNED, label: PLANNED, required: true, value: null }),
            field({ key: NARRATIVE, label: NARRATIVE, required: false, value: null }),
            field({ key: 'toc.other_question', label: 'toc.other_question', required: false, notApplicable: true, value: null }),
          ]),
        ]);
        expect(named(view)).toEqual([PLANNED, NARRATIVE, 'toc.other_question']);
      });

      it('the branch is not applied outside the ToC section', () => {
        const toc = tocWith('Yes');
        const view = { ...toc, sections: [...toc.sections, section('other', [field({ key: NARRATIVE, label: NARRATIVE, required: true, value: 'x' })])] };
        expect(named(view)).toContain(NARRATIVE);
      });
    });
  });
});
