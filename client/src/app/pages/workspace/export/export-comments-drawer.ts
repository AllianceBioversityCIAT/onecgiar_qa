import { Component, computed, inject, input, linkedSignal, model, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { AssessmentApi } from '../../../core/api/assessment-api';
import { QaStatus } from '../../../core/api/assessment.models';
import { toApiError } from '../../../core/http/api-envelope';
import { Toasts } from '../../../core/http/toasts';
import { QaButtonImports, QaDrawerImports, QaLoadingImports, QaMultiSelect, QaSelectImports, QaSelectOption, QaSwitch } from '../../../ui';
import { CommentsExportDownload } from './comments-export-download';

/** What the button that opens the drawer already knows: the timeline of the API and its steps, in order. */
export interface ExportCommentsPreset {
  /** Server id of the timeline ("Export comments" in a timeline's menu, Cycle). */
  readonly apiTimelineId?: number;
  readonly timelineName?: string;
  /** Step names in order; the server numbers them from 1. */
  readonly steps?: readonly string[];
  /** A step to start on (its position, 1..5). */
  readonly step?: number;
}

/** Columns of the file, in order (F-061; P2-3914 criteria 4 and 5). Shown so people know what they get. */
const COLUMN_GROUPS: readonly { readonly name: string; readonly columns: string }[] = [
  { name: 'Result', columns: 'Code, title, timeline, round, science program, result type, current QA status, assessed by' },
  { name: 'Field', columns: 'Section, field, validation status (green or grey)' },
  { name: 'Comment', columns: 'Step it was made in, comment, reviewer’s nickname, made as Admin, date and time, state (deleted ones marked)' },
  { name: 'Program’s response', columns: 'Accept, Accept with comment, Disagree or Request clarification, its text, who responded and when, the clarification answer' },
  { name: 'Later steps', columns: 'Lead assessor’s decision and comment, third-party broker’s decision and comment, done by PPU' },
];

/**
 * "Export comments" drawer (F-061, P2-3914): one .xlsx with every comment of a timeline and every QA step after each
 * comment, built by the server (Admin only). The filters are the ones Results uses; their options come from the
 * worklist of that timeline.
 */
@Component({
  selector: 'qa-export-comments-drawer',
  imports: [QaButtonImports, QaDrawerImports, QaLoadingImports, QaMultiSelect, QaSelectImports, QaSwitch],
  host: { class: 'contents' },
  template: `
    <qa-drawer [(open)]="open" title="Export comments" subtitle="An Excel file with every comment of this timeline and what happened after it." width="720px">
      @if (open()) {
        <div class="flex min-w-0 flex-col gap-1">
          <span class="text-(length:--fs-13) font-medium text-(--text-2)">Timeline</span>
          <span class="text-(length:--fs-14) font-semibold text-pretty text-(--text)">{{ preset().timelineName ?? 'This timeline' }}</span>
        </div>
        <!-- Two per row in the 720px drawer; one per row when it is narrower (phones). -->
        <div class="@container">
          @if (options.isLoading()) {
            <qa-loading label="Loading the filters">
              <div class="grid grid-cols-2 gap-x-4 gap-y-4 @max-[34rem]:grid-cols-1">
                @for (i of [0, 1, 2, 3]; track i) {
                  <div class="flex min-w-0 flex-col gap-1.5">
                    <qa-skeleton class="h-3.5 w-28" />
                    <qa-skeleton class="h-10 w-full rounded-lg" />
                  </div>
                }
              </div>
            </qa-loading>
          } @else {
            <div class="grid grid-cols-2 gap-x-4 gap-y-4 @max-[34rem]:grid-cols-1">
              <div class="flex min-w-0 flex-col gap-1.5">
                <label for="export-step" class="text-(length:--fs-13) font-medium text-(--text-2)">Step</label>
                <qa-select triggerId="export-step" [(value)]="step" [options]="stepOptions()" label="Step" appearance="field" panelWidth="320px" />
              </div>
              <div class="flex min-w-0 flex-col gap-1.5">
                <label for="export-programs" class="text-(length:--fs-13) font-medium text-(--text-2)">Science programs</label>
                <qa-multi-select triggerId="export-programs" [(value)]="programs" [options]="programOptions()" label="Science programs" placeholder="All programs" searchPlaceholder="Search programs" appearance="field" panelWidth="320px" />
              </div>
              <div class="flex min-w-0 flex-col gap-1.5">
                <label for="export-types" class="text-(length:--fs-13) font-medium text-(--text-2)">Result types</label>
                <qa-multi-select triggerId="export-types" [(value)]="types" [options]="typeOptions()" label="Result types" placeholder="All result types" [searchable]="false" appearance="field" panelWidth="320px" />
              </div>
              <div class="flex min-w-0 flex-col gap-1.5">
                <label for="export-stages" class="text-(length:--fs-13) font-medium text-(--text-2)">QA status</label>
                <qa-multi-select triggerId="export-stages" [(value)]="stages" [options]="statusOptions()" label="QA status" placeholder="All statuses" [searchable]="false" appearance="field" panelWidth="320px" />
              </div>
            </div>
            @if (options.error()) {
              <p class="mt-3 mb-0 text-(length:--fs-13) text-pretty text-(--text-3)">The filters could not be loaded. You can still download every comment of the timeline.</p>
            }
          }
        </div>

        <div class="flex min-h-[52px] items-center gap-4">
          <div class="flex min-w-0 flex-1 flex-col gap-[2px]">
            <span id="export-deleted" class="text-(length:--fs-14) font-medium text-(--text-2)">Include deleted comments</span>
            <span id="export-deleted-hint" class="text-(length:--fs-13) text-pretty text-(--text-4)">Withdrawn and deleted comments are marked as such in the file.</span>
          </div>
          <qa-switch [(checked)]="deleted" aria-labelledby="export-deleted" aria-describedby="export-deleted-hint" />
        </div>

        <div aria-live="polite" class="contents">
          @if (failure(); as message) {
            <p role="alert" class="m-0 rounded-lg border border-(--danger-soft) bg-(--danger-bg) px-[14px] py-3 text-(length:--fs-13) leading-[1.55] text-pretty text-(--danger-strong)">{{ message }}</p>
          }
        </div>

        <section aria-labelledby="export-columns" class="flex flex-col gap-2">
          <h3 id="export-columns" class="m-0 text-(length:--fs-12) font-medium text-(--text-muted)">Columns in the file</h3>
          <p class="m-0 text-(length:--fs-13) leading-[1.5] text-pretty text-(--text-3)">One row per comment. A result with no comments still gets one row, so the file lists the same results as Results with these filters.</p>
          <dl class="m-0 flex flex-col gap-2">
            @for (g of columnGroups; track g.name) {
              <div class="flex flex-col gap-[2px]">
                <dt class="text-(length:--fs-13) font-medium text-(--text-2)">{{ g.name }}</dt>
                <dd class="m-0 text-(length:--fs-13) leading-[1.5] text-pretty text-(--text-3)">{{ g.columns }}</dd>
              </div>
            }
          </dl>
        </section>
      }
      <div qaDrawerFooter class="contents">
        <button hlmBtn qaBtn tone="secondary" type="button" (click)="open.set(false)">Cancel</button>
        <button hlmBtn qaBtn tone="primary" type="button" [loading]="busy()" [disabled]="!hasTimeline()" (click)="download()">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="flex-none" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3" /></svg>
          Download .xlsx
        </button>
      </div>
    </qa-drawer>
  `,
})
export class ExportCommentsDrawer {
  readonly open = model(false);
  readonly preset = input<ExportCommentsPreset>({});

  private readonly api = inject(AssessmentApi);
  private readonly downloader = inject(CommentsExportDownload);
  private readonly toasts = inject(Toasts);

  /** The filter options of the timeline (programs, result types, statuses), read when the drawer opens. */
  protected readonly options = rxResource({
    params: () => {
      const id = this.preset().apiTimelineId;
      return this.open() && id != null ? { id } : undefined;
    },
    stream: ({ params }) => this.api.worklistOptions(params.id),
  });
  private readonly loaded = computed(() => (this.options.hasValue() ? this.options.value() : null));

  protected readonly stepOptions = computed<readonly QaSelectOption[]>(() => [
    { value: 'all', label: 'All steps' },
    ...(this.preset().steps ?? []).map((name, i) => ({ value: String(i + 1), label: `${i + 1}. ${name}` })),
  ]);
  protected readonly programOptions = computed<readonly QaSelectOption[]>(() =>
    (this.loaded()?.programs ?? []).map((p) => ({ value: String(p.id), label: `${p.code} ${p.name}` })),
  );
  protected readonly typeOptions = computed<readonly QaSelectOption[]>(() =>
    (this.loaded()?.resultTypes ?? []).map((t) => ({ value: t.key, label: t.label })),
  );
  protected readonly statusOptions = computed<readonly QaSelectOption[]>(() =>
    (this.loaded()?.statuses ?? []).map((s) => ({ value: s.key, label: s.label })),
  );
  protected readonly columnGroups = COLUMN_GROUPS;
  protected readonly hasTimeline = computed(() => this.preset().apiTimelineId != null);

  // Every time the drawer opens, the filters start again from what the button knows.
  protected readonly step = linkedSignal<string | null>(() => {
    const s = this.open() ? this.preset().step : undefined;
    return s == null ? 'all' : String(s);
  });
  protected readonly programs = linkedSignal<boolean, readonly string[]>({ source: this.open, computation: () => [] });
  protected readonly types = linkedSignal<boolean, readonly string[]>({ source: this.open, computation: () => [] });
  protected readonly stages = linkedSignal<boolean, readonly string[]>({ source: this.open, computation: () => [] });
  protected readonly deleted = linkedSignal<boolean, boolean>({ source: this.open, computation: () => false });
  /** The last download's error, shown in the drawer (also as a toast); cleared when the drawer opens again. */
  protected readonly failure = linkedSignal<boolean, string>({ source: this.open, computation: () => '' });

  /** True while the file is on its way: the button spins and a second tap does nothing. */
  protected readonly busy = signal(false);

  protected async download(): Promise<void> {
    const id = this.preset().apiTimelineId;
    if (this.busy() || id == null) return;
    this.busy.set(true);
    this.failure.set('');
    const step = this.step();
    try {
      await this.downloader.download(id, {
        status: this.stages() as QaStatus[],
        programId: this.programs().map(Number),
        resultTypeKey: this.types(),
        step: step == null || step === 'all' ? undefined : Number(step),
        includeDeleted: this.deleted() || undefined,
      });
      this.open.set(false);
    } catch (error) {
      const message = toApiError(error).message;
      this.failure.set(message);
      this.toasts.error(message);
    } finally {
      this.busy.set(false);
    }
  }
}
