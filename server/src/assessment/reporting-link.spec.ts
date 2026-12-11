// @akili-spec changes/review-open-in-reporting
import { describe, expect, it } from 'vitest';
import { reportingUrlFor } from './reporting-link.js';

describe('reportingUrlFor', () => {
  it('substitutes the result code into the template', () => {
    expect(
      reportingUrlFor(
        'https://reporting.example.org/result/{resultCode}/general-information',
        4021,
      ),
    ).toBe('https://reporting.example.org/result/4021/general-information');
  });

  it('substitutes every occurrence of the placeholder', () => {
    expect(
      reportingUrlFor('https://r.example.org/{resultCode}?x={resultCode}', 7),
    ).toBe('https://r.example.org/7?x=7');
  });

  it('returns null when no template is configured', () => {
    expect(reportingUrlFor(undefined, 4021)).toBeNull();
  });

  // @akili-spec changes/cycle-reporting-phase (FR-3)
  describe('with a phase id', () => {
    const plain =
      'https://r.example.org/result/{resultCode}/general-information';

    it.each([
      [
        'a plain template',
        plain,
        'https://r.example.org/result/8561/general-information?phase=36',
      ],
      [
        'a template with a query',
        `${plain}?tab=1`,
        'https://r.example.org/result/8561/general-information?tab=1&phase=36',
      ],
      [
        'a template with a fragment',
        `${plain}#top`,
        'https://r.example.org/result/8561/general-information?phase=36#top',
      ],
      [
        'a template with a query and a fragment',
        `${plain}?tab=1#top`,
        'https://r.example.org/result/8561/general-information?tab=1&phase=36#top',
      ],
    ])('adds phase to %s', (_label, template, expected) => {
      expect(reportingUrlFor(template, 8561, 36)).toBe(expected);
    });

    it('changes nothing else in a template a URL parser would normalize', () => {
      expect(
        reportingUrlFor(
          'https://R.Example.ORG:443/a%20b/{resultCode}',
          8561,
          36,
        ),
      ).toBe('https://R.Example.ORG:443/a%20b/8561?phase=36');
    });

    it('stays null without a template', () => {
      expect(reportingUrlFor(undefined, 8561, 36)).toBeNull();
    });
  });
});

// @akili-spec bugfix/open-in-reporting-ipsr (FR-1, FR-2; design 3 builder signature)
describe('reportingUrlFor by result type', () => {
  const templates = {
    result:
      'https://reporting.cgiar.org/result/result-detail/{resultCode}/general-information',
    ipsr: 'https://reporting.cgiar.org/ipsr/detail/{resultCode}/general-information',
  };

  it('links an innovation package to the IPSR template with the IPSR phase', () => {
    expect(
      reportingUrlFor({
        templates,
        resultCode: 28866,
        resultTypeKey: 'innovation_package',
        phaseId: 8,
        ipsrPhaseId: 9,
      }),
    ).toBe(
      'https://reporting.cgiar.org/ipsr/detail/28866/general-information?phase=9',
    );
  });

  it.each(['knowledge_product', 'innovation_development', 'policy_change'])(
    'keeps the result-detail link and the PRMS phase for %s',
    (resultTypeKey) => {
      expect(
        reportingUrlFor({
          templates,
          resultCode: 28866,
          resultTypeKey,
          phaseId: 8,
          ipsrPhaseId: 9,
        }),
      ).toBe(
        'https://reporting.cgiar.org/result/result-detail/28866/general-information?phase=8',
      );
    },
  );
});
