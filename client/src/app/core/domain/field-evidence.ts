// Meeting of 14-dic-2026 (Edwin: "the link is not there, I have to go to the evidence tab"; Mariagiulia: "you should have
// that specific evidence close to the fields"): the evidence Reporting keeps for a field, read beside that field.
// Where each one lives comes from Reporting's QA catalog (`reporting-qa-catalog-2026.json`), never from a guess:
//   - Innovation Development readiness level: the `evidence.items` flagged `innovation_readiness_related`.
//   - Innovation Use level: the `evidence.items` flagged `innovation_use_related`.
//   - Innovation Use user numbers (current use: actors, organizations, measures): the same flagged entries. Their rows
//     have no `evidence_link` of their own (Santi, back lead, 14-dic-2026).
//   - Innovation Package core levels (evidence-based): their own lists, `ipsr_step_3.core.readiness_evidences` and
//     `ipsr_step_3.core.use_evidences`.
//   - Innovation Package current use (actors, organizations, measures): `evidence_link` on each row.
// Pure: no Angular.
import { EvidenceLink, TagEvidenceItem, evidenceItemOf, evidenceLinkOf } from './tag-evidence';

/** The catalog key of the Evidence section's list. */
export const EVIDENCE_KEY = 'evidence.items';

/** The step 3 evidence lists of the core innovation of an Innovation Package. */
export const PACKAGE_CORE_EVIDENCE_KEYS: readonly string[] = ['ipsr_step_3.core.readiness_evidences', 'ipsr_step_3.core.use_evidences'];

/** The subfield that holds a row's own evidence (current use of the core innovation of an Innovation Package). */
export const ROW_EVIDENCE_KEY = 'evidence_link';

/** The list a field of the result holds, by catalog key; null when the result has none or it cannot be read. */
export type EvidenceLists = (fieldKey: string) => readonly unknown[] | null;

/** Where a field's evidence lives: a list of the result, whole, or only its entries with `flag` set to true. */
interface EvidenceSource {
  readonly list: string;
  readonly flag?: string;
}

/** An Innovation Use result's evidence for its use: the `evidence.items` flagged `innovation_use_related`. */
const USE_FLAGGED: EvidenceSource = { list: EVIDENCE_KEY, flag: 'innovation_use_related' };

const LEVEL_SOURCES: Readonly<Record<string, EvidenceSource>> = {
  'innovation_dev.readiness_level': { list: EVIDENCE_KEY, flag: 'innovation_readiness_related' },
  'innovation_use.use_level.innovation_use_level': USE_FLAGGED,
  // The evidence-based levels only: the "current situation" ones of the workshop have no evidence in Reporting.
  'ipsr_step_3.core.readiness_level': { list: PACKAGE_CORE_EVIDENCE_KEYS[0] },
  'ipsr_step_3.core.use_level': { list: PACKAGE_CORE_EVIDENCE_KEYS[1] },
};

/**
 * The user numbers of an Innovation Use result (current use). Outside packages these rows carry no `evidence_link`
 * (a package's do: `rowEvidence`), so they read the result's evidence flagged for use, as its use level does (Santi,
 * back lead, 14-dic-2026). The 2030 projection (a forecast, not a reported count) is outside that agreement: none.
 */
const USE_NUMBER_SOURCES: Readonly<Record<string, EvidenceSource>> = {
  'innovation_use.current_use.actors': USE_FLAGGED,
  'innovation_use.current_use.organizations': USE_FLAGGED,
  'innovation_use.current_use.measures': USE_FLAGGED,
};

const isObject = (v: unknown): v is Readonly<Record<string, unknown>> => typeof v === 'object' && v !== null && !Array.isArray(v);
const filled = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';
/** An entry Reporting keeps with nothing in it (no link, file, name nor details) is no evidence. */
const holdsEvidence = (e: Readonly<Record<string, unknown>>): boolean => ['link', 'file_url', 'file_name', 'description'].some((k) => filled(e[k]));

/** Whether `key` is a level field that has its evidence somewhere in the result. */
export function takesLevelEvidence(key: string): boolean {
  return Object.hasOwn(LEVEL_SOURCES, key);
}

/** Whether `key` is a user-number field of an Innovation Use result (current use), which reads the evidence for use. */
export function takesUseNumbersEvidence(key: string): boolean {
  return Object.hasOwn(USE_NUMBER_SOURCES, key);
}

/**
 * The evidence of a field from its source: the items to list; empty when the Evidence section was read and none of its
 * entries is flagged for the field (the card says so); null when none is due (another field) or nothing can be said:
 * the source cannot be read (no Evidence section, a hidden list, a snapshot older than the lists), or a package list
 * holds none. An empty package list is not "no evidence": a package saved before Reporting had these lists keeps its
 * only evidence in older columns the QA feed does not send (Reporting's catalog notes on `ipsr_step_3`), so nothing is
 * claimed.
 */
function sourcedEvidence(sources: Readonly<Record<string, EvidenceSource>>, key: string, lists: EvidenceLists): readonly TagEvidenceItem[] | null {
  if (!Object.hasOwn(sources, key)) return null;
  const { list, flag } = sources[key];
  const entries = lists(list);
  if (entries === null) return null;
  const items = entries
    .filter(isObject)
    .filter((e) => (flag ? e[flag] === true : holdsEvidence(e)))
    .map(evidenceItemOf);
  return !flag && !items.length ? null : items;
}

/** The evidence of a readiness / use level field (`sourcedEvidence`: empty = none flagged, null = nothing to say). */
export function levelEvidence(key: string, lists: EvidenceLists): readonly TagEvidenceItem[] | null {
  return sourcedEvidence(LEVEL_SOURCES, key, lists);
}

/** The evidence of an Innovation Use result's user numbers, the same rules as a level's (`sourcedEvidence`). */
export function useNumbersEvidence(key: string, lists: EvidenceLists): readonly TagEvidenceItem[] | null {
  return sourcedEvidence(USE_NUMBER_SOURCES, key, lists);
}

/** Whether a list field's rows carry their own evidence link (at least one entry has the `evidence_link` key). */
export function hasRowEvidence(value: unknown): boolean {
  return Array.isArray(value) && value.some((e) => isObject(e) && Object.hasOwn(e, ROW_EVIDENCE_KEY));
}

/** The evidence link of one row; null when the row has none (null, blank, or not text). */
export function rowEvidence(entry: Readonly<Record<string, unknown>>): EvidenceLink | null {
  const link = entry[ROW_EVIDENCE_KEY];
  return filled(link) ? evidenceLinkOf(link.trim()) : null;
}
