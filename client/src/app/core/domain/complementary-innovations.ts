// F-066 (Agnes Schneidt: "I am not sure how to review this", Santi's proposal changes/complementary-innovations-layout):
// the "Complementary innovations / enablers / solutions" field of an Innovation Package, read as one entry per
// innovation with its readiness side and its use side, instead of one flat text run per entry. Pure: no Angular.
import { evidenceLinkOf } from './tag-evidence';

/** The catalog key of the field (`reporting-qa-catalog-2026.json`). Only this field takes the table. */
export const COMPLEMENTARY_KEY = 'ipsr_step_3.complementary_components';

/** The readiness and use scales run 0 to 9 (IPSR). */
export const LEVEL_MAX = 9;

type Labels = Readonly<Record<string, Readonly<Record<string, string | null>>>> | null | undefined;
type Obj = Readonly<Record<string, unknown>>;

export interface ComplementaryEvidence {
  /**
   * What the link reads as: one address without its scheme; any other value whole (two addresses, an address inside
   * text: the table cuts it into one anchor per address), a file name, or plain words.
   */
  readonly label: string;
  /** The full address the copy button puts in the clipboard; null when there is none. */
  readonly url: string | null;
  /** Only a value that is ONE http(s) address opens as one link (`evidenceLinkOf`, the rule of every evidence block). */
  readonly href: string | null;
  readonly isPrivate: boolean;
  /** "Where to find it" (the evidence `description`). */
  readonly where: string | null;
}

export interface ComplementarySide {
  /** The evidence-based level, 0 to 9; null when the entry does not say (a missing number is not a 0). */
  readonly level: number | null;
  /** The name of the evidence-based level (its id when the snapshot has no label for it); null when there is none. */
  readonly name: string | null;
  /** OQ-1: the "current situation" level, only when it is not the same as the evidence-based one. */
  readonly current: string | null;
  readonly evidences: readonly ComplementaryEvidence[];
}

export interface ComplementaryEntry {
  /** 1-based, over the entries that hold something. */
  readonly n: number;
  /** QA-15: the innovation / enabler / solution this entry is about; null when the back did not name it (plain numbering). */
  readonly element: string | null;
  readonly readiness: ComplementarySide;
  readonly use: ComplementarySide;
}

const isObject = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown): string | null => (typeof v === 'string' || typeof v === 'number') && String(v).trim() !== '' ? String(v).trim() : null;

/** "Level 6 – Name", "6 - Name", "6. Name" or "6: Name": a label that carries its own number (OQ-4). */
const NUMBERED = /^(?:level\s*)?(\d)\s*[-–—:.)]\s*(\S.*)$/i;

function levelNumber(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isInteger(n) && n >= 0 && n <= LEVEL_MAX ? n : null;
}

/** The label of a level id, with its number split off when the label carries one. */
function levelName(id: unknown, list: Readonly<Record<string, string | null>> | undefined): { name: string; fromLabel: number | null } | null {
  const key = text(id);
  if (key === null) return null;
  const label = text(list?.[key]) ?? key;
  const m = NUMBERED.exec(label);
  return m ? { name: m[2].trim(), fromLabel: Number(m[1]) } : { name: label, fromLabel: null };
}

function evidenceOf(raw: unknown): ComplementaryEvidence | null {
  if (!isObject(raw)) return null;
  const link = text(raw['link']);
  const file = text(raw['file_url']);
  const name = text(raw['file_name']);
  const where = text(raw['description']);
  const main = link ?? file;
  if (!main && !name && !where) return null;
  const url = main ?? null;
  // Reporting only warns on a bad link and saves it anyway: a value with two addresses, or one inside text, is no href.
  const href = url ? evidenceLinkOf(url).href : null;
  return {
    label: href ? href.replace(/^https?:\/\//i, '').replace(/\/+$/, '') : (url ?? name ?? 'Evidence without a link'),
    url,
    href,
    isPrivate: raw['is_public_file'] === false,
    where,
  };
}

function sideOf(e: Obj, kind: 'readiness' | 'use', labels: Labels): ComplementarySide {
  const list = labels?.[`${kind}_levels`] ?? undefined;
  const own = levelName(e[`${kind}_level`], list);
  const current = levelName(e[`current_${kind}_level`], list);
  const raw = e[`${kind}_evidences`];
  return {
    level: own ? (levelNumber(e[`${kind}_level_number`]) ?? own.fromLabel) : null,
    name: own?.name ?? null,
    current: current && current.name.toLowerCase() !== own?.name.toLowerCase() ? current.name : null,
    evidences: Array.isArray(raw) ? raw.map(evidenceOf).filter((x): x is ComplementaryEvidence => x !== null) : [],
  };
}

const holds = (s: ComplementarySide): boolean => s.name !== null || s.current !== null || s.evidences.length > 0;

/**
 * QA-15: the name of each entry of `value`, by index, from the back's `entryElements` (`label`, else the result id).
 * All or nothing: the pairing only holds when the lists have the same length and every item carries a result id, so
 * anything else gives no names (the rows keep their plain numbering) and a name is never put on the wrong row.
 */
export function entryElementNames(value: readonly unknown[], elements: unknown): readonly (string | null)[] | null {
  if (!Array.isArray(elements) || elements.length !== value.length) return null;
  const names = elements.map((el) => {
    if (!isObject(el) || typeof el['resultId'] !== 'number' || !Number.isFinite(el['resultId'])) return undefined;
    return text(el['label']) ?? String(el['resultId']);
  });
  return names.every((n) => n !== undefined) ? (names as string[]) : null;
}

/**
 * The entries of the field, or null when the value is not a list of entries (older snapshot, empty list, plain
 * values): the card then keeps the flat text, so nothing can go blank.
 * `entryElements` (QA-15) is zipped with `value` BEFORE the empty entries drop and the rest are renumbered.
 */
export function complementaryEntries(value: unknown, labels: Labels, entryElements?: unknown): readonly ComplementaryEntry[] | null {
  if (!Array.isArray(value)) return null;
  const names = entryElementNames(value, entryElements);
  const sides = value.flatMap((e, i) => (isObject(e) ? [{ element: names?.[i] ?? null, readiness: sideOf(e, 'readiness', labels), use: sideOf(e, 'use', labels) }] : []));
  const held = sides.filter((s) => holds(s.readiness) || holds(s.use));
  return held.length ? held.map((s, i) => ({ ...s, n: i + 1 })) : null;
}

/**
 * Every evidence entry of the complementary innovations, both levels, as Reporting sent them (raw: their Impact Area
 * flags are read by the tags of the package). Empty when the value is not a list of entries.
 */
export function complementaryEvidenceEntries(value: unknown): readonly unknown[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isObject).flatMap((e) => (['readiness', 'use'] as const).flatMap((kind) => (Array.isArray(e[`${kind}_evidences`]) ? (e[`${kind}_evidences`] as unknown[]) : [])));
}
