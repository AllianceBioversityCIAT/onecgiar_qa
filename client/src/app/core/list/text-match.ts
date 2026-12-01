/**
 * Text as a local search compares it: lower case, accents and other combining marks removed, runs of
 * white space as one space. "Rodríguez" and "rodriguez" fold to the same text.
 */
export function foldText(value: string): string {
  return value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ');
}

/**
 * Local search rule for lists filtered in the browser: true when the query (trimmed, folded) is part
 * of any of the fields, ignoring case and accents. An empty query matches everything.
 */
export function matchesText(query: string, ...fields: readonly (string | null | undefined)[]): boolean {
  const q = foldText(query).trim();
  return !q || fields.some((f) => !!f && foldText(f).includes(q));
}
