// @akili-spec changes/review-evidence-per-entry
// Names the element behind each entry of the complementary field by pairing it,
// by position, with the bundle field of the same snapshot (design 7, DD-1).
// Pure: the snapshot values and labels come in, a list or null comes out.

export const COMPLEMENTARY_KEY = 'ipsr_step_3.complementary_components';
export const BUNDLE_KEY = 'ipsr_step_2_1.complementary_innovations';
/** The control list of the bundle field whose labels name the elements. */
export const BUNDLE_LABEL_LIST = 'ipsr_bundle_candidates';

export interface EntryElement {
  resultId: number;
  label: string | null;
}

/** A safe positive integer, or a string of digits with no sign, dot, blank or leading zero. */
function resultIdOf(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isSafeInteger(raw) && raw > 0 ? raw : null;
  }
  if (typeof raw === 'string' && /^[1-9][0-9]*$/.test(raw)) {
    const n = Number(raw);
    return Number.isSafeInteger(n) ? n : null;
  }
  return null;
}

function labelOf(
  labels: Readonly<Record<string, Record<string, string | null>>> | undefined,
  resultId: number,
): string | null {
  if (!labels || !Object.hasOwn(labels, BUNDLE_LABEL_LIST)) return null;
  const list = labels[BUNDLE_LABEL_LIST];
  const id = String(resultId);
  if (!list || typeof list !== 'object' || !Object.hasOwn(list, id)) {
    return null;
  }
  const label = list[id];
  return typeof label === 'string' && label.trim() !== '' ? label : null;
}

/**
 * One `{ resultId, label }` per entry of the complementary value, in order, or
 * `null` whenever the pairing cannot be trusted (design 7, rules 1-4).
 */
export function complementaryElementsOf(
  values: Readonly<Record<string, unknown>>,
  labels: Readonly<Record<string, Record<string, string | null>>> | undefined,
): EntryElement[] | null {
  const complementary = Object.hasOwn(values, COMPLEMENTARY_KEY)
    ? values[COMPLEMENTARY_KEY]
    : undefined;
  const bundle = Object.hasOwn(values, BUNDLE_KEY)
    ? values[BUNDLE_KEY]
    : undefined;
  if (!Array.isArray(complementary) || !Array.isArray(bundle)) return null;
  if (complementary.length !== bundle.length) return null;
  const out: EntryElement[] = [];
  for (const entry of bundle as unknown[]) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      return null;
    }
    const resultId = resultIdOf((entry as { result?: unknown }).result);
    if (resultId === null) return null;
    out.push({ resultId, label: labelOf(labels, resultId) });
  }
  return out;
}
