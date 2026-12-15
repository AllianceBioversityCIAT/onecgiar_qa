// @akili-spec changes/review-evidence-per-entry
import {
  BUNDLE_KEY,
  BUNDLE_LABEL_LIST,
  COMPLEMENTARY_KEY,
  complementaryElementsOf,
} from './complementary-elements.js';

const LABELS = {
  [BUNDLE_LABEL_LIST]: {
    '101': 'P-101 - Seed kit',
    '102': 'P-102 - Credit',
    '103': 'P-103 - Training',
  },
};

// `labels` falls back to LABELS only when the argument is left out: an explicit
// `undefined` must reach the function.
type Labels = Parameters<typeof complementaryElementsOf>[1];
const of = (complementary: unknown, bundle: unknown, ...labels: [Labels?]) =>
  complementaryElementsOf(
    { [COMPLEMENTARY_KEY]: complementary, [BUNDLE_KEY]: bundle },
    labels.length === 0 ? LABELS : labels[0],
  );

const entries = (n: number) => Array.from({ length: n }, (_, i) => ({ id: i }));
const bundle = (...results: unknown[]) => results.map((result) => ({ result }));

describe('complementaryElementsOf (review-evidence-per-entry FR-1, FR-2)', () => {
  describe('aligned lists', () => {
    it('pairs by position with the id and the label of each bundle entry', () => {
      expect(of(entries(3), bundle(101, 102, 103))).toEqual([
        { resultId: 101, label: 'P-101 - Seed kit' },
        { resultId: 102, label: 'P-102 - Credit' },
        { resultId: 103, label: 'P-103 - Training' },
      ]);
    });

    it('emits resultId as a number when the snapshot holds a digit string', () => {
      const out = of(entries(1), bundle('101'));
      expect(out).toEqual([{ resultId: 101, label: 'P-101 - Seed kit' }]);
      expect(typeof out![0]!.resultId).toBe('number');
    });

    it('gives [] when both lists are empty', () => {
      expect(of([], [])).toEqual([]);
    });
  });

  describe('label null, resultId kept', () => {
    it.each([
      ['labels undefined', undefined],
      ['the list missing', {}],
      ['the id missing', { [BUNDLE_LABEL_LIST]: { '999': 'Other' } }],
      ['a blank label', { [BUNDLE_LABEL_LIST]: { '101': '   ' } }],
      ['a null label', { [BUNDLE_LABEL_LIST]: { '101': null } }],
    ])('%s', (_name, labels) => {
      expect(
        of(entries(1), bundle(101), labels as Labels),
      ).toEqual([{ resultId: 101, label: null }]);
    });

    it('never reads inherited keys of the labels objects', () => {
      const own = Object.create({
        [BUNDLE_LABEL_LIST]: { '101': 'inherited list' },
      });
      expect(of(entries(1), bundle(101), own)).toEqual([
        { resultId: 101, label: null },
      ]);
      const inheritedId = {
        [BUNDLE_LABEL_LIST]: Object.create({ '101': 'inherited id' }),
      };
      expect(of(entries(1), bundle(101), inheritedId)).toEqual([
        { resultId: 101, label: null },
      ]);
    });

    it('does not break on label list ids named __proto__ or constructor', () => {
      const labels = JSON.parse(
        `{"${BUNDLE_LABEL_LIST}": {"__proto__": "x", "constructor": "y"}}`,
      );
      expect(of(entries(1), bundle(101), labels)).toEqual([
        { resultId: 101, label: null },
      ]);
    });
  });

  describe('null (no trustworthy pairing)', () => {
    it('when the bundle is absent', () => {
      expect(
        complementaryElementsOf({ [COMPLEMENTARY_KEY]: entries(1) }, LABELS),
      ).toBeNull();
    });

    it.each([
      ['a string', 'x'],
      ['an object', { 0: { result: 101 } }],
      ['null', null],
    ])('when the bundle is %s, not a list', (_n, value) => {
      expect(of(entries(1), value)).toBeNull();
    });

    it('when the bundle is shorter by one', () => {
      expect(of(entries(3), bundle(101, 102))).toBeNull();
    });

    it('when the bundle is longer by one', () => {
      expect(of(entries(2), bundle(101, 102, 103))).toBeNull();
    });

    it.each([
      ['null', null],
      ['a number', 5],
      ['a string', 'x'],
    ])('when a bundle entry is %s, not an object', (_n, entry) => {
      expect(of(entries(2), [{ result: 101 }, entry])).toBeNull();
    });

    it.each([
      ['0', 0],
      ['"0"', '0'],
      ['"007"', '007'],
      ['1.5', 1.5],
      ['-3', -3],
      ['" 12"', ' 12'],
      ['null', null],
      ['undefined', undefined],
      ['"1e3"', '1e3'],
      ['"+5"', '+5'],
      ['an unsafe integer', Number.MAX_SAFE_INTEGER + 1],
    ])('when a result is %s', (_n, result) => {
      expect(of(entries(1), bundle(result))).toBeNull();
    });

    it('when one result of several is bad', () => {
      expect(of(entries(3), bundle(101, 0, 103))).toBeNull();
    });

    it.each([
      ['an object', {}],
      ['a string', 'x'],
      ['null', null],
    ])('when the complementary value is %s, not a list', (_n, value) => {
      expect(of(value, bundle(101))).toBeNull();
    });

    it('when the complementary key is absent', () => {
      expect(complementaryElementsOf({ [BUNDLE_KEY]: [] }, LABELS)).toBeNull();
    });
  });
});
