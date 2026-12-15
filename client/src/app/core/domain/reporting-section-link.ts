/**
 * QA-21 (Ángel's list, 14-Dec): a field of the Science Program view opens the page of the Reporting Tool (PRMS) where
 * it is edited, so the program fixes it there and submits.
 *
 * The server already sends the result's "Open in Reporting" address (`header.reportingUrl`), built from
 * `SP_REPORTING_RESULT_URL` (`https://…/result/result-detail/{resultCode}/general-information`) or, for an
 * Innovation Package, `SP_REPORTING_IPSR_RESULT_URL` (`https://…/ipsr/detail/{resultCode}/general-information`), plus
 * `?phase=<id>` when the cycle has one (server `assessment/reporting-link.ts`). A section link is that address with its
 * last segment swapped for the section's page; host, code, phase and anything after `?` or `#` stay as the server built
 * them. Any address of another shape, of another result or not `https://` gives no link (never a broken one).
 *
 * The keys are the QA view's section keys: the 2026 catalog section keys of Reporting
 * (`onecgiar-pr-server/src/api/qa-catalog/definitions/sections/*.ts`) plus the virtual `theory_of_change` section,
 * which groups the `toc.*` fields the catalog files under `contributors_partners` (server `assessment-view.ts`).
 * The pages are PRMS client routes: `shared/routing/routing-data.ts` (`resultDetailRouting`, `rdResultTypesPages`; the
 * P25 sidebar hides the P22 `theory-of-change` and `partners` pages) and `pages/ipsr/pages/router/routing-data-ipsr.ts`.
 */

/** Result detail pages (`/result/result-detail/:id/<page>`). */
export const REPORTING_RESULT_SECTION_ROUTES: Readonly<Record<string, string>> = {
  general_information: 'general-information',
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
};

/**
 * Innovation Package pages (`/ipsr/detail/:id/<page>`). `ipsr_s22_basic_info` is left out on purpose: step 2.2 is an
 * admin-only tab in Reporting (`step-n2.component.html:8`), so a program could not edit it there.
 */
export const REPORTING_IPSR_SECTION_ROUTES: Readonly<Record<string, string>> = {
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
};

/** The catalog result type the server sends the IPSR address for (server `reporting-link.ts`). */
const PACKAGE_TYPE = 'innovation_package';

/** `…/result/result-detail/<code>[/anything]` or `…/ipsr/detail/<code>[/anything]` at the end of the path. */
const DETAIL_PATH = /\/(result\/result-detail|ipsr\/detail)\/(\d+)(?:\/.*)?$/;

export interface ReportingSectionLinkInput {
  /** The result's "Open in Reporting" address as the server sent it; null when not configured. */
  readonly resultUrl: string | null;
  readonly resultCode: number;
  readonly resultTypeKey: string;
  readonly sectionKey: string;
}

/** The Reporting page of one section of the result, or null when it cannot be resolved safely. */
export function reportingSectionUrl({ resultUrl, resultCode, resultTypeKey, sectionKey }: ReportingSectionLinkInput): string | null {
  if (!resultUrl?.startsWith('https://')) return null;
  const cut = resultUrl.search(/[?#]/);
  const path = cut === -1 ? resultUrl : resultUrl.slice(0, cut);
  const rest = cut === -1 ? '' : resultUrl.slice(cut);
  const match = DETAIL_PATH.exec(path);
  if (!match || Number(match[2]) !== resultCode) return null;
  const ipsr = match[1] === 'ipsr/detail';
  // A package whose IPSR template is unset falls back to the result address: its sections live elsewhere.
  if (ipsr !== (resultTypeKey === PACKAGE_TYPE)) return null;
  const routes = ipsr ? REPORTING_IPSR_SECTION_ROUTES : REPORTING_RESULT_SECTION_ROUTES;
  if (!Object.hasOwn(routes, sectionKey)) return null;
  return `${path.slice(0, match.index)}/${match[1]}/${match[2]}/${routes[sectionKey]}${rest}`;
}
