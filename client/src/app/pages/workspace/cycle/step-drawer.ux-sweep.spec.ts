import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { OFFICIAL_TIMELINE, TIMELINES } from './cycle.mock';
import { StepDrawer, StepRequest } from './step-drawer';

// UX sweep 15-Dec: a live step that does not start a QA round still takes a sync while it is in force
// (contract timeline-sync: "sync at any step, into the round in force"), so its "Loads results" row must not
// answer a bare "No" next to "Load results into this step".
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
  it('a live step that starts no round says which round a load joins, never a bare "No" beside the load action', async () => {
    await mount(1);
    expect(loadBtn()).toBeTruthy(); // the sync rule is unchanged: the step in force still takes a load
    expect(loadValue()).toBe('Joins QA round 1');
    expect(loadSection().textContent).not.toMatch(/\bNo\s*$/);
  });

  it('counts the round from the steps that start one (step 4 joins round 2)', async () => {
    await mount(3);
    expect(loadValue()).toBe('Joins QA round 2');
  });

  it('a live step that starts a round keeps "Yes" and its "Starts QA round" tag', async () => {
    await mount(0);
    expect(loadValue()).toBe('Yes');
    expect(loadSection().textContent).toContain('Starts QA round 1');
  });

  it('footer on a phone: the load action takes its own row, Cancel and the primary Save stay together and last', async () => {
    await mount(1);
    const labels = footerButtons().map((b) => b.textContent?.trim());
    expect(labels).toEqual(['Load results into this step', 'Cancel', 'Save step']);
    expect(loadBtn()!.classList).toContain('max-sm:basis-full');
    // Labels may wrap (qaBtn) rather than being cut.
    for (const b of footerButtons()) expect(b.classList).toContain('whitespace-normal');
  });
});
