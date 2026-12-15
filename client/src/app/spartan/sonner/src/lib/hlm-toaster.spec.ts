import { TestBed } from '@angular/core/testing';
import { toast } from '@spartan-ng/brain/sonner';
import { HlmToaster } from './hlm-toaster';

/**
 * Large system text (root font-size 32px): the toast icons are `text-base`
 * (1rem), but sonner pins their box `[data-sonner-toast] [data-icon]` to
 * 16px × 16px, so the icon spills over the message. The box must follow the
 * root font size (1rem = 16px at normal text, so nothing changes there).
 * jsdom has no layout, so this checks which CSS rule wins on the icon box.
 */

type Winner = { width: string; height: string };

function specificity(selector: string): number {
  const ids = (selector.match(/#[\w-]+/g) ?? []).length;
  const classes = (selector.match(/\.[\w-]+|\[[^\]]+\]|:(?!:)[\w-]+/g) ?? []).length;
  const types = (selector.replace(/\[[^\]]+\]/g, '').match(/(^|[\s>+~])[a-z][\w-]*/gi) ?? [])
    .length;
  return ids * 10000 + classes * 100 + types;
}

function winningBox(el: Element): Winner {
  let best = { spec: -1, width: '', height: '' };
  const pick = (spec: number, width: string, height: string) => {
    if (spec >= best.spec)
      best = { spec, width: width || best.width, height: height || best.height };
  };
  for (const sheet of Array.from(document.styleSheets)) {
    for (const rule of Array.from(sheet.cssRules)) {
      if (!(rule instanceof CSSStyleRule)) continue;
      const { width, height } = rule.style;
      if (!width && !height) continue;
      for (const sel of rule.selectorText.split(',').map((s) => s.trim())) {
        let matches = false;
        try {
          matches = el.matches(sel);
        } catch {
          matches = false;
        }
        if (matches) pick(specificity(sel), width, height);
      }
    }
  }
  return { width: best.width, height: best.height };
}

describe('HlmToaster icon box', () => {
  beforeEach(() => {
    // jsdom has no matchMedia; the toaster reads it for the system theme.
    window.matchMedia ??= ((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      dispatchEvent: () => false,
    })) as typeof window.matchMedia;
  });
  afterEach(() => toast.dismiss());

  for (const kind of ['success', 'error', 'info', 'warning', 'loading'] as const) {
    it(`sizes the ${kind} icon box in rem so it grows with large text`, async () => {
      const fixture = TestBed.createComponent(HlmToaster);
      fixture.detectChanges();
      toast[kind]('16 results moved to step 2: 10 returned to the program, 6 quality assessed.');
      await new Promise((r) => setTimeout(r, 50));
      fixture.detectChanges();
      await fixture.whenStable();

      const icon = fixture.nativeElement.querySelector('[data-sonner-toast] [data-icon]');
      expect(icon).not.toBeNull();
      const box = winningBox(icon);
      expect(box.width).toBe('1rem');
      expect(box.height).toBe('1rem');
    });
  }
});
