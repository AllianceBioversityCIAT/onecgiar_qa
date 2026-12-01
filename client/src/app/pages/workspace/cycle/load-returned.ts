import { Component, computed, input } from '@angular/core';
import { LoadReturnedNotResubmitted } from '../../../core/api/loads.models';
import { formatNumber } from './cycle.logic';
import type { LoadDrawerNames } from './load-drawer';
import { LoadBreakdown, programRows, typeRows } from './load-breakdown';

/**
 * Results this timeline returned to their program in round 1 that have not been submitted again, by program
 * and by result type (preview and summary of a sync). The parent shows it only when `total > 0`.
 */
@Component({
  selector: 'qa-cycle-load-returned',
  imports: [LoadBreakdown],
  template: `
    <h3 class="m-0 mb-1 text-(length:--fs-12) font-medium text-(--text-4)">
      Waiting for their program: <span class="font-(family-name:--qa-mono) tabular-nums">{{ fmt(returned().total) }}</span>
    </h3>
    <!-- Not the same number as the skip row: that one counts only what the Reporting Tool still lists (contract § 4). -->
    <p class="m-0 mb-2 text-(length:--fs-13) leading-[1.5] text-pretty text-(--text-3)">All results returned in round 1 and not submitted again yet, including any the program has taken back. They come back into this timeline once submitted again.</p>
    <div class="grid gap-4 sm:grid-cols-2 sm:gap-6">
      <qa-cycle-load-breakdown heading="By science program" [level]="4" muted [rows]="programs()" />
      <qa-cycle-load-breakdown heading="By result type" [level]="4" muted [rows]="types()" />
    </div>
  `,
  host: { class: 'block' },
})
export class LoadReturned {
  readonly returned = input.required<LoadReturnedNotResubmitted>();
  readonly names = input.required<LoadDrawerNames>();

  protected readonly fmt = formatNumber;
  protected readonly programs = computed(() => programRows(this.returned().byProgram, this.names()));
  protected readonly types = computed(() => typeRows(this.returned().byResultType, this.names()));
}
