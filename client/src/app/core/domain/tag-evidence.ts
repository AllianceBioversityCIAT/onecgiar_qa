// F-028 (Mariagiulia's Excel, "I don't see Evidence for IA tags 2"): Reporting asks for an evidence marked for each Impact
// Area tagged Principal ("3"), and marks it with `*_related` flags. F-022 hid those flags, so the assessor saw neither,
// under the tag nor in the evidence. Here the flags are read back: as the evidence under its tag, and as "tagged for" chips.
import { IMPACT_AREAS } from './field-label';

/**
 * The flags that mark an evidence for an Impact Area: `<area>_related`, and for Environment also
 * `environmental_biodiversity_related`, the name Reporting gives it in the step 3 evidence lists of an Innovation
 * Package (QA catalog `reporting-qa-catalog-2026.json`, subfields of `ipsr_step_3.core.readiness_evidences`).
 */
const AREA_FLAG_ALIASES: Readonly<Record<string, readonly string[]>> = { environment: ['environmental_biodiversity_related'] };
const areaFlags = (area: string): readonly string[] => [`${area}_related`, ...(AREA_FLAG_ALIASES[area] ?? [])];

/** Evidence flag → the name Reporting shows on its chip. The five areas take their names from `IMPACT_AREAS`. */
const FLAGS: readonly (readonly [flag: string, name: string])[] = [
  ...Object.entries(IMPACT_AREAS).flatMap(([area, name]) => areaFlags(area).map((flag) => [flag, name] as const)),
  ['innovation_development_related', 'Innovation Development'],
  ['innovation_readiness_related', 'Innovation Readiness'],
  ['innovation_use_related', 'Innovation Use'],
  ['policy_change_related', 'Policy Change'],
  ['capacity_sharing_related', 'Capacity Sharing'],
  ['knowledge_product_related_flag', 'Knowledge Product'],
  ['other_output_related', 'Other Output'],
  ['other_outcome_related', 'Other Outcome'],
];

/** The tag value "Principal" is `3` in `tag_levels` (1 Not targeted, 2 Significant, 3 Principal): the fallback when the labels do not say. */
const PRINCIPAL_FALLBACK = '3';
type Levels = Readonly<Record<string, string | null>> | null | undefined;

/** The key `tag_levels` labels "Principal"; "3" when the labels have none, unless they name "3" something else. */
function principalKey(levels: Levels): string | null {
  const named = Object.entries(levels ?? {}).find(([, label]) => label?.trim().toLowerCase() === 'principal');
  if (named) return named[0];
  return levels?.[PRINCIPAL_FALLBACK] ? null : PRINCIPAL_FALLBACK;
}
const TAG_KEY = /^general\.([a-z]+)_tag$/;

/** The names of the flags an evidence has set to true (`=== true`: null, false or absent is not tagged), each name once. */
export function evidenceTags(entry: Readonly<Record<string, unknown>>): readonly string[] {
  return [...new Set(FLAGS.filter(([flag]) => entry[flag] === true).map(([, name]) => name))];
}

export interface EvidenceLink {
  readonly label: string;
  /** Only an http(s) address opens. */
  readonly href: string | null;
}

/** One evidence read beside the field it supports: an Impact Area tag (F-028), a readiness or a use level. */
export interface TagEvidenceItem {
  /** The link, else the file, else its name, else a plain words. */
  readonly label: string;
  /** Only an http(s) address opens. */
  readonly href: string | null;
  /** The uploaded file when it differs from the link (as the Evidence section shows both); null otherwise. */
  readonly also: EvidenceLink | null;
  readonly isPrivate: boolean;
  /** "Where to find it" (the evidence `description`). */
  readonly where: string | null;
}

export interface TagEvidence {
  /** The Impact Area, in Reporting's words. */
  readonly area: string;
  /** The evidence tagged for it; empty = Reporting has none (the card warns). */
  readonly items: readonly TagEvidenceItem[];
}

const filled = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';
const isObject = (v: unknown): v is Readonly<Record<string, unknown>> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * An address as a link: only a value that is ONE `http://` / `https://` address (no space, no comma) is one href; anything
 * else (`javascript:`, `www.…`, plain words, two addresses, an address inside text) stays text, which the page cuts into
 * one anchor per address (`textLinks`). Reporting only warns on a bad link and saves it anyway.
 */
export const evidenceLinkOf = (url: string): EvidenceLink => ({ label: url, href: /^https?:\/\/[^\s,<>"]+$/i.test(url) ? url : null });

/** One evidence entry of Reporting (`evidence.items`, or a step 3 evidence list of an Innovation Package) as an item. */
export function evidenceItemOf(entry: Readonly<Record<string, unknown>>): TagEvidenceItem {
  const link = filled(entry['link']) ? entry['link'].trim() : null;
  const file = filled(entry['file_url']) ? entry['file_url'].trim() : null;
  const name = filled(entry['file_name']) ? entry['file_name'].trim() : null;
  const main = link ?? file;
  return {
    label: main ?? name ?? 'Evidence without a link',
    href: main ? evidenceLinkOf(main).href : null,
    also: link && file && link !== file ? evidenceLinkOf(file) : null,
    isPrivate: entry['is_public_file'] === false,
    where: filled(entry['description']) ? entry['description'].trim() : null,
  };
}

/**
 * The evidence block of a tag field, or null when none is due: not an Impact Area tag, not Principal, or `evidence` is
 * null because the result has no evidence to read (no Evidence section, or one that cannot be read: a warning there
 * would be false). `evidence` = the result's `evidence.items`, or for an Innovation Package, which has no Evidence
 * section, its step 3 evidences (core and enablers, both levels: where Reporting keeps the evidence of a package's tags).
 */
export function tagEvidence(key: string, value: unknown, evidence: readonly unknown[] | null, levels?: Levels): TagEvidence | null {
  const area = IMPACT_AREAS[TAG_KEY.exec(key)?.[1] ?? ''];
  if (!area || evidence === null || value === null || value === undefined || String(value) !== principalKey(levels)) return null;
  const flags = areaFlags(TAG_KEY.exec(key)![1]);
  return { area, items: evidence.filter(isObject).filter((e) => flags.some((flag) => e[flag] === true)).map(evidenceItemOf) };
}
