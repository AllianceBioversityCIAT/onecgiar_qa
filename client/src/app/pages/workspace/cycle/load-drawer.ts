import { Component, computed, inject, input, linkedSignal, model, output } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { LoadsApi } from '../../../core/api/loads-api';
import { LOAD_ERROR, LoadPreview } from '../../../core/api/loads.models';
import { toApiError } from '../../../core/http/api-envelope';
import { QaButtonImports, QaDrawerImports, QaSelect, QaSelectOption } from '../../../ui';
import { RomeClock } from '../../../core/domain/rome-clock';
import { Timeline } from './cycle.mock';
import { formatNumber, stepInForce, stepRound } from './cycle.logic';
import { CATALOG_MISSING_MESSAGE, WINDOW_CLOSED_MESSAGE, skipLabel } from './load.copy';
import { LoadReturned } from './load-returned';
import { LoadBreakdown, programRows, typeRows } from './load-breakdown';
import { LoadPreviewSkeleton } from './load-preview-skeleton';

/** What opens the load drawer: the page button, a timeline menu ("Load results into QA round N") or the step drawer. */
export interface RunRequest {
  /** View id of the timeline to preselect (`null`: the first one that can load). */
  timelineId: string | null;
  /** Opened from the drawer of the step in force: shows the "From step N" tag. */
  fromStep: boolean;
}

export interface LoadDrawerNames {
  program(id: number, code?: string): string;
  type(key: string): string;
}

/**
 * "Load results into QA": pick a timeline, see its scope read-only and the server's preview, then start the
 * sync. It can start at any step until the last one closes and goes into the QA round of the step in force
 * (the preview's `round` / `stepPosition`). The scope is the timeline's own; the server takes no filters.
 */
