import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { QaTooltip } from './qa-tooltip';

@Component({
  imports: [QaTooltip],
  template: `
    <button type="button" data-testid="info" qaTooltip="CGIAR centers that contributed." aria-label="Field guidance">i</button>
    <button type="button" data-testid="quiet" qaTooltip="Hover only." [qaTooltipTouch]="false">q</button>
    <p data-testid="elsewhere">page</p>
  `,
})
class Host {}

/** jsdom has no PointerEvent constructor: a plain event carrying `pointerType`. */
function pointer(el: Element, type: string, pointerType: string): void {
  const event = new Event(type, { bubbles: true });
  Object.defineProperty(event, 'pointerType', { value: pointerType });
  el.dispatchEvent(event);
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 20));
const tooltip = () => document.body.querySelector('[role="tooltip"]');

describe('QaTooltip on touch (UX sweep 15-Dec: the ⓘ never opened on a phone)', () => {
  const render = () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    return { fixture, el, info: el.querySelector('[data-testid="info"]')!, quiet: el.querySelector('[data-testid="quiet"]')! };
  };

  it('a tap opens it, a second tap closes it', async () => {
    const { fixture, info } = render();
    pointer(info, 'pointerup', 'touch');
    await tick();
    fixture.detectChanges();
    expect(tooltip()?.textContent).toContain('CGIAR centers that contributed.');
    pointer(info, 'pointerup', 'touch');
    await tick();
    fixture.detectChanges();
    expect(tooltip()?.getAttribute('data-state') ?? 'closed').toBe('closed');
  });

  it('a tap elsewhere closes a tooltip a tap opened', async () => {
    const { fixture, el, info } = render();
    pointer(info, 'pointerup', 'touch');
    await tick();
    fixture.detectChanges();
    expect(tooltip()).not.toBeNull();
    pointer(el.querySelector('[data-testid="elsewhere"]')!, 'pointerdown', 'touch');
    await tick();
    fixture.detectChanges();
    expect(tooltip()?.getAttribute('data-state') ?? 'closed').toBe('closed');
  });

  it('a mouse click does not toggle it (mouse keeps hover), and qaTooltipTouch="false" opts out of taps', async () => {
    const { fixture, info, quiet } = render();
    pointer(info, 'pointerup', 'mouse');
    pointer(quiet, 'pointerup', 'touch');
    await tick();
    fixture.detectChanges();
    expect(tooltip()).toBeNull();
  });
});
