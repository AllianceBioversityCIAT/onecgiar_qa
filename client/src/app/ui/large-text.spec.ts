import { readFileSync, readdirSync, statSync } from 'node:fs';
import { Component, signal, Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AssessorsStore } from '../pages/workspace/assessors/assessors-store';
import { CELL } from '../pages/workspace/assessors/assessors-table';
import { TeamMember } from '../pages/workspace/assessors/assessors.models';
import { AssessorRoleCell } from '../pages/workspace/assessors/role-cell';
import { StateChip } from '../pages/workspace/review/review-model';
import { ReviewStateChips } from '../pages/workspace/review/review-state-chips';
import { qaButtonClasses } from './button/qa-button';
import { QaMultiSelect } from './multi-select/qa-multi-select';
import { QaSegmented, QaSegmentedLayout, QaSegmentedOption } from './segmented/qa-segmented';
import { QaSelect } from './select/qa-select';
import { QaSwitch } from './switch/qa-switch';

/**
 * Large text (130% / 200%) on a phone: kit pieces grow and reflow instead of running off the screen.
 * jsdom has no layout, so this pins the contract; the layout itself was measured in the browser (30-nov).
 */
describe('Kit under large text', () => {
  it('a button label can wrap and the button can shrink to its longest word', () => {
    const classes = qaButtonClasses('primary', 'md', null).split(' ');
    expect(classes).not.toContain('whitespace-nowrap');
    expect(classes).toContain('whitespace-normal');
    expect(classes).toContain('shrink');
    expect(classes).toContain('max-w-full');
    expect(classes.some((c) => /^h-\d/.test(c))).toBe(false);
  });

  @Component({
    imports: [QaSegmented],
    template: `<qa-segmented [options]="options" [layout]="layout()" size="compact" aria-label="In QA" value="assessed" />`,
  })
  class Host {
    readonly layout = signal<QaSegmentedLayout>('fill');
    readonly options: QaSegmentedOption[] = [
      { value: 'hidden', label: 'Hidden' },
      { value: 'view', label: 'View only' },
      { value: 'assessed', label: 'Assessed' },
    ];
  }

  const fixedHeight = (el: Element) => [...el.classList].filter((c) => /^h-(\d|\[)/.test(c));

  it('a filled segmented control stacks its 3 options when the row is narrow, and its segments only have a minimum height', async () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    await fixture.whenStable();
    const track = fixture.nativeElement.querySelector('[brnRadioGroup]') as HTMLElement;
    expect(track.className).toContain('grid-cols-1');
    expect(track.className).toContain('@min-[17.5rem]:flex');
    for (const label of fixture.nativeElement.querySelectorAll('label')) expect(fixedHeight(label)).toEqual([]);
  });

  it('an inline segmented control grows with its text too', async () => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.layout.set('inline');
    fixture.detectChanges();
    await fixture.whenStable();
    const track = fixture.nativeElement.querySelector('[brnRadioGroup]') as HTMLElement;
    expect(fixedHeight(track)).toEqual([]);
    for (const label of fixture.nativeElement.querySelectorAll('label')) expect(fixedHeight(label)).toEqual([]);
  });

  it('an inline segmented control wraps its options instead of hiding them in a sideways scroll (320 px at 200%)', async () => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.layout.set('inline');
    fixture.detectChanges();
    await fixture.whenStable();
    const track = fixture.nativeElement.querySelector('[brnRadioGroup]') as HTMLElement;
    expect(track.className).toContain('flex-wrap');
    expect(track.className).not.toContain('overflow-x-auto');
  });

  /** Renders a kit control with its inputs and returns the button that opens it. */
  async function trigger(component: Type<unknown>, inputs: Record<string, unknown>): Promise<HTMLElement> {
    TestBed.configureTestingModule({ providers: [{ provide: AssessorsStore, useValue: {} }] });
    const fixture = TestBed.createComponent(component);
    for (const [key, value] of Object.entries(inputs)) fixture.componentRef.setInput(key, value);
    fixture.detectChanges();
    await fixture.whenStable();
    return fixture.nativeElement.querySelector('button') as HTMLElement;
  }
  const options = [{ value: 'a', label: 'First Complementary batch - 2026' }];

  it.each([
    ['multi-select filter', QaMultiSelect, { options, label: 'Science program' }],
    ['select filter', QaSelect, { options, label: 'Science program', appearance: 'filter' }],
    ['timeline picker (select scope)', QaSelect, { options, label: 'Timeline', appearance: 'scope', value: 'a' }],
  ] as const)('the %s grows with its text: no fixed height, no single line, never wider than its row', async (_name, component, inputs) => {
    const button = await trigger(component, inputs);
    const classes = [...button.classList];
    expect(classes.filter((c) => /^(max-sm:)?h-(\d|\[)/.test(c))).toEqual([]);
    expect(classes).not.toContain('whitespace-nowrap');
    expect(classes).toContain('max-w-full');
    for (const span of button.querySelectorAll('span')) expect(span.classList).not.toContain('truncate');
  });

  it.each([
    ['drawer field (select default)', { options, label: 'Timeline', value: 'a' }],
    ['form field (select field)', { options, label: 'Timeline', value: 'a', appearance: 'field' }],
  ] as const)('the %s wraps its chosen value instead of ending it in "…"', async (_name, inputs) => {
    const button = await trigger(QaSelect, inputs);
    const value = [...button.querySelectorAll('span')].find((s) => s.textContent?.trim() === 'First Complementary batch - 2026')!;
    expect(value).toBeTruthy();
    for (const c of ['truncate', 'text-ellipsis', 'whitespace-nowrap']) expect(value.classList).not.toContain(c);
    expect(value.classList).toContain('break-words');
    expect([...button.classList].filter((c) => /^(max-sm:)?h-(\d|\[)/.test(c))).toEqual([]);
  });

  it('the assessor role cell wraps the role on the phone card and the cell never gets wider than the card', async () => {
    const member = { id: '1', nick: 'TPB', name: 'Test', role: 'Third-party broker', types: [], assessTypes: [], leadTypes: [], lead: false, noRole: false } as unknown as TeamMember;
    const button = await trigger(AssessorRoleCell, { member });
    expect(button.className).toContain('@max-[40rem]:flex-wrap');
    expect(button.querySelector('span')!.className).toContain('@max-[40rem]:whitespace-normal');
    expect(CELL.role).toContain('max-w-[calc(100%-30px)]');
    expect(CELL.role).toContain('@min-[59.375rem]:max-w-none');
  });

  it('every Review state tag wraps its label and can shrink to its row instead of running off a 390 px phone at 200%', async () => {
    // P2-3917 "Changed in Reporting Tool on 03 Dec 2026" ran ~29 px off the screen (3-dic): .qa-tag is nowrap.
    const long = 'Changed in Reporting Tool on 03 Dec 2026';
    const states: StateChip[] = (['not', 'ok', 'com', 'ans', 'hl', 'agreed', 'changes', 'done'] as const).map((kind) => ({ kind, label: long, count: 1 }));
    const fixture = TestBed.createComponent(ReviewStateChips);
    fixture.componentRef.setInput('states', states);
    fixture.detectChanges();
    await fixture.whenStable();
    const tags = [...(fixture.nativeElement as HTMLElement).querySelectorAll('.qa-tag')];
    expect(tags).toHaveLength(states.length);
    for (const tag of tags) {
      expect(tag.classList).toContain('whitespace-normal');
      expect(tag.classList).toContain('wrap-anywhere');
      for (const c of ['whitespace-nowrap', 'truncate', 'text-ellipsis']) expect(tag.classList).not.toContain(c);
      expect([...tag.classList].filter((c) => /^h-(\d|\[)/.test(c))).toEqual([]);
    }
  });

  it('a switch is sized in rem only, so its thumb stays inside the track as the text grows (QA Test 14-dic, 200%)', async () => {
    const fixture = TestBed.createComponent(QaSwitch);
    fixture.componentRef.setInput('aria-label', 'Moves');
    fixture.detectChanges();
    await fixture.whenStable();
    const pxSized = (el: Element) => [...el.classList].filter((c) => /\[[\d.]+px\]/.test(c));
    expect(pxSized(fixture.nativeElement.querySelector('brn-switch'))).toEqual([]);
    expect(pxSized(fixture.nativeElement.querySelector('brn-switch-thumb'))).toEqual([]);
  });
});

/**
 * Date fields and dialogs under large text (200%): a typed date is never cut or hidden behind its calendar button,
 * and a dialog whose body scrolls says there is more below. Source contract; the layout was measured in the browser.
 */
describe('Dates and dialogs under large text', () => {
  const ROOT = `${process.cwd()}/src/app`;
  const templates = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = `${dir}/${name}`;
      if (statSync(path).isDirectory()) return templates(path);
      return /\.(ts|html)$/.test(name) && !name.endsWith('.spec.ts') ? [path] : [];
    });

  it('every single-date field keeps room for a whole date ("18 Dec 2026") and its row wraps instead of shrinking it', () => {
    const issues: string[] = [];
    for (const file of templates(`${ROOT}/pages`)) {
      const source = readFileSync(file, 'utf8');
      for (const m of source.matchAll(/<qa-date-picker\b[^>]*>/g)) {
        if (/mode="range"/.test(m[0])) continue;
        const before = source.slice(0, m.index);
        const wrapper = [...before.matchAll(/<span class="relative flex[^"]*"/g)].at(-1)?.[0] ?? '';
        const row = [...before.slice(0, before.lastIndexOf(wrapper)).matchAll(/<span class="flex[^"]*"/g)].at(-1)?.[0] ?? '';
        const where = `${file.slice(ROOT.length + 1)}:${before.split('\n').length}`;
        if (!/min-w-\[min\(100%,calc\(11ch\+/.test(wrapper)) issues.push(`${where} date wrapper has no whole-date minimum width`);
        if (!/\bflex-wrap\b/.test(row)) issues.push(`${where} date row does not wrap`);
      }
    }
    expect(issues).toEqual([]);
  });

  it('a dialog body that scrolls shows a shadow at the edge with more content (qa-scroll-hint)', () => {
    const dialog = readFileSync(`${ROOT}/ui/dialog/qa-dialog.ts`, 'utf8');
    expect(dialog).toMatch(/class="qa-scroll-hint [^"]*overflow-y-auto/);
    expect(readFileSync(`${process.cwd()}/src/styles.css`, 'utf8')).toMatch(/@utility qa-scroll-hint\b/);
  });
});
