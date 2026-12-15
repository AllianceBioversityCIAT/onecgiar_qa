import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AiChip } from './ai-chip';
import { AiSuggestionsStore } from './ai-suggestions-store';
import { AI_NO_ACCESSIBLE_DOCUMENT, AiChipVm, toAiChipVm } from './ai-chip.vm';

const red = toAiChipVm({
  status: 'available',
  valueKind: 'level',
  fieldKey: 'general.gender_tag',
  suggestionId: 's1',
  signal: 'red',
  suggestedValue: 0,
  explanation: 'No activity targets gender.',
  evidenceQuote: '',
  quoteVerified: false,
  evidenceSource: null,
  promptVersion: 'v2-1.0.0',
  modelId: 'm',
});
const green: AiChipVm = {
  ...(red as Extract<AiChipVm, { kind: 'available' }>),
  signal: 'green',
  label: 'Looks consistent',
};
const irl = toAiChipVm({
  status: 'available',
  valueKind: 'level',
  fieldKey: 'innovation_dev.readiness_level',
  suggestionId: 's2',
  signal: 'amber',
  suggestedValue: 4,
  explanation: 'Tested in two countries.',
  evidenceQuote: 'tested in Kenya and Uganda',
  quoteVerified: true,
  evidenceSource: null,
  promptVersion: 'v2-1.0.0',
  modelId: 'm',
  copiedByReviewer: true,
});

@Component({
  imports: [AiChip],
  template: `<qa-ai-chip
    [vm]="vm()"
    [readOnly]="readOnly()"
    (copyToComment)="copied.push($event)"
    (shown)="shown.push($event)"
  />`,
})
class Host {
  readonly vm = signal<AiChipVm>(red);
  readonly readOnly = signal(false);
  copied: string[] = [];
  shown: string[] = [];
}

function render(vm: AiChipVm, readOnly = false) {
  const fixture = TestBed.createComponent(Host);
  fixture.componentInstance.vm.set(vm);
  fixture.componentInstance.readOnly.set(readOnly);
  fixture.detectChanges();
  return { fixture, el: fixture.nativeElement as HTMLElement };
}

/** F-068: the reasoning starts collapsed; open it to read it. */
function renderOpen(vm: AiChipVm, readOnly = false) {
  const out = render(vm, readOnly);
  out.el.querySelector<HTMLButtonElement>('[data-testid="ai-toggle"]')!.click();
  out.fixture.detectChanges();
  return out;
}

