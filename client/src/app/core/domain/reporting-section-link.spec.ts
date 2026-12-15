import {
  REPORTING_IPSR_SECTION_ROUTES,
  REPORTING_RESULT_SECTION_ROUTES,
  reportingSectionUrl,
} from './reporting-section-link';

/** The two templates deployed on QA (docs/sp-view/reporting-integration.md § 5), filled by the server with code and phase. */
const RESULT_URL = 'https://reporting.cgiar.org/result/result-detail/9755/general-information?phase=36';
const IPSR_URL = 'https://reporting.cgiar.org/ipsr/detail/8120/general-information?phase=37';

const link = (sectionKey: string, over: Partial<Parameters<typeof reportingSectionUrl>[0]> = {}) =>
  reportingSectionUrl({ resultUrl: RESULT_URL, resultCode: 9755, resultTypeKey: 'innovation_use', sectionKey, ...over });
const ipsr = (sectionKey: string) =>
  reportingSectionUrl({ resultUrl: IPSR_URL, resultCode: 8120, resultTypeKey: 'innovation_package', sectionKey });

describe('reportingSectionUrl (QA-21: a field opens its section in the Reporting Tool)', () => {
  it('swaps the section of the result link and keeps host, code and phase as the server built them', () => {
    expect(link('geographic_location')).toBe('https://reporting.cgiar.org/result/result-detail/9755/geographic-location?phase=36');
    expect(link('general_information')).toBe(RESULT_URL);
    expect(link('evidence')).toBe('https://reporting.cgiar.org/result/result-detail/9755/evidences?phase=36');
  });

  it('maps every 2026 catalog section of a result to its Reporting page', () => {
    expect(REPORTING_RESULT_SECTION_ROUTES).toEqual({
      general_information: 'general-information',
      // The ToC group lives in the P25 "Contributors & partners" page (catalog section contributors_partners).
      theory_of_change: 'contributor-partners',
      contributors_partners: 'contributor-partners',
      geographic_location: 'geographic-location',
      evidence: 'evidences',
      knowledge_product: 'knowledge-product-info',
      capacity_sharing: 'cap-dev-info',
      innovation_development: 'innovation-dev-info',
      policy_change_info: 'policy-change1-info',
      iu_linked_result: 'innovation-use-info',
      iu_current_use: 'innovation-use-info',
      iu_use_level: 'innovation-use-info',
      iu_projection_2030: 'innovation-use-info',
      iu_investment: 'innovation-use-info',
    });
  });

  it('maps the Innovation Package sections to the IPSR detail pages, steps included', () => {
    expect(REPORTING_IPSR_SECTION_ROUTES).toEqual({
      general_information: 'general-information',
      theory_of_change: 'contributors',
      contributors_partners: 'contributors',
      ipsr_s1_geoscope: 'ipsr-innovation-use-pathway/step-1',
      ipsr_s1_ambition: 'ipsr-innovation-use-pathway/step-1',
      ipsr_s1_targeted_use: 'ipsr-innovation-use-pathway/step-1',
      ipsr_s1_partners: 'ipsr-innovation-use-pathway/step-1',
      ipsr_s1_experts: 'ipsr-innovation-use-pathway/step-1',
      ipsr_s21_bundle: 'ipsr-innovation-use-pathway/step-2/complementary-innovation',
      ipsr_s3_workshop: 'ipsr-innovation-use-pathway/step-3',
      ipsr_s3_core: 'ipsr-innovation-use-pathway/step-3',
      ipsr_s3_complementary: 'ipsr-innovation-use-pathway/step-3',
      ipsr_s4_investment: 'ipsr-innovation-use-pathway/step-4',
      ipsr_s4_materials: 'ipsr-innovation-use-pathway/step-4',
    });
    expect(ipsr('ipsr_s3_core')).toBe('https://reporting.cgiar.org/ipsr/detail/8120/ipsr-innovation-use-pathway/step-3?phase=37');
    expect(ipsr('theory_of_change')).toBe('https://reporting.cgiar.org/ipsr/detail/8120/contributors?phase=37');
  });

  it('works on the test host, without a phase, without a section in the template and with a trailing slash', () => {
    expect(link('evidence', { resultUrl: 'https://prtest.ciat.cgiar.org/result/result-detail/9755/general-information' })).toBe(
      'https://prtest.ciat.cgiar.org/result/result-detail/9755/evidences',
    );
    expect(link('evidence', { resultUrl: 'https://prtest.ciat.cgiar.org/result/result-detail/9755' })).toBe(
      'https://prtest.ciat.cgiar.org/result/result-detail/9755/evidences',
    );
    expect(link('evidence', { resultUrl: 'https://prtest.ciat.cgiar.org/result/result-detail/9755/general-information/?phase=36#top' })).toBe(
      'https://prtest.ciat.cgiar.org/result/result-detail/9755/evidences?phase=36#top',
    );
  });

  it('gives no link (never a broken one) when the section or the address cannot be trusted', () => {
    // No "Open in Reporting" link configured.
    expect(link('evidence', { resultUrl: null })).toBeNull();
    // A section with no Reporting page: the virtual "Other fields", an unknown key, a prototype key.
    expect(link('other')).toBeNull();
    expect(link('future_section')).toBeNull();
    expect(link('constructor')).toBeNull();
    expect(link('toString')).toBeNull();
    // Step 2.2 basic info is an admin-only tab in Reporting (step-n2.component.html:8): no link for programs.
    expect(ipsr('ipsr_s22_basic_info')).toBeNull();
    // An IPSR section on a result link, a result-only section on an IPSR link.
    expect(link('ipsr_s1_geoscope')).toBeNull();
    expect(ipsr('evidence')).toBeNull();
    // An address of another shape, another result, or not https.
    expect(link('evidence', { resultUrl: 'https://reporting.example.org/result/9755' })).toBeNull();
    expect(link('evidence', { resultCode: 9756 })).toBeNull();
    expect(link('evidence', { resultUrl: 'http://reporting.cgiar.org/result/result-detail/9755/general-information' })).toBeNull();
    expect(link('evidence', { resultUrl: 'javascript:alert(1)//result/result-detail/9755' })).toBeNull();
  });

  it('a package whose link fell back to the result template gets no section links', () => {
    // SP_REPORTING_IPSR_RESULT_URL unset: the server sends the result-detail address for a package (reporting-link.ts).
    expect(link('general_information', { resultTypeKey: 'innovation_package' })).toBeNull();
    // And an IPSR address only ever belongs to a package.
    expect(
      reportingSectionUrl({ resultUrl: IPSR_URL, resultCode: 8120, resultTypeKey: 'innovation_use', sectionKey: 'general_information' }),
    ).toBeNull();
  });
});
