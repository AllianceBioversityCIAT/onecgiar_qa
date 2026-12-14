import { readFileSync } from 'node:fs';
import { qaButtonClasses } from './qa-button';

/**
 * F-068 ("you can't see the buttons"): the text of every button already passed AA, but the contour of the grey
 * (`secondary`) and soft-green (`tonal`) buttons sat at 1.16–1.26:1 against the page. WCAG 1.4.11 asks 3:1 for the
 * boundary of a control. These checks read the real tokens (light and dark) and the classes the tones use.
 */
const CSS = readFileSync(`${process.cwd()}/src/app/ui/tokens/qa-tokens.css`, 'utf8');

/** The declarations of the first block whose selector list starts with `selector`. */
function tokens(selector: string): Record<string, string> {
  const start = CSS.indexOf(selector);
  const body = CSS.slice(CSS.indexOf('{', start) + 1, CSS.indexOf('}', start));
  return Object.fromEntries([...body.matchAll(/(--[\w-]+)\s*:\s*(#[0-9a-fA-F]{6})/g)].map((m) => [m[1], m[2]]));
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const THEMES = { light: tokens('.qa-tokens {'), dark: tokens('.dark .qa-tokens') };
/** Where buttons sit: cards, the page, the grey toolbars and the stripes. */
const GROUNDS = ['--surface', '--surface-2', '--surface-3', '--bg'] as const;

describe('QA button contours (F-068)', () => {
  for (const [theme, t] of Object.entries(THEMES)) {
    describe(theme, () => {
      it('the control border token is 3:1 or more on every ground a button sits on', () => {
        for (const ground of GROUNDS) {
          expect(t['--control-border'], `--control-border (${theme})`).toBeDefined();
          expect(contrast(t['--control-border'], t[ground]), `--control-border on ${ground}`).toBeGreaterThanOrEqual(3);
          expect(contrast(t['--control-border-hover'], t[ground]), `--control-border-hover on ${ground}`).toBeGreaterThanOrEqual(3);
        }
      });

      it('the tonal border (--accent) is 3:1 or more on every ground', () => {
        for (const ground of GROUNDS) expect(contrast(t['--accent'], t[ground]), `--accent on ${ground}`).toBeGreaterThanOrEqual(3);
      });

      it('the labels stay AA (4.5:1)', () => {
        expect(contrast(t['--text-2'], t['--surface'])).toBeGreaterThanOrEqual(4.5);
        expect(contrast(t['--accent'], t['--tint-2'])).toBeGreaterThanOrEqual(4.5);
      });
    });
  }

  it('secondary and danger-quiet draw the control border (darker on hover); tonal draws a thin accent border', () => {
    const secondary = qaButtonClasses('secondary', 'sm', null);
    expect(secondary).toContain('border-(--control-border)');
    expect(secondary).toContain('hover:border-(--control-border-hover)');
    expect(secondary).not.toMatch(/(^| )border-\(--border\)/);
    // A pressed toggle keeps a contour as strong as its neighbours.
    expect(secondary).toContain('aria-pressed:border-(--accent)');
    expect(qaButtonClasses('danger-quiet', 'sm', null)).toContain('border-(--control-border)');
    const tonal = qaButtonClasses('tonal', 'sm', null);
    expect(tonal).toContain('border-(--accent)');
    expect(tonal).not.toContain('border-transparent');
  });
});