describe('AiChip', () => {
  it('shows a red tag as "Review" with its explanation, never "Incorrect"', () => {
    const { el } = renderOpen(red);
    expect(el.querySelector('[data-testid="ai-signal"]')?.textContent?.trim()).toBe('Review');
    expect(el.querySelector('qa-ai-chip')?.getAttribute('aria-label')).toBe(
      'AI suggestion: Review',
    );
    expect(el.textContent).toContain('No activity targets gender.');
    expect(el.textContent).not.toMatch(/incorrect/i);
  });

  it('shows the "- " lines of the explanation as a real list, the plain lines as paragraphs (UX sweep 15-Dec)', () => {
    const { el } = renderOpen({
      ...red,
      explanation: 'Two criteria fail.\n- Novelty: a new process.\n- Positive change: farmers adopt it.',
    } as typeof red);
    const why = el.querySelector<HTMLElement>('[data-testid="ai-explanation"]')!;
    expect(why.querySelector('p')?.textContent?.trim()).toBe('Two criteria fail.');
    const items = [...why.querySelectorAll('ul > li')].map((li) => li.textContent?.trim());
    expect(items).toEqual(['Novelty: a new process.', 'Positive change: farmers adopt it.']);
    expect(why.textContent).not.toContain('- Novelty');
  });

  it('copies to the comment through the page, never by itself', () => {
    const { fixture, el } = render(red);
    const button = [...el.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Use as comment'),
    );
    button!.click();
    expect(fixture.componentInstance.copied).toEqual(['general.gender_tag']);
  });

  it('read-only (TPB, ADMIN) has no copy button and shows the reviewer mark', () => {
    const { el } = render(irl, true);
    expect(el.textContent).not.toContain('Use as comment');
    expect(el.querySelector('[data-testid="ai-mark"]')?.textContent).toBe('Copied by the reviewer');
  });

  it('shows IRL / IUL as the supported level with the quote', () => {
    const { el } = renderOpen(irl);
    expect(el.textContent).toContain('Evidence explicitly supports level 4');
    expect(el.querySelector('blockquote')?.textContent).toContain('tested in Kenya and Uganda');
  });

  describe('F-068: collapsed by default, so the page is not half AI', () => {
    const toggle = (el: HTMLElement) =>
      [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) => /^(Show|Hide) AI explanation$/.test(b.textContent!.trim()));

    for (const [name, vm] of [['red', red], ['amber level', irl], ['green', green]] as const) {
      it(`${name}: the explanation, the quote and the source wait behind a visible "Show AI explanation"`, () => {
        const { el } = render(vm);
        expect(el.querySelector('[data-testid="ai-explanation"]')).toBeNull();
        expect(el.querySelector('blockquote')).toBeNull();
        const button = toggle(el)!;
        expect(button.textContent!.trim()).toBe('Show AI explanation');
        expect(button.getAttribute('aria-expanded')).toBe('false');
      });
    }

    it('the verdict and the AI answer stay in sight, and so does Use as comment', () => {
      const { el } = render(irl);
      expect(el.querySelector('[data-testid="ai-signal"]')).not.toBeNull();
      expect(el.textContent).toContain('Evidence explicitly supports level 4');
      expect([...el.querySelectorAll('button')].some((b) => b.textContent!.includes('Use as comment'))).toBe(true);
    });

    it('opens and closes with the keyboard name and aria-expanded kept right', () => {
      const { fixture, el } = render(irl);
      toggle(el)!.click();
      fixture.detectChanges();
      const open = toggle(el)!;
      expect(open.textContent!.trim()).toBe('Hide AI explanation');
      expect(open.getAttribute('aria-expanded')).toBe('true');
      const why = el.querySelector<HTMLElement>('[data-testid="ai-explanation"]')!;
      expect(why.textContent).toContain('Tested in two countries.');
      expect(open.getAttribute('aria-controls')).toBe(why.parentElement!.id);
      expect(el.querySelector('blockquote')?.textContent).toContain('tested in Kenya and Uganda');
      open.click();
      fixture.detectChanges();
      expect(el.querySelector('[data-testid="ai-explanation"]')).toBeNull();
      expect(toggle(el)!.getAttribute('aria-expanded')).toBe('false');
    });
  });

  it('says why a suggestion is not available and offers no copy', () => {
    const { el } = render({
      kind: 'unavailable',
      fieldKey: 'general.climate_tag',
      label: 'Suggestion not available',
      reason: 'The evidence links are private or need a login.',
    });
    expect(el.textContent).toContain('Suggestion not available');
    expect(el.querySelector('[data-testid="ai-reason"]')?.textContent).toContain('private');
    expect(el.textContent).not.toContain('Use as comment');
  });

  it('a long status ("No accessible document…") wraps inside the card instead of running off a 390 px phone at 200%', () => {
    const { el } = render({ kind: 'unavailable', fieldKey: 'general.climate_tag', label: AI_NO_ACCESSIBLE_DOCUMENT, reason: 'The evidence links are private or need a login.' });
    const badge = el.querySelector('[data-testid="ai-signal"]')!;
    expect(badge.textContent?.trim()).toBe(AI_NO_ACCESSIBLE_DOCUMENT);
    for (const c of ['whitespace-normal', 'wrap-anywhere', 'min-w-0']) expect(badge.classList).toContain(c);
    for (const c of ['whitespace-nowrap', 'flex-none']) expect(badge.classList).not.toContain(c);
  });

  it('says a pending suggestion is in progress', () => {
    const { el } = render({
      kind: 'pending',
      fieldKey: 'general.poverty_tag',
      label: 'Suggestion in progress',
    });
    expect(el.textContent).toContain('Suggestion in progress');
  });

  it('reports shown once rendered, only for an available suggestion', async () => {
    const { fixture } = render(red);
    await fixture.whenStable();
    expect(fixture.componentInstance.shown).toEqual(['general.gender_tag']);
    const pending = render({ kind: 'pending', fieldKey: 'x', label: 'Suggestion in progress' });
    await pending.fixture.whenStable();
    expect(pending.fixture.componentInstance.shown).toEqual([]);
  });

  it('shows the evidence quote of an Impact Area tag (F-028)', () => {
    const { el } = renderOpen({ ...red, quote: 'trained 1,200 women farmers' } as typeof red);
    expect(el.querySelector('blockquote')?.textContent).toContain('trained 1,200 women farmers');
  });

  it('a suggestion that never came offers "Check again", which reads the suggestions again (F-027)', async () => {
    let resolve!: () => void;
    const checkAgain = vi.fn(() => new Promise<void>((r) => (resolve = r)));
    TestBed.configureTestingModule({ providers: [{ provide: AiSuggestionsStore, useValue: { checkAgain } }] });
    const { fixture, el } = render({
      kind: 'unavailable',
      fieldKey: 'general.gender_tag',
      label: 'Suggestion not available',
      reason: 'The AI has not answered yet.',
      retry: true,
    });
    const button = [...el.querySelectorAll('button')].find((b) => b.textContent?.includes('Check again'))!;
    expect(button).toBeTruthy();
    button.click();
    fixture.detectChanges();
    expect(checkAgain).toHaveBeenCalledTimes(1);
    expect(button.disabled).toBe(true);
    button.click();
    expect(checkAgain).toHaveBeenCalledTimes(1);
    resolve();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(button.disabled).toBe(false);
  });

  it('reports shown when a pending chip turns into a suggestion while on screen', async () => {
    const { fixture } = render({ kind: 'pending', fieldKey: 'general.gender_tag', label: 'Suggestion in progress' });
    await fixture.whenStable();
    expect(fixture.componentInstance.shown).toEqual([]);
    fixture.componentInstance.vm.set(red);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(fixture.componentInstance.shown).toEqual(['general.gender_tag']);
  });
});
