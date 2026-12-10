/**
 * The "JP" palette of the app (client `theme/palettes.ts`, measured from the
 * QA Platform mockup): deep teal header, light page, teal primary, soft chips.
 * Shared by every transactional email (the access email, the step-close
 * reminder) so no module imports another's internals.
 */
export const EMAIL_COLORS = {
  bg: '#0c3a37',
  mutedOnDark: '#a9c7c3',
  page: '#f7f7f9',
  card: '#ffffff',
  line: '#e4e4e7',
  ink: '#18181b',
  mutedInk: '#5b5a66',
  primary: '#0f766e',
  primarySoft: '#d7f2ef',
} as const;
export const EMAIL_FONT =
  "Inter, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

export const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
