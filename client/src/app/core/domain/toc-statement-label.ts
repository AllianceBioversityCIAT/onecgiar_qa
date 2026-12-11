// The title of a ToC contribution's statement: one rule for the surfaces that show it (program view, Review page).
// F-025 / F-012 (Mariagiulia): a 2030 Outcome read as "High Level Output Statement" because the title was fixed.

/** The statement subfield of a ToC entry; its title depends on the `level` of the same entry. */
export const TOC_STATEMENT_KEY = 'hlo_statement';

/** The control list that names a ToC level (`{ toc_levels: { '3': '2030 Outcome' } }`). */
export const TOC_LEVELS_LIST = 'toc_levels';

/** Shown when the entry carries a level but no name arrives for it: never claim a level the entry may not have. */
export const TOC_STATEMENT_NEUTRAL = 'Statement';

/**
 * The statement's title for an entry of `level`, named as Reporting names it: the level name + " Statement"
 * ("High Level Output Statement", "Intermediate Outcome Statement", "2030 Outcome Statement"; PRMS
 * multiple-wps-content `hloStatementLabel`). A name that already ends with the word "statement" is not repeated.
 * A level with no name (labels missing, a null label, a blank one) reads "Statement".
 * No level: null, so each surface keeps its own title.
 */
export function tocStatementLabel(
  level: unknown,
  levelNames: Readonly<Record<string, string | null>> | null | undefined,
): string | null {
  if (level === null || level === undefined || String(level).trim() === '') return null;
  const raw = levelNames?.[String(level).trim()];
  const name = typeof raw === 'string' ? raw.trim() : '';
  if (!name) return TOC_STATEMENT_NEUTRAL;
  return /\bstatement$/i.test(name) ? name : `${name} Statement`;
}
