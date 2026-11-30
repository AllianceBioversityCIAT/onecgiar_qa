import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { BrnPopover } from '@spartan-ng/brain/popover';
import { QaDatePicker, calendarOffsetX } from './qa-date-picker';

@Component({ imports: [QaDatePicker], template: `<qa-date-picker />` })
class Host {}

const PANEL = 280;

function setViewport(width: number): void {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
}

describe('QaDatePicker on phones', () => {
  const originalWidth = window.innerWidth;
  afterEach(() => setViewport(originalWidth));

  /** Opens the trigger as a phone would (pointerdown, then click) with a stubbed trigger box and returns the overlay's final left/right. */
  function overlayEdges(width: number, triggerLeft: number): { left: number; right: number } {
    setViewport(width);
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const button: HTMLButtonElement = fixture.nativeElement.querySelector('button');
    const rect = { left: triggerLeft, right: triggerLeft + 28, top: 100, bottom: 128, width: 28, height: 28, x: triggerLeft, y: 100 };
    button.getBoundingClientRect = () => rect as DOMRect;
    button.dispatchEvent(new Event('pointerdown'));
    fixture.detectChanges();
    const popover = fixture.debugElement.query(By.directive(BrnPopover)).injector.get(BrnPopover);
    const first = (popover as unknown as { getAttachPositions(): { offsetX?: number }[] }).getAttachPositions()[0]; // end-aligned, below: the position the CDK takes when it fits
    const right = rect.right + (first.offsetX ?? 0);
    return { left: right - Math.min(PANEL, width - 32), right };
  }

  it('keeps the calendar inside a 390px screen when the trigger is mid-screen', () => {
    // trigger right edge at 150 + 28: end-aligned would put the panel at left = -102
    const { left, right } = overlayEdges(390, 150);
    expect(left).toBeGreaterThanOrEqual(16);
    expect(right).toBeLessThanOrEqual(390 - 16);
  });

  it('keeps the calendar inside a 320px screen at any trigger position', () => {
    for (const triggerLeft of [0, 100, 200, 292]) {
      const { left, right } = overlayEdges(320, triggerLeft);
      expect(left).toBeGreaterThanOrEqual(16);
      expect(right).toBeLessThanOrEqual(320 - 16);
    }
  });

  it('does not move the calendar on desktop', () => {
    const { right } = overlayEdges(1440, 900);
    expect(right).toBe(928);
  });
});

describe('calendarOffsetX', () => {
  it('is 0 when end-aligned fits', () => expect(calendarOffsetX(900, 928, 1440)).toBe(0));
  it('is 0 when only start-aligned fits (the overlay flips on its own)', () => expect(calendarOffsetX(100, 128, 1440)).toBe(0));
  it('clamps into the band when neither fits', () => expect(calendarOffsetX(150, 178, 390)).toBe(118));
});
