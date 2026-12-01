import { Component } from '@angular/core';
import { QaLoadingImports, skeletonRows } from '../../../ui';

/**
 * The load drawer's preview while it loads, in the shape of what is coming: the summary card (big total, the round it
 * enters, the knowledge products line) and the two breakdown groups, each row a name, a count and its bar.
 * Five rows per group: ten in all, like any list (client/CLAUDE.md § Loading states).
 */
@Component({
  selector: 'qa-cycle-load-preview-skeleton',
  imports: [QaLoadingImports],
  host: { class: 'block' },
  template: `
    <qa-loading label="Loading the preview" class="flex flex-col gap-5">
      <div data-testid="load-hero-skeleton" class="flex flex-col gap-3 rounded-xl bg-(--tint) px-5 py-4 ring-1 ring-(--tint-border) ring-inset">
        <div class="flex flex-wrap items-center gap-x-2.5 gap-y-2">
          <qa-skeleton class="h-8 w-16" />
          <qa-skeleton class="h-4 w-40" />
          <qa-skeleton class="h-5 w-48 rounded-md" />
        </div>
        <div class="flex flex-col gap-2 border-t border-(--tint-border) pt-3">
          <qa-skeleton class="h-3.5 w-64 max-w-full" />
          <qa-skeleton class="h-3 w-72 max-w-full" />
        </div>
      </div>
      <div class="grid gap-6 sm:grid-cols-2">
        @for (g of groups; track g) {
          <div class="flex flex-col gap-2.5">
            <qa-skeleton class="mb-0.5 h-3 w-28" />
            @for (i of rows; track i) {
              <div data-testid="load-breakdown-row-skeleton" class="flex flex-col gap-1.5">
                <div class="flex items-center justify-between gap-3"><qa-skeleton class="h-3.5 w-36" /><qa-skeleton class="h-3.5 w-8" /></div>
                <qa-skeleton class="h-[5px] w-full rounded-full" />
              </div>
            }
          </div>
        }
      </div>
    </qa-loading>
  `,
})
export class LoadPreviewSkeleton {
  protected readonly groups = [0, 1];
  protected readonly rows = skeletonRows(5);
}