@Component({
  selector: 'qa-cycle-load-drawer',
  imports: [QaButtonImports, QaDrawerImports, QaSelect, LoadReturned, LoadBreakdown, LoadPreviewSkeleton],
  template: `
    <qa-drawer [(open)]="open" title="Load results into QA" subtitle="Brings the results science programs have submitted into the current QA round of a timeline. Results already in QA are not affected." width="720px">
      @if (open()) {
        <div class="flex flex-col items-start gap-[6px]">
          <div class="flex items-center gap-1">
            <span class="text-(length:--fs-13) font-medium text-(--text-2)">Timeline</span>
            @if (fromStep()) {
              <span class="ml-1 rounded-md border border-(--border) px-1.5 py-px text-(length:--fs-12) font-medium whitespace-nowrap text-(--text-3)">From step {{ fromStepNumber() }}</span>
            }
          </div>
          @if (options().length) {
            <qa-select [(value)]="selectedId" [options]="options()" label="Timeline" placeholder="Select a timeline" panelWidth="440px" class="w-full max-w-[420px]" />
          } @else {
            <p class="m-0 text-(length:--fs-14) text-(--text-3)">No timeline can take results now: the last step has closed on all of them.</p>
          }
        </div>
        @if (selected(); as t) {
          <!-- The timeline's scope as data: each label over its values, the programs and types as chips. -->
          <dl data-testid="load-scope" class="m-0 grid grid-cols-1 rounded-lg border border-(--border) sm:grid-cols-2">
            <div class="flex min-w-0 flex-col gap-1.5 border-b border-(--border) px-4 py-3 sm:border-r sm:border-b-0">
              <dt class="text-(length:--fs-12) font-medium text-(--text-4)">Science programs</dt>
              <dd class="m-0">
                @if (t.programs.length) {
                  <ul class="m-0 flex list-none flex-wrap gap-1.5 p-0">
                    @for (code of t.programs; track code) {
                      <li data-testid="load-scope-program" class="qa-tag whitespace-normal">{{ code }}</li>
                    }
                  </ul>
                } @else {
                  <span class="text-(length:--fs-13) text-(--text-2)">All programs</span>
                }
              </dd>
            </div>
            <div class="flex min-w-0 flex-col gap-1.5 px-4 py-3">
              <dt class="text-(length:--fs-12) font-medium text-(--text-4)">Result types</dt>
              <dd class="m-0">
                @if (t.types.length) {
                  <ul class="m-0 flex list-none flex-wrap gap-1.5 p-0">
                    @for (type of t.types; track type) {
                      <li data-testid="load-scope-type" class="qa-tag whitespace-normal">{{ type }}</li>
                    }
                  </ul>
                } @else {
                  <span class="text-(length:--fs-13) text-(--text-2)">All result types</span>
                }
              </dd>
            </div>
          </dl>
        }

        @if (selected()) {
          @if (preview.isLoading()) {
            <qa-cycle-load-preview-skeleton />
          } @else if (previewError(); as err) {
            <div role="alert" class="flex flex-wrap items-center gap-3 rounded-xl bg-(--st-editing-bg) px-5 py-4 text-(length:--fs-13) leading-[1.55] text-(--st-editing-fg)">
              <span class="min-w-0 flex-1">
                {{ err.retry ? 'We could not get the preview. ' : '' }}{{ err.message }}
                @if (err.reference) {
                  <span class="mt-1 block font-(family-name:--qa-mono) text-(length:--fs-12) break-all">Reference: {{ err.reference }}</span>
                }
              </span>
              @if (err.retry) {
                <button hlmBtn qaBtn tone="secondary" type="button" (click)="preview.reload()">Try again</button>
              }
            </div>
          } @else if (preview.value(); as p) {
            <section aria-live="polite" class="flex flex-col gap-5">
              @if (p.toLoad.total > 0) {
                <!-- What "Load results" does, readable in two seconds: the total, big, and where it goes; the detail under a line. -->
                <div data-testid="load-hero" class="flex flex-col gap-3 rounded-xl bg-(--tint) px-5 py-4 ring-1 ring-(--tint-border) ring-inset">
                  <p class="m-0 flex flex-wrap items-baseline gap-x-2.5 gap-y-1.5">
                    <span data-testid="load-total" class="text-(length:--fs-30) leading-[1.05] font-bold tracking-[-0.02em] text-(--text) tabular-nums">{{ fmt(p.toLoad.total) }}</span>
                    <span class="text-(length:--fs-16) font-semibold text-(--text-2)"> {{ p.toLoad.total === 1 ? 'result' : 'results' }} will be loaded into </span>
                    <span data-testid="load-target" class="qa-tag border-(--tint-border) bg-(--surface) whitespace-normal text-(--text-2)">QA round {{ p.round }} · Step {{ p.stepPosition }} · {{ p.phaseYear }} phase</span>
                  </p>
                  <div class="flex flex-col gap-1.5 border-t border-(--tint-border) pt-3 text-(length:--fs-13) leading-[1.5] text-(--text-2)">
                    @if (p.toLoad.resubmitted > 0) {
                      <p class="m-0">
                        <span class="font-semibold text-(--text) tabular-nums">{{ fmt(p.toLoad.new) }}</span> new and
                        <span class="font-semibold text-(--text) tabular-nums">{{ fmt(p.toLoad.resubmitted) }}</span> submitted again after being returned in round 1.
                      </p>
                    }
                    @if (kpTotal(p)) {
                      <p data-testid="load-kp" class="m-0 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        <span class="text-(--text-3)">Knowledge products: </span>
                        <span><span class="font-semibold text-(--text) tabular-nums">{{ fmt(p.kpGroups.review) }}</span> to review </span>
                        <!-- The separator travels with the part after it, so a wrap never leaves it hanging at the end of a line. -->
                        <span><span aria-hidden="true" class="mr-2 text-(--text-muted)">·</span><span class="font-semibold text-(--text) tabular-nums">{{ fmt(p.kpGroups.autoChecked + p.kpGroups.notInQa) }}</span> auto-validated (not assessed)</span>
                      </p>
                    }
                    <p class="m-0 text-(length:--fs-12) text-(--text-3)">This is an estimate: the load checks every result again and may skip a few more.</p>
                  </div>
                </div>
              } @else {
                <div data-testid="load-hero" class="flex flex-col gap-1.5 rounded-xl border border-(--border) bg-(--surface-2) px-5 py-4">
                  <p class="m-0 flex flex-wrap items-baseline gap-x-2.5">
                    <span data-testid="load-total" class="text-(length:--fs-30) leading-[1.05] font-bold tracking-[-0.02em] text-(--text-3) tabular-nums">0</span>
                    <span class="text-(length:--fs-16) font-semibold text-(--text-2)"> results to load</span>
                  </p>
                  <p class="m-0 text-(length:--fs-13) text-(--text-3)">No new submitted results match this timeline right now.</p>
                </div>
              }
              @if (p.window === 'closed') {
                <p role="status" class="m-0 rounded-lg bg-(--st-editing-bg) px-3 py-2 text-(length:--fs-13) text-(--st-editing-fg)">{{ windowClosed }}</p>
              }
              @if (p.toLoad.byProgram.length || p.toLoad.byResultType.length) {
                <div class="grid gap-6 sm:grid-cols-2">
                  <qa-cycle-load-breakdown heading="By science program" [rows]="programRows()" />
                  <qa-cycle-load-breakdown heading="By result type" [rows]="typeRows()" />
                </div>
              }
              @if (p.skipped.length) {
                <!-- Folded to its count: the reasons are detail, the decision is the load above (23-nov demo). -->
                <details class="group">
                  <summary class="flex min-h-9 cursor-pointer list-none items-center gap-2 rounded-md outline-none focus-visible:shadow-(--focus-ring) [&::-webkit-details-marker]:hidden">
                    <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="var(--text-3)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" class="flex-none transition-transform group-open:rotate-90"><path d="M9 6l6 6-6 6" /></svg>
                    <h3 class="m-0 text-(length:--fs-12) font-medium text-(--text-4)">Will be skipped</h3>
                    <span class="ml-auto font-(family-name:--qa-mono) text-(length:--fs-13) font-semibold text-(--text-2) tabular-nums">{{ fmt(skippedTotal(p.skipped)) }}</span>
                  </summary>
                  <ul class="m-0 flex list-none flex-col p-0">
                    @for (s of p.skipped; track s.reason) {
                      <li class="flex min-h-9 items-center justify-between gap-3 border-b border-(--surface-4)">
                        <span class="min-w-0 text-(length:--fs-13) text-(--text-2)">
                          {{ skip(s.reason) }}
                          @if (s.timelines?.length) {
                            <span class="text-(--text-3)">({{ otherTimelines(s.timelines!) }})</span>
                          }
                        </span>
                        <span class="font-(family-name:--qa-mono) text-(length:--fs-13) font-semibold text-(--text-2) tabular-nums">{{ fmt(s.count) }}</span>
                      </li>
                    }
                  </ul>
                </details>
              }
              @if (p.returnedNotResubmitted?.total) {
                <qa-cycle-load-returned [returned]="p.returnedNotResubmitted" [names]="names()" />
              }
            </section>
          }
        }
        <!-- The rules of a load, folded: worth reading once, never louder than the figure above. -->
        <details data-testid="load-how" class="group rounded-lg border border-(--border)">
          <summary class="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg px-4 outline-none focus-visible:shadow-(--focus-ring) [&::-webkit-details-marker]:hidden">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--text-muted)" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" class="flex-none" aria-hidden="true"><path d="M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 16v-4M12 8h.01" /></svg>
            <span class="text-(length:--fs-13) font-medium text-(--text-2)">How loads work</span>
            <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="var(--text-3)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" class="ml-auto flex-none transition-transform group-open:rotate-90"><path d="M9 6l6 6-6 6" /></svg>
          </summary>
          <p class="m-0 pr-4 pb-3 pl-10 text-(length:--fs-13) leading-[1.55] text-pretty text-(--text-3)">Only submitted, pooled-funding (W1/W2) results of this cycle within the timeline's scope come in. A result can be in one timeline only. Only one load runs at a time in the cycle.</p>
        </details>
        @if (error()) {
          <p role="alert" class="m-0 rounded-lg bg-(--st-editing-bg) px-3 py-2 text-(length:--fs-13) text-(--st-editing-fg)">{{ error() }}</p>
        }
      }
      <div qaDrawerFooter class="contents">
        @if (confirming() && selected(); as t) {
          @if (preview.value(); as p) {
            <div role="alertdialog" aria-label="Confirm the load" class="flex w-full flex-wrap items-center justify-end gap-[10px]">
              <div class="mr-auto flex min-w-0 flex-[1_1_280px] flex-col gap-1">
                <span class="text-(length:--fs-13) leading-[1.55] font-normal text-(--text-2)">{{ confirmText(t, p) }}</span>
              </div>
              <button hlmBtn qaBtn tone="secondary" type="button" (click)="confirming.set(false)">Go back</button>
              <button hlmBtn qaBtn tone="primary" type="button" [loading]="busy()" [disabled]="busy()" (click)="submit()">Yes, load results</button>
            </div>
          }
        } @else {
          <button hlmBtn qaBtn tone="secondary" type="button" (click)="open.set(false)">Cancel</button>
          <button hlmBtn qaBtn tone="primary" type="button" [disabled]="!canStart()" (click)="confirming.set(true)">Load results</button>
        }
      </div>
    </qa-drawer>
  `,
})
export class LoadDrawer {
  private readonly api = inject(LoadsApi);
  /** Re-runs the step guesses when the minute moves (a drawer left open follows the clock). */
  private readonly clock = inject(RomeClock);

