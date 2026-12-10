// F-028 (Mariagiulia's Excel, "I don't see Evidence for IA tags 2"): Reporting asks for an evidence marked for each Impact
// Area tagged Principal ("3"), and marks it with `*_related` flags. F-022 hid those flags, so the assessor saw neither,
// under the tag nor in the evidence. Here the flags are read back: as the evidence under its tag, and as "tagged for" chips.
import { IMPACT_AREAS } from './field-label';

/** Evidence flag → the name Reporting shows on its chip. The five areas take their names from `IMPACT_AREAS`. */
const FLAGS: readonly (readonly [flag: string, name: string])[] = [
  ...Object.entries(IMPACT_AREAS).map(([area, name]) => [`${area}_related`, name] as const),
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

/** The names of the flags an evidence has set to true (`=== true`: null, false or absent is not tagged). */
export function evidenceTags(entry: Readonly<Record<string, unknown>>): readonly string[] {
  return FLAGS.filter(([flag]) => entry[flag] === true).map(([, name]) => name);
}

export interface EvidenceLink {
  readonly label: string;
  /** Only an http(s) address opens. */
  readonly href: string | null;
}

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

const linkOf = (url: string): EvidenceLink => ({ label: url, href: /^https?:\/\//i.test(url) ? url : null });

function itemOf(entry: Readonly<Record<string, unknown>>): TagEvidenceItem {
  const link = filled(entry['link']) ? entry['link'].trim() : null;
  const file = filled(entry['file_url']) ? entry['file_url'].trim() : null;
  const name = filled(entry['file_name']) ? entry['file_name'].trim() : null;
  const main = link ?? file;
  return {
    label: main ?? name ?? 'Evidence without a link',
    href: main ? linkOf(main).href : null,
    also: link && file && link !== file ? linkOf(file) : null,
    isPrivate: entry['is_public_file'] === false,
    where: filled(entry['description']) ? entry['description'].trim() : null,
  };
}

/**
 * The evidence block of a tag field, or null when none is due: not an Impact Area tag, not Principal, or `evidence` is
 * null because the result has no evidence section or it cannot be read (an Innovation Package sends none: a warning there would be false).
 */
export function tagEvidence(key: string, value: unknown, evidence: readonly unknown[] | null, levels?: Levels): TagEvidence | null {
  const area = IMPACT_AREAS[TAG_KEY.exec(key)?.[1] ?? ''];
  if (!area || evidence === null || value === null || value === undefined || String(value) !== principalKey(levels)) return null;
  const flag = `${TAG_KEY.exec(key)![1]}_related`;
  return { area, items: evidence.filter(isObject).filter((e) => e[flag] === true).map(itemOf) };
}
