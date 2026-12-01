import { Component, Type } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideBrnPopoverConfig } from '@spartan-ng/brain/popover';
import { AssessorsStore } from '../../pages/workspace/assessors/assessors-store';
import { TeamMember } from '../../pages/workspace/assessors/assessors.models';
import { AssessorRoleCell } from '../../pages/workspace/assessors/role-cell';
import { AssessorTypesCell } from '../../pages/workspace/assessors/types-cell';
import { QaDatePicker } from '../date-picker/qa-date-picker';
import { QaMultiSelect } from '../multi-select/qa-multi-select';
import { QaSelect } from '../select/qa-select';
import { POPOVER_VIEWPORT_MARGIN, QaPopover, QaPopoverImports } from './qa-popover';

const PANEL = { width: 280, height: 320 };

/** A 28 px calendar button and a 280 px panel, anchored to the button's end edge like the date picker. */
@Component({
  imports: [QaPopoverImports],
  providers: [provideBrnPopoverConfig({ align: 'end', sideOffset: 6 })],
  template: `
    <div qaPopover class="flex">
      <button brnPopoverTrigger type="button" id="trigger">Pick</button>
      <ng-template brnPopoverContent><div id="panel">Calendar</div></ng-template>
    </div>
  `,
})
class Host {}

interface Box {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/**
 * jsdom has no layout: give the screen, the trigger and the overlay pane the sizes a phone or a desktop would give
 * them, so the CDK computes the same position it computes in the browser.
 */
function layout(screen: { width: number; height: number }, trigger: Box): void {
  const root = document.documentElement;
  Object.defineProperty(root, 'clientWidth', { configurable: true, get: () => screen.width });
  Object.defineProperty(root, 'clientHeight', { configurable: true, get: () => screen.height });
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: screen.width });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: screen.height });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const box: Box =
      this.id === 'trigger'
        ? trigger
        : this.classList.contains('cdk-overlay-pane')
          ? { left: 0, top: 0, ...PANEL }
          : { left: 0, top: 0, width: 0, height: 0 };
    return DOMRect.fromRect({ x: box.left, y: box.top, width: box.width, height: box.height });
  });
}

/** Left and right edges of the opened pane, from the styles the CDK wrote. */
function paneEdges(): { left: number; right: number } {
  const pane = document.querySelector<HTMLElement>('.cdk-overlay-pane');
  expect(pane, 'the popover did not open').not.toBeNull();
  const width = document.documentElement.clientWidth;
  const left = pane!.style.left ? parseFloat(pane!.style.left) : width - parseFloat(pane!.style.right) - PANEL.width;
  return { left, right: left + PANEL.width };
}

async function open(): Promise<ComponentFixture<Host>> {
  const fixture = TestBed.createComponent(Host);
  fixture.detectChanges();
  document.querySelector<HTMLButtonElement>('#trigger')!.click();
  fixture.detectChanges();
  await fixture.whenStable();
  return fixture;
}

describe('QaPopover position', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.querySelectorAll('.cdk-overlay-container').forEach((c) => (c.innerHTML = ''));
  });

  it('keeps a panel that fits on neither side of its trigger whole and inside a 320 px phone', async () => {
    // The date buttons of "New complementary batch" at 320 px (measured on qatest, 30-nov): x 131–159.
    layout({ width: 320, height: 800 }, { left: 131, top: 300, width: 28, height: 28 });
    await open();

    const { left, right } = paneEdges();
    expect(left).toBeGreaterThanOrEqual(POPOVER_VIEWPORT_MARGIN);
    expect(right).toBeLessThanOrEqual(320 - POPOVER_VIEWPORT_MARGIN);
  });

  it('keeps it inside a 390 px phone too', async () => {
    layout({ width: 390, height: 844 }, { left: 201, top: 300, width: 28, height: 28 });
    await open();

    const { left, right } = paneEdges();
    expect(left).toBeGreaterThanOrEqual(POPOVER_VIEWPORT_MARGIN);
    expect(right).toBeLessThanOrEqual(390 - POPOVER_VIEWPORT_MARGIN);
  });

  it('opens anchored to the trigger end edge when it fits (desktop, unchanged)', async () => {
    layout({ width: 1440, height: 900 }, { left: 1000, top: 300, width: 28, height: 28 });
    await open();

    expect(paneEdges().right).toBe(1028);
  });

  it('closes from its trigger like any spartan popover', async () => {
    layout({ width: 1440, height: 900 }, { left: 1000, top: 300, width: 28, height: 28 });
    const fixture = await open();
    expect(document.querySelector('#panel')).not.toBeNull();

    document.querySelector<HTMLButtonElement>('#trigger')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(fixture.debugElement.query(By.directive(QaPopover)).injector.get(QaPopover).stateComputed()).toBe('closed');
  });
});

describe('QaPopover users', () => {
  const member = {
    id: '1',
    nick: 'TEST',
    name: 'Test User',
    role: 'Assessor',
    types: [],
    assessTypes: [],
    leadTypes: [],
    lead: false,
    noRole: false,
  } as unknown as TeamMember;

  const cases: readonly [string, Type<unknown>, Record<string, unknown>][] = [
    ['date picker', QaDatePicker, {}],
    ['select', QaSelect, { options: [{ value: 'a', label: 'A' }], label: 'Round' }],
    ['multi-select', QaMultiSelect, { options: [{ value: 'a', label: 'A' }], label: 'Programs' }],
    ['assessor role cell', AssessorRoleCell, { member }],
    ['assessor types cell', AssessorTypesCell, { member }],
  ];

  it.each(cases)('the %s opens its panel through QaPopover', (_name, component, inputs) => {
    TestBed.configureTestingModule({ providers: [{ provide: AssessorsStore, useValue: {} }] });
    const fixture = TestBed.createComponent(component);
    for (const [key, value] of Object.entries(inputs)) fixture.componentRef.setInput(key, value);
    fixture.detectChanges();

    expect(fixture.debugElement.query(By.directive(QaPopover))).not.toBeNull();
  });
});