  readonly open = model(false);
  readonly request = input.required<RunRequest>();
  /** Timelines that can take a load now (`loadTargets`). */
  readonly targets = input.required<readonly Timeline[]>();
  readonly names = input.required<LoadDrawerNames>();
  /** The start is in flight (spinner, no second tap). */
  readonly busy = input(false);
  /** Why the last start was refused (plain words). */
  readonly error = input<string | null>(null);
  readonly start = output<Timeline>();

  protected readonly fmt = formatNumber;
  protected skippedTotal(rows: readonly { readonly count: number }[]): number {
    return rows.reduce((sum, r) => sum + r.count, 0);
  }
  protected readonly skip = skipLabel;
  protected readonly windowClosed = WINDOW_CLOSED_MESSAGE;

  protected readonly selectedId = linkedSignal<string | null>(() => {
    const wanted = this.request().timelineId;
    const list = this.targets();
    return (wanted && list.some((t) => t.id === wanted) ? wanted : list[0]?.id) ?? null;
  });
  protected readonly selected = computed(() => this.targets().find((t) => t.id === this.selectedId()) ?? null);
  protected readonly fromStep = computed(() => this.request().fromStep && this.selectedId() === this.request().timelineId);
  /** Step in force of the selected timeline, 1-based (front guess; the preview has the server's). */
  protected readonly fromStepNumber = computed(() => {
    const t = this.selected();
    return t ? stepInForce(t, this.clock.minute()) + 1 : 1;
  });
  /** Each target names the round and step a sync would enter now (follows the clock). */
  protected readonly options = computed<QaSelectOption[]>(() => {
    const now = this.clock.minute();
    return this.targets().map((t) => {
      const at = stepInForce(t, now);
      return { value: t.id, label: t.name, description: `QA round ${stepRound(t, at)} · Step ${at + 1} · ${t.steps[at]?.name ?? ''}` };
    });
  });

