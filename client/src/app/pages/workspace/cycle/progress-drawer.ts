import { Component, input, model } from '@angular/core';
import { QaDrawerImports, QaProgress } from '../../../ui';
import { formatNumber } from './cycle.logic';

export interface StepProgress {
  title: string;
  subtitle: string;
  pct: number;
  done: number;
  of: number;
}

/** "View progress" drawer of the running step: overall count (the per-program breakdown has no API yet). */
@Component({
  selector: 'qa-cycle-progress-drawer',
  imports: [QaDrawerImports, QaProgress],
  template: `
    @let p = progress();
    <qa-drawer [(open)]="open" [title]="p.title" [subtitle]="p.subtitle" width="720px">
      @if (open()) {
        <div class="flex flex-col gap-1">
          <span class="font-(family-name:--qa-mono) text-(length:--fs-26) font-bold text-(--text) tabular-nums">{{ fmt(p.done) }} of {{ fmt(p.of) }}</span>
          <span class="text-(length:--fs-13) text-(--text-3)">reviewed in this step</span>
          <qa-progress [value]="p.pct" [max]="100" aria-label="Reviewed in this step" class="mt-2 h-2!" />
        </div>
        <!-- TODO(api): per-program progress of the step. Nothing is invented meanwhile. -->
        <p role="status" class="m-0 text-(length:--fs-13) text-(--text-3)">Progress per program is not available yet.</p>
      }
      <!-- "Export comments" is hidden until the export endpoint exists (Jira P2-3914). -->
    </qa-drawer>
  `,
})
export class ProgressDrawer {
  readonly open = model(false);
  readonly progress = input.required<StepProgress>();

  protected readonly fmt = formatNumber;
}
