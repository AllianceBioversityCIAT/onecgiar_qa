import { Component, input } from '@angular/core';
import { QaLoadingImports } from '../../../ui';

/**
 * Placeholder of the reopen preview / summary while it is read (loading rule, 2026-10-28): the same rows as the
 * real list (a right-aligned number, then the sentence) and the notice under it.
 */
@Component({
  selector: 'qa-cycle-step-reopen-skeleton',
  imports: [QaLoadingImports],
  template: `
    <qa-loading [label]="label()" class="flex flex-col gap-2">
      @for (w of widths; track $index) {
        <div class="flex items-center gap-2.5 py-0.5">
          <qa-skeleton class="h-4 w-[3.5ch] flex-none rounded-md" />
          <qa-skeleton class="h-3.5 rounded-full" [class]="w" />
        </div>
      }
      <qa-skeleton class="mt-1 h-11 w-full rounded-lg" />
    </qa-loading>
  `,
})
export class StepReopenSkeleton {
  readonly label = input('Checking what reopening step 1 will do');
  protected readonly widths = ['w-56 max-w-[70%]', 'w-64 max-w-[78%]', 'w-44 max-w-[60%]'];
}