  /** Server preview of the chosen timeline, fetched only while the drawer is open. */
  protected readonly preview = rxResource<LoadPreview, number | undefined>({
    params: () => (this.open() ? this.selected()?.apiId : undefined),
    stream: ({ params }) => this.api.preview(params),
  });
  protected readonly previewError = computed(() => {
    const e = this.preview.error();
    if (!e) return null;
    const api = toApiError(e);
    if (api.code === LOAD_ERROR.CATALOG_MISSING) return { message: CATALOG_MISSING_MESSAGE, reference: null, retry: false };
    return { message: api.message, reference: api.requestId, retry: true };
  });
  /** Breakdown rows of the preview, named from the catalog (bars are relative to each group's largest row). */
  protected readonly programRows = computed(() => (this.preview.hasValue() ? programRows(this.preview.value().toLoad.byProgram, this.names()) : []));
  protected readonly typeRows = computed(() => (this.preview.hasValue() ? typeRows(this.preview.value().toLoad.byResultType, this.names()) : []));
  protected readonly canStart = computed(() => {
    const p = this.preview.hasValue() ? this.preview.value() : null;
    return !!this.selected() && !!p && p.window === 'open' && p.toLoad.total > 0 && !this.preview.isLoading();
  });

  /** Asked "are you sure?": the write needs a second, explicit tap. Drops when the drawer closes or the timeline changes. */
  protected readonly confirming = linkedSignal<{ open: boolean; id: string | null }, boolean>({
    source: () => ({ open: this.open(), id: this.selectedId() }),
    computation: () => false,
  });

  /** A start was emitted and the parent has not flagged `busy` yet: a second tap in the same frame sends nothing. */
  private readonly sent = linkedSignal<boolean, boolean>({ source: () => this.busy(), computation: () => false });

  /** Names the target and what enters it: a load cannot be undone and its results cannot be moved to another batch. */
  protected confirmText(t: Timeline, p: LoadPreview): string {
    const kind = t.kind === 'Sub-timeline' ? 'Complementary batch' : 'Main batch';
    const n = p.toLoad.total;
    const kps = this.kpTotal(p);
    const count = `${formatNumber(n)} ${n === 1 ? 'result' : 'results'}${kps ? ` (${formatNumber(kps)} ${kps === 1 ? 'knowledge product' : 'knowledge products'})` : ''}`;
    return `Load ${count} into "${t.name}" (${kind}), QA round ${p.round}, step ${p.stepPosition}? This cannot be undone: the results cannot be moved to another batch afterwards.`;
  }

  protected kpTotal(p: LoadPreview): number {
    return p.kpGroups.notInQa + p.kpGroups.autoChecked + p.kpGroups.review;
  }

  protected otherTimelines(list: readonly { name: string; count: number }[]): string {
    return list.map((t) => `${t.name}: ${formatNumber(t.count)}`).join(', ');
  }

  protected submit(): void {
    const t = this.selected();
    if (!t || !this.confirming() || !this.canStart() || this.busy() || this.sent()) return;
    this.sent.set(true);
    this.start.emit(t);
  }
}
