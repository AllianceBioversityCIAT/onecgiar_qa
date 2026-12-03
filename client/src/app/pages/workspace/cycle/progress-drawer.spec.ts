import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { PROGRAMS, PROGRAM_PROGRESS } from './cycle.mock';
import { ProgressDrawer, StepProgress } from './progress-drawer';

@Component({
  imports: [ProgressDrawer],
  template: `<qa-cycle-progress-drawer [(open)]="open" [progress]="progress()" />`,
})
class Host {
  readonly open = signal(true);
  readonly progress = signal<StepProgress>({ title: 'Assessors review', subtitle: 'Official · closes 11 Sep 2026', pct: 40, done: 4, of: 10 });
}

describe('ProgressDrawer on a live timeline', () => {
  async function render(): Promise<void> {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  it('shows the real overall count and no invented per-program rows', async () => {
    await render();
    const text = document.body.textContent ?? '';
    expect(text).toContain('4 of 10');
    for (const r of PROGRAM_PROGRESS) {
      expect(text).not.toContain(PROGRAMS[r.code]);
    }
    expect(text).toContain('Progress per program is not available yet.');
  });

  it('has no dead "Export comments" button (the export endpoint does not exist yet, P2-3914)', async () => {
    await render();
    const labels = [...document.querySelectorAll('button')].map((b) => b.textContent?.trim());
    expect(labels).not.toContain('Export comments');
  });
});
