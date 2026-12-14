import { Component } from '@angular/core';
import { QaLoadingImports, skeletonRows } from '../../../ui';

/**
 * The early-move drawer while its matrix loads, in the shape of what is coming: the "Move by" control, the group rows
 * (switch, name over its count line, status tag) and the hero card. Ten rows, like any list (client/CLAUDE.md § Loading states).
 */
@Component({
  selector: 'qa-cycle-early-move-skeleton',
  imports: [QaLoadingImports],
  host: { class: 'block' },
  template: `
    <qa-loading label="Checking which groups are ready" class="flex flex-col gap-5">
      <div data-testid="early-move-skeleton" class="flex flex-col gap-5">
        <div class="flex flex-col gap-1.5">
          <qa-skeleton class="h-3.5 w-16" />
          <qa-skeleton class="h-8 w-80 max-w-full rounded-lg" />
        </div>
        <ul class="m-0 flex list-none flex-col overflow-hidden rounded-[10px] border border-(--border) p-0">
          @for (i of rows; track i) {
            <li class="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 border-t border-(--surface-4) px-3.5 py-3 first:border-t-0">
              <qa-skeleton class="h-[1.125rem] w-8 rounded-full" />
              <div class="flex min-w-0 flex-col gap-1.5">
                <qa-skeleton class="h-3.5 w-48 max-w-full" />
                <qa-skeleton class="h-3 w-32 max-w-full" />
              </div>
              <qa-skeleton class="h-5 w-16 rounded-md" />
            </li>
          }
        </ul>
        <div class="flex flex-col gap-3 rounded-xl bg-(--surface-2) px-5 py-4 ring-1 ring-(--border) ring-inset">
          <div class="flex flex-wrap items-center gap-2.5"><qa-skeleton class="h-8 w-12" /><qa-skeleton class="h-4 w-40" /></div>
          <qa-skeleton class="h-3 w-72 max-w-full" />
        </div>
      </div>
    </qa-loading>
  `,
})
export class EarlyMoveSkeleton {
  protected readonly rows = skeletonRows();
}
