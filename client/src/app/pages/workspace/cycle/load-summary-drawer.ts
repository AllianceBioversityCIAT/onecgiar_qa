import { Component, computed, input, model } from '@angular/core';
import { isEarlyLoad } from '../../../core/api/loads.models';
import { QaButtonImports, QaDrawerImports, QaLoadingImports } from '../../../ui';
import { FinishedLoad } from './cycle-loads';
import { formatNumber } from './cycle.logic';
import { LoadDrawerNames } from './load-drawer';
import { LoadReturned } from './load-returned';
import { LoadBreakdown, programRows, typeRows } from './load-breakdown';
import { failureLabel, skipLabel } from './load.copy';

/**
 * What a sync did when it ended, in the round it entered: loaded (new and re-submitted, by program and type),
 * skipped with reason, auto-validated KPs, and results returned in round 1 not submitted again.
 */
@Component({
  selector: 'qa-cycle-load-summary-drawer',
  imports: [QaButtonImports, QaDrawerImports, QaLoadingImports, LoadReturned, LoadBreakdown],
  template: `
    <qa-drawer [(open)]="open" [title]="title()" [subtitle]="subtitle()" width="720px">
      @if (open() && load(); as l) {
        @let s = l.detail.summary;
        @if (l.detail.status === 'failed') {
          <p role="alert" class="m-0 rounded-lg bg-(--st-editing-bg) px-[14px] py-3 text-(length:--fs-13) leading-[1.55] text-(--st-editing-fg)">{{ failure(l.detail.failureReason) }}</p>
        }
        <div class="grid gap-3 max-sm:grid-cols-1" [class]="totals().length === 3 ? 'grid-cols-3' : 'grid-cols-2'">
          @for (n of totals(); track n.label) {
            <div [qaReveal]="$index" class="flex flex-col gap-1 rounded-lg bg-(--surface-3) px-[14px] py-3">
              <span class="font-(family-name:--qa-mono) text-(length:--fs-26) font-bold text-(--text) tabular-nums">{{ fmt(n.value) }}</span>
              <span class="text-(length:--fs-13) text-(--text-3)">{{ n.label }}</span>
            </div>
          }
        </div>
        @if (s.loadedResubmitted > 0) {
          <p class="m-0 text-(length:--fs-13) leading-[1.55] text-(--text-2)">
            <span class="font-(family-name:--qa-mono) font-semibold text-(--text) tabular-nums">{{ fmt(s.loadedNew) }}</span> new and
            <span class="font-(family-name:--qa-mono) font-semibold text-(--text) tabular-nums">{{ fmt(s.loadedResubmitted) }}</span> submitted again after being returned in round 1.
          </p>
        }
        @if (s.byProgram.length || s.byResultType.length) {
          <div class="grid gap-6 sm:grid-cols-2">
            <qa-cycle-load-breakdown heading="Loaded by science program" [rows]="programs()" />
            <qa-cycle-load-breakdown heading="Loaded by result type" [rows]="types()" />
          </div>
        }
        @if (s.skipped.length) {
          <div>
            <h3 class="m-0 mb-1 text-(length:--fs-12) font-medium text-(--text-muted)">Skipped</h3>
            <ul class="m-0 flex list-none flex-col p-0">
              @for (row of s.skipped; track row.reason) {
                <li class="flex min-h-9 items-center justify-between gap-3 border-b border-(--surface-4)">
                  <span class="min-w-0 text-(length:--fs-13) text-(--text-2)">{{ skip(row.reason) }}</span>
                  <span class="font-(family-name:--qa-mono) text-(length:--fs-13) font-semibold text-(--text-2) tabular-nums">{{ fmt(row.count) }}</span>
                </li>
              }
            </ul>
          </div>
        }
        @if (s.returnedNotResubmitted?.total) {
          <qa-cycle-load-returned [returned]="s.returnedNotResubmitted" [names]="names()" />
        }
      }
      <div qaDrawerFooter class="contents">
        <button hlmBtn qaBtn tone="primary" type="button" (click)="open.set(false)">Done</button>
      </div>
    </qa-drawer>
  `,
})
export class LoadSummaryDrawer {
  readonly open = model(false);
  readonly load = input<FinishedLoad | null>(null);
  readonly names = input.required<LoadDrawerNames>();

  protected readonly fmt = formatNumber;
  protected readonly skip = skipLabel;
  protected readonly failure = failureLabel;

  protected readonly programs = computed(() => programRows(this.load()?.detail.summary.byProgram ?? [], this.names()));
  protected readonly types = computed(() => typeRows(this.load()?.detail.summary.byResultType ?? [], this.names()));
  /** Failed first; then by how the results came in: a sync, or an early move titled by its way (none known when resumed). */
  protected readonly title = computed(() => {
    const l = this.load();
    if (l?.detail.status === 'failed') return 'The load stopped';
    if (!l || !isEarlyLoad(l.detail)) return 'Results loaded from the Reporting Tool';
    if (l.way === 'catch-up') return 'Resubmitted results brought into round 2';
    if (l.way === 'step-three') return 'Results moved ahead to step 3';
    return 'Results brought into round 2';
  });
  protected readonly subtitle = computed(() => {
    const l = this.load();
    return l ? `${l.timelineName} · QA round ${l.detail.round}, step ${l.detail.stepPosition}` : '';
  });
  protected readonly totals = computed(() => {
    const s = this.load()?.detail.summary;
    if (!s) return [];
    const skipped = s.skipped.reduce((n, r) => n + r.count, 0);
    const totals = [
      { label: 'loaded', value: s.loaded },
      { label: 'skipped', value: skipped },
    ];
    // Knowledge products are released as QAed only when the load completes (contract § 6).
    if (this.load()?.detail.status === 'completed') {
      totals.push({ label: 'knowledge products auto-validated', value: s.kpGroups.autoChecked + s.kpGroups.notInQa });
    }
    return totals;
  });
}
