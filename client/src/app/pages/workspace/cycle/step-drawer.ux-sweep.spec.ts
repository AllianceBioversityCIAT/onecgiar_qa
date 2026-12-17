import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { OFFICIAL_TIMELINE, TIMELINES } from './cycle.mock';
import { StepDrawer, StepRequest } from './step-drawer';

// Santi, 15-Dec: "Load results into this step" is only offered on the steps that load results (the ones that start a
// QA round); on the others it is not shown.
const SUB = TIMELINES.find((t) => t.id !== OFFICIAL_TIMELINE.id)!; // steps 1 and 3 start rounds 1 and 2

@Component({
  imports: [StepDrawer],
  template: `<qa-cycle-step-drawer [(open)]="open" [request]="request()" [live]="true" [loadable]="loadable()" (loadIntoStep)="loads = loads + 1" />`,
})
class Host {
  readonly open = signal(true);
  readonly request = signal<StepRequest>({ timeline: SUB, isOfficial: false, index: 1 });
  readonly loadable = signal(true);
  loads = 0;
}

async function mount(index: number, loadable = true): Promise<ComponentFixture<Host>> {
  const fixture = TestBed.createComponent(Host);
  fixture.componentInstance.request.set({ timeline: SUB, isOfficial: false, index });
  fixture.componentInstance.loadable.set(loadable);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  return fixture;
}

const loadSection = () => document.querySelector<HTMLElement>('section[aria-labelledby=cycle-step-load]')!;
const loadValue = () => document.querySelector<HTMLElement>('[data-testid=cycle-step-load-value]')?.textContent?.trim() ?? '';
const footerButtons = () => [...document.querySelector('[data-drawer-footer]')!.querySelectorAll<HTMLButtonElement>('button')];
const loadBtn = () => footerButtons().find((b) => b.textContent?.trim() === 'Load results into this step');

describe('StepDrawer UX sweep (15-Dec)', () => {
  it('Santi 15-Dec: a step that starts no QA round says "No" and shows no "Load results into this step" button', async () => {
    await mount(1);
    expect(loadBtn()).toBeUndefined();
    expect(loadValue()).toBe('No');
    // The note follows the value: no "by hand" next to a "No".
    expect(loadSection().textContent).not.toContain('by hand');
    expect(loadSection().textContent).toContain('Results are not loaded into this step.');
  });

  it('step 4 (no round either) offers no load button and says "No"', async () => {
    await mount(3);
    expect(loadBtn()).toBeUndefined();
    expect(loadValue()).toBe('No');
  });

  it('a live step that starts a round keeps "Yes" and says results enter QA here, starting its round', async () => {
    await mount(0);
    expect(loadValue()).toBe('Yes');
    expect(loadSection().textContent).toContain('Results enter QA here');
    expect(loadSection().textContent).toContain('QA round 1 starts here');
    expect(loadSection().textContent).toContain('You load results into this step by hand');
    expect(loadSection().textContent).not.toContain('Results are not loaded');
  });

  it('a live step that starts a round and has not loaded yet offers the load action', async () => {
    await mount(2);
    expect(loadValue()).toBe('Yes');
    expect(loadBtn()).toBeTruthy();
  });

  it('footer on a phone: the load action takes its own row, Cancel and the primary Save stay together and last', async () => {
    await mount(2);
    const labels = footerButtons().map((b) => b.textContent?.trim());
    expect(labels).toEqual(['Load results into this step', 'Cancel', 'Save step']);
    expect(loadBtn()!.classList).toContain('max-sm:basis-full');
    // Labels may wrap (qaBtn) rather than being cut.
    for (const b of footerButtons()) expect(b.classList).toContain('whitespace-normal');
  });
});
