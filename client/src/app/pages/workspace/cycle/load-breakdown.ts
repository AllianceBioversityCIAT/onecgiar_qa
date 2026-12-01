import { booleanAttribute, Component, computed, input } from '@angular/core';
import { QaLoadingImports, QaProgress } from '../../../ui';
import { formatNumber } from './cycle.logic';
import type { LoadDrawerNames } from './load-drawer';

export interface LoadBreakdownRow {
  readonly id: string | number;
  readonly label: string;
  readonly count: number;
}

/** "By science program" rows of a preview or a finished load, named from the catalog. */
export function programRows(rows: readonly { programId: number; code?: string; count: number }[], names: LoadDrawerNames): LoadBreakdownRow[] {
  return rows.map((r) => ({ id: r.programId, label: names.program(r.programId, r.code), count: r.count }));
}

/** "By result type" rows of a preview or a finished load, named from the catalog. */
export function typeRows(rows: readonly { key: string; count: number }[], names: LoadDrawerNames): LoadBreakdownRow[] {
  return rows.map((r) => ({ id: r.key, label: names.type(r.key), count: r.count }));
}

let nextId = 0;

/**
 * One group of a load's breakdown ("By science program", "By result type"): each row has its name, its count and a thin
 * bar as wide as the count relative to the group's largest one, so the big groups stand out at a glance. The bar is
 * decorative (`aria-hidden`): the number is already in the text. Names wrap, never cut (phone, large text).
 */
@Component({
  selector: 'qa-cycle-load-breakdown',
  imports: [QaProgress, QaLoadingImports],
  host: { class: 'block min-w-0' },
  template: `
    @if (level() === 4) {
      <h4 [id]="uid" class="m-0 mb-2 text-(length:--fs-12) font-medium text-(--text-4)">{{ heading() }}</h4>
    } @else {
      <h3 [id]="uid" class="m-0 mb-2 text-(length:--fs-12) font-medium text-(--text-4)">{{ heading() }}</h3>
    }
    <ul [attr.aria-labelledby]="uid" class="m-0 flex list-none flex-col gap-2.5 p-0">
      @for (row of rows(); track row.id) {
        <li [qaReveal]="$index" data-testid="load-breakdown-row" class="flex flex-col gap-1.5">
          <span class="flex items-baseline justify-between gap-3">
            <span class="min-w-0 text-(length:--fs-13) break-words hyphens-auto" [class]="muted() ? 'text-(--text-3)' : 'text-(--text-2)'">{{ row.label }} </span>
            <span class="flex-none text-(length:--fs-13) font-semibold tabular-nums" [class]="muted() ? 'text-(--text-2)' : 'text-(--text)'">{{ fmt(row.count) }}</span>
          </span>
          <qa-progress aria-hidden="true" [value]="row.count" [max]="max()" [class]="muted() ? '[&>div]:bg-(--text-muted)' : ''" />
        </li>
      }
    </ul>
  `,
})
export class LoadBreakdown {
  readonly heading = input.required<string>();
  readonly rows = input.required<readonly LoadBreakdownRow[]>();
  /** Heading level: 3 at the top of the drawer, 4 inside a titled block (results waiting for their program). */
  readonly level = input<3 | 4>(3);
  /** Grey bars and text: results that are not part of the load (waiting for their program). */
  readonly muted = input(false, { transform: booleanAttribute });

  protected readonly fmt = formatNumber;
  protected readonly uid = `cycle-breakdown-${++nextId}`;
  /** The largest count of the group fills the bar; at least 1 so an all-zero group draws empty bars. */
  protected readonly max = computed(() => Math.max(1, ...this.rows().map((r) => r.count)));
}
