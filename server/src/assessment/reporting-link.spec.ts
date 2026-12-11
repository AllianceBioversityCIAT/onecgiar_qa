// @akili-spec changes/review-open-in-reporting
import { describe, expect, it } from 'vitest';
import { reportingUrlFor } from './reporting-link.js';

/** The single-template form every pre-IPSR case used: a plain result type, no IPSR template. */
const legacy = (
  template: string | undefined,
  resultCode: number,
  phaseId?: number | null,
) =>
  reportingUrlFor({
    templates: { result: template, ipsr: undefined },
    resultCode,
    resultTypeKey: 'knowledge_product',
    phaseId,
  });

describe('reportingUrlFor', () => {
  it('substitutes the result code into the template', () => {
    expect(
      legacy(
        'https://reporting.example.org/result/{resultCode}/general-information',
        4021,
      ),
    ).toBe('https://reporting.example.org/result/4021/general-information');
  });

  it('substitutes every occurrence of the placeholder', () => {
    expect(legacy('https://r.example.org/{resultCode}?x={resultCode}', 7)).toBe(
      'https://r.example.org/7?x=7',
    );
  });

  it('returns null when no template is configured', () => {
    expect(legacy(undefined, 4021)).toBeNull();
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
      expect(legacy(template, 8561, 36)).toBe(expected);
    });

    it('changes nothing else in a template a URL parser would normalize', () => {
      expect(
        legacy('https://R.Example.ORG:443/a%20b/{resultCode}', 8561, 36),
      ).toBe('https://R.Example.ORG:443/a%20b/8561?phase=36');
    });

    it('stays null without a template', () => {
      expect(legacy(undefined, 8561, 36)).toBeNull();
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
  const pkg = (over: {
    templates?: { result: string | undefined; ipsr: string | undefined };
    phaseId?: number | null;
    ipsrPhaseId?: number | null;
  }) =>
    reportingUrlFor({
      templates,
      resultCode: 28866,
      resultTypeKey: 'innovation_package',
      phaseId: 8,
      ipsrPhaseId: 9,
      ...over,
    });

  it('adds no phase to a package link when the IPSR phase is null, and never the PRMS phase', () => {
    expect(pkg({ ipsrPhaseId: null })).toBe(
      'https://reporting.cgiar.org/ipsr/detail/28866/general-information',
    );
  });

  it('falls back to the result-detail link and the PRMS phase when the IPSR template is unset', () => {
    expect(
      pkg({ templates: { result: templates.result, ipsr: undefined } }),
    ).toBe(
      'https://reporting.cgiar.org/result/result-detail/28866/general-information?phase=8',
    );
  });

  it('is null for a package when both templates are unset', () => {
    expect(
      pkg({ templates: { result: undefined, ipsr: undefined } }),
    ).toBeNull();
  });

  it('uses the IPSR template for a package even when the result template is unset', () => {
    expect(
      pkg({ templates: { result: undefined, ipsr: templates.ipsr } }),
    ).toBe(
      'https://reporting.cgiar.org/ipsr/detail/28866/general-information?phase=9',
    );
  });

  it('is null for another type when the result template is unset, whatever the IPSR template', () => {
    expect(
      reportingUrlFor({
        templates: { result: undefined, ipsr: templates.ipsr },
        resultCode: 5001,
        resultTypeKey: 'knowledge_product',
        phaseId: 8,
        ipsrPhaseId: 9,
      }),
    ).toBeNull();
  });

  it('keeps the # rule on the IPSR template', () => {
    expect(
      pkg({
        templates: { result: undefined, ipsr: templates.ipsr + '?tab=1#top' },
      }),
    ).toBe(
      'https://reporting.cgiar.org/ipsr/detail/28866/general-information?tab=1&phase=9#top',
    );
  });
});
