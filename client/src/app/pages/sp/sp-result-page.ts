import { DOCUMENT } from '@angular/common';
import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { rxResource, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { SpApi } from '../../core/api/sp-api';
import { SP_ERROR, SpComment, SpField, SpRespondAnswer, SpResult, SpSection } from '../../core/api/sp.models';
import { formatMoment } from '../../core/domain/rome-date';
import { ApiError, toApiError } from '../../core/http/api-envelope';
import { reportingSectionUrl } from '../../core/domain/reporting-section-link';
import { QaBadge, QaButtonImports, QaLoadingImports, QaSwitch, QaTooltip } from '../../ui';
import { SpCommentThread } from './sp-comment-thread';
import { SpContext } from './sp-context';
import { SpCsvDownload } from './sp-csv-download';
import { SpFieldValue } from './sp-field-value';
import { pendingUpdate, reportingChange, ReportingChange, statusLabel, statusTone } from './sp-format';
import { SpResultSkeleton } from './sp-result-skeleton';

interface SectionVm {
  readonly key: string;
  readonly label: string;
  readonly anchor: string;
  readonly fields: readonly SpField[];
  readonly comments: number;
  /** The section's page in the Reporting Tool (QA-21); null when it cannot be resolved, so its fields get no pencil. */
  readonly reportingUrl: string | null;
}

const OTHER_KEY = 'other';

/** Puts the server's answer for one comment in place, wherever its field is. */
export function withComment(view: SpResult, comment: SpComment, counts: SpResult['counts']): SpResult {
  const swap = (fields: readonly SpField[]): readonly SpField[] =>
    fields.map((f) => (f.comments.some((c) => c.id === comment.id) ? { ...f, comments: f.comments.map((c) => (c.id === comment.id ? comment : c)) } : f));
  return {
    ...view,
    sections: view.sections.map((s): SpSection => ({ ...s, fields: swap(s.fields) })),
    other: swap(view.other),
    counts,
  };
}

/**
 * One result as the program sees it (P2-3911 AC6–AC12, AC14, AC15): header, "Open in Reporting",
 * the step-2 notice, every section with its fields and, next to each field, its QA comments with the
 * response form while the programs step is open, plus a pencil to the field's page in Reporting (QA-21) and,
 * on a field whose accepted comment is still to make there, a reminder (counted on top; MG, 14-Dec).
 * Never shows who wrote a comment.
 */
@Component({
  selector: 'qa-sp-result-page',
  imports: [RouterLink, QaBadge, QaButtonImports, QaLoadingImports, QaSwitch, QaTooltip, SpCommentThread, SpFieldValue, SpResultSkeleton],
  host: { class: 'block' },
  template: `
    <main class="mx-auto flex max-w-[1280px] flex-col gap-5 px-4 pt-5 pb-10 sm:px-6 lg:px-8">
      <a hlmBtn qaBtn tone="link" size="sm" flush="start" routerLink="/sp" class="self-start">
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6" /></svg>
        Back to results
      </a>

      @if (result.isLoading() && !view()) {
        <qa-sp-result-skeleton />
      } @else if (notFound()) {
        <div class="flex flex-col items-start gap-2" role="alert" data-testid="sp-not-found">
          <h1 class="m-0 text-(length:--fs-20) font-bold text-(--text)">Result not found</h1>
          <p class="m-0 text-(length:--fs-14) text-(--text-3)">We could not find this result. Go back to the list and try again.</p>
        </div>
      } @else if (loadError(); as error) {
        <div class="flex flex-col items-start gap-2" role="alert">
          <p class="m-0 text-(length:--fs-14) text-(--text-2)">{{ error }}</p>
          <button hlmBtn qaBtn tone="secondary" size="sm" type="button" [loading]="result.isLoading()" (click)="result.reload()">Try again</button>
        </div>
      } @else if (view(); as v) {
        <section aria-labelledby="sp-result-title" class="flex flex-col gap-3 rounded-xl border border-(--border) bg-(--surface) px-5 py-4 shadow-(--shadow-card)">
          <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span class="font-(family-name:--qa-mono) text-(length:--fs-13) font-semibold text-(--accent) tabular-nums">{{ v.header.resultCode }}</span>
            <qa-badge [status]="statusTone(v.header.status)">{{ statusLabel(v.header.status) }}</qa-badge>
            <div class="ml-auto flex flex-wrap items-center gap-2">
              @if (v.header.reportingUrl; as url) {
                <a hlmBtn qaBtn tone="secondary" size="sm" [href]="url" target="_blank" rel="noopener noreferrer">
                  Open in Reporting<span class="sr-only"> (opens in a new tab)</span>
                </a>
              }
              <button hlmBtn qaBtn tone="secondary" size="sm" type="button" [loading]="exporting()" [disabled]="v.counts.comments === 0" (click)="exportComments(v)">
                Export comments
              </button>
            </div>
          </div>
          <h1 id="sp-result-title" class="m-0 text-balance text-(length:--fs-22) leading-[1.25] font-bold tracking-[-0.01em] text-(--text)">
            {{ v.header.title || 'Untitled result' }}
          </h1>
          <dl class="m-0 flex flex-wrap gap-x-6 gap-y-1 text-(length:--fs-13)">
            <div class="flex gap-1.5"><dt class="text-(--text-4)">Program</dt><dd class="m-0 text-(--text-2)">{{ v.header.program.code }} · {{ v.header.program.name }}</dd></div>
            <div class="flex gap-1.5"><dt class="text-(--text-4)">Type</dt><dd class="m-0 text-(--text-2)">{{ v.header.resultType.label }}</dd></div>
            <div class="flex gap-1.5"><dt class="text-(--text-4)">Timeline</dt><dd class="m-0 text-(--text-2)">{{ v.header.timeline.name }}</dd></div>
            <div class="flex gap-1.5">
              <dt class="text-(--text-4)">Answered by SP</dt>
              <dd class="m-0 font-(family-name:--qa-mono) text-(--text) tabular-nums" data-testid="sp-counts">{{ v.counts.answered }} / {{ v.counts.comments }}</dd>
            </div>
          </dl>
        </section>

        <p class="sr-only" aria-live="polite">{{ countsNotice() }}</p>

        @if (notice(); as message) {
          <p class="m-0 rounded-lg border border-(--danger-soft) bg-(--danger-bg) px-3 py-2 text-(length:--fs-13) text-(--danger-strong)" role="alert">{{ message }}</p>
        }
        @if (readOnlyText(); as text) {
          <p class="m-0 rounded-lg border border-(--border) bg-(--surface-3) px-3 py-2 text-(length:--fs-13) text-(--text-2)" role="status" data-testid="sp-read-only">{{ text }}</p>
        }
        <!-- MG, 14-Dec: accepted changes still to make in the Reporting Tool, as the old QA prompted. -->
        @if (updateNotice(); as text) {
          <p class="m-0 flex items-start gap-2 rounded-lg border border-(--st-editing-bg) bg-(--st-editing-bg) px-3 py-2 text-(length:--fs-13) font-medium text-(--st-editing-fg)" role="status" data-testid="sp-update-banner">
            <span aria-hidden="true" class="mt-[0.5lh] size-1.5 flex-none -translate-y-1/2 rounded-full bg-(--st-editing-fg)"></span>
            <span class="min-w-0">{{ text }}</span>
          </p>
        }

        <div class="grid gap-6 lg:grid-cols-[220px_minmax(0,1fr)]">
          <nav aria-label="Sections" class="lg:sticky lg:top-4 lg:self-start">
            <ul class="m-0 flex list-none flex-wrap gap-1 p-0 lg:flex-col" data-testid="sp-section-nav">
              @for (s of visibleSections(); track s.key) {
                <li>
                  <button
                    type="button"
                    (click)="goTo(s.anchor)"
                    class="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-(length:--fs-13) text-(--text-2) outline-none hover:bg-(--surface-3) focus-visible:shadow-(--focus-ring)"
                  >
                    <span class="min-w-0 flex-1 truncate">{{ s.label }}</span>
                    @if (s.comments) {
                      <span class="flex-none rounded-md bg-(--surface-5) px-1.5 text-(length:--fs-12) font-medium text-(--text-3) tabular-nums">
                        {{ s.comments }}<span class="sr-only"> comments</span>
                      </span>
                    }
                  </button>
                </li>
              }
            </ul>
            <!-- On/off filter = the shared switch (client/CLAUDE.md § Form controls); the wrapping label names it and toggles it. -->
            <label data-testid="sp-only-commented" class="mt-3 flex cursor-pointer items-center gap-2 px-2 text-(length:--fs-13) text-(--text-3)">
              <qa-switch [(checked)]="onlyCommented" />
              Only fields with comments
            </label>
          </nav>

          <div class="flex min-w-0 flex-col gap-8">
            @for (s of visibleSections(); track s.key) {
              <section [attr.aria-labelledby]="s.anchor" class="flex flex-col gap-3">
                <h2 [id]="s.anchor" tabindex="-1" class="m-0 text-(length:--fs-16) font-bold text-(--text) outline-none">{{ s.label }}</h2>
                @for (f of s.fields; track f.key) {
                  <article [qaReveal]="$index" class="flex flex-col gap-3 rounded-lg border bg-(--surface) px-4 py-3.5 max-sm:px-3" [class]="f.comments.length ? 'border-(--border-accent)' : 'border-(--border)'">
                    <div class="flex flex-col gap-1">
                      <div class="flex items-center gap-2">
                        <div class="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                          <h3 class="m-0 min-w-0 text-(length:--fs-13) font-semibold wrap-anywhere text-(--text-3)">{{ f.label }}</h3>
                          @if (f.core) {
                            <span class="qa-tag qa-tag--core gap-1 px-1.5 py-px" data-testid="sp-core-tag"><svg class="qa-star" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l2.9 6.2 6.8.7-5.1 4.6 1.4 6.7L12 17.3l-6 3.4 1.4-6.7-5.1-4.6 6.8-.7z" /></svg>Core</span>
                          }
                          @if (toUpdate().has(f.key)) {
                            <span class="inline-flex items-start gap-1.5 rounded-md bg-(--st-editing-bg) px-2 py-0.5 text-(length:--fs-12) font-medium text-(--st-editing-fg)" data-testid="sp-update-reminder"
                              ><span aria-hidden="true" class="mt-[0.5lh] size-1.5 flex-none -translate-y-1/2 rounded-full bg-(--st-editing-fg)"></span>You accepted this comment: update it in the Reporting Tool</span
                            >
                          }
                        </div>
                        <!-- QA-21: the field's page in the Reporting Tool, where the program edits and submits. New tab, like "Open in Reporting".
                             Negative margins keep the row as tall as its label while the target stays 32px (44px on phones). The target is
                             in px on purpose: with large text the glyph grows a little (rem, up to 20px), the box does not eat the label's width. -->
                        @if (s.reportingUrl; as url) {
                          <a
                            data-testid="sp-edit-in-reporting"
                            [href]="url"
                            target="_blank"
                            rel="noopener noreferrer"
                            [attr.aria-label]="editLabel(f.label) + ' (opens in a new tab)'"
                            [qaTooltip]="editLabel(f.label)"
                            class="relative -my-[6px] flex size-[32px] flex-none items-center justify-center rounded-md text-(--text-3) outline-none hover:bg-(--tint) hover:text-(--accent) focus-visible:text-(--accent) focus-visible:shadow-(--focus-ring) max-sm:-my-[12px] max-sm:-mr-[10px] max-sm:size-[44px]"
                          >
                            <svg class="size-[min(1rem,20px)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></svg>
                          </a>
                        }
                      </div>
                      <qa-sp-field-value [value]="f.value" [labels]="f.labels" [notApplicable]="f.notApplicable" [entryElements]="f.entryElements" />
                      <!-- QA-21: the program already changed the field in Reporting, so the reminder is gone. With the current value
                           (same formatter and labels as the review page) it reads "Now in Reporting: …"; without it (read only,
                           Reporting down) only the honest "Updated in Reporting" and the date. -->
                      @if (changes().get(f.key); as change) {
                        @if (change.current; as now) {
                          <div data-testid="sp-now-in-reporting" class="mt-1 flex flex-col gap-1 rounded-md border-l-2 border-(--st-approved-fg) bg-(--st-approved-bg) px-3 py-2">
                            <p class="m-0 text-(length:--fs-12) font-semibold text-(--st-approved-fg)">Now in Reporting:</p>
                            <!-- No entryElements: they pair the OLD entries by index, never the current value's. -->
                            <qa-sp-field-value [value]="now.value" [labels]="now.labels" />
                            <p class="m-0 text-(length:--fs-12) text-(--text-3)">Changed in Reporting on {{ change.detectedAt }} (Rome time)</p>
                          </div>
                        } @else {
                          <p data-testid="sp-changed-in-reporting" class="m-0 mt-1 text-(length:--fs-12) font-medium text-(--st-approved-fg)">Updated in Reporting on {{ change.detectedAt }} (Rome time)</p>
                        }
                      }
                    </div>
                    @for (c of f.comments; track c.id) {
                      <qa-sp-comment-thread
                        [comment]="c"
                        [fieldValue]="f.value"
                        [writable]="v.writable"
                        (saved)="onSaved($event)"
                        (stepClosed)="onStepClosed($event)"
                        (gone)="onGone()"
                      />
                    }
                  </article>
                }
              </section>
            } @empty {
              <p class="m-0 rounded-lg border border-dashed border-(--border) bg-(--surface) px-4 py-6 text-center text-(length:--fs-14) text-(--text-3)" data-testid="sp-empty">
                {{ emptyText() }}
              </p>
            }
          </div>
        </div>
      }
    </main>
  `,
})
export class SpResultPage {
  private readonly api = inject(SpApi);
  private readonly ctx = inject(SpContext);
  private readonly csv = inject(SpCsvDownload);
  private readonly route = inject(ActivatedRoute);
  private readonly document = inject(DOCUMENT);

  protected readonly statusLabel = statusLabel;
  protected readonly statusTone = statusTone;

  private readonly params = toSignal(
    this.route.paramMap.pipe(map((p) => ({ timelineId: Number(p.get('timelineId')), resultCode: Number(p.get('resultCode')) }))),
    { initialValue: { timelineId: Number(this.route.snapshot.paramMap.get('timelineId')), resultCode: Number(this.route.snapshot.paramMap.get('resultCode')) } },
  );
  private readonly queryProgram = toSignal(this.route.queryParamMap.pipe(map((q) => q.get('programId'))), {
    initialValue: this.route.snapshot.queryParamMap.get('programId'),
  });

  /** `programId` to send: the link's (an admin's list adds it), else the context's. */
  private readonly programId = computed<number | null>(() => {
    const fromLink = Number(this.queryProgram());
    if (this.queryProgram() && Number.isInteger(fromLink) && fromLink > 0) return fromLink;
    return this.ctx.programParam();
  });

  protected readonly result = rxResource({
    params: () => {
      const { timelineId, resultCode } = this.params();
      if (!(timelineId > 0) || !(resultCode > 0)) return undefined;
      return { timelineId, resultCode, programId: this.programId() };
    },
    stream: ({ params }) => this.api.result(params.timelineId, params.resultCode, params.programId),
  });

  /** The view on screen: the server's answer, then each saved response put in place. */
  protected readonly view = linkedSignal<SpResult | null>(() => (this.result.hasValue() ? this.result.value() : null));

  protected readonly invalidRoute = computed(() => {
    const { timelineId, resultCode } = this.params();
    return !(timelineId > 0) || !(resultCode > 0);
  });
  private readonly error = computed(() => {
    const e = this.result.error();
    return e ? toApiError(e) : null;
  });
  protected readonly notFound = computed(() => this.invalidRoute() || this.error()?.status === 404 || this.error()?.code === SP_ERROR.NOT_FOUND);
  protected readonly loadError = computed(() => this.error()?.message ?? null);

  protected readonly onlyCommented = signal(false);
  protected readonly notice = signal<string | null>(null);
  protected readonly countsNotice = signal('');
  protected readonly exporting = signal(false);

  protected readonly sections = computed<readonly SectionVm[]>(() => {
    const v = this.view();
    if (!v) return [];
    const all = [...v.sections];
    if (v.other.length) all.push({ key: OTHER_KEY, label: 'Other fields', fields: v.other });
    const { reportingUrl, resultCode, resultType } = v.header;
    return all.map((s) => ({
      key: s.key,
      label: s.label,
      anchor: `sp-section-${s.key}`,
      fields: s.fields,
      comments: s.fields.reduce((n, f) => n + f.comments.length, 0),
      reportingUrl: s.key === OTHER_KEY ? null : reportingSectionUrl({ resultUrl: reportingUrl, resultCode, resultTypeKey: resultType.key, sectionKey: s.key }),
    }));
  });

  /** Sections as shown: with "Only fields with comments", only commented fields and the sections that keep any. */
  protected readonly visibleSections = computed<readonly SectionVm[]>(() => {
    const only = this.onlyCommented();
    return this.sections()
      .map((s) => (only ? { ...s, fields: s.fields.filter((f) => f.comments.length > 0) } : s))
      .filter((s) => s.fields.length > 0);
  });

  /** Keys of the fields with an accepted comment still to make in the Reporting Tool (MG, 14-Dec). */
  protected readonly toUpdate = computed<ReadonlySet<string>>(() => {
    const v = this.view();
    if (!v) return new Set();
    return new Set([...v.sections.flatMap((s) => s.fields), ...v.other].filter(pendingUpdate).map((f) => f.key));
  });

  protected readonly updateNotice = computed(() => {
    const n = this.toUpdate().size;
    if (n === 0) return null;
    return n === 1
      ? 'You accepted a comment on 1 field: update it in the Reporting Tool.'
      : `You accepted comments on ${n} fields: update them in the Reporting Tool.`;
  });

  protected readonly emptyText = computed(() =>
    this.onlyCommented() && (this.view()?.counts.comments ?? 0) === 0 ? 'No comments on this result yet.' : 'There are no fields to show for this result.',
  );

  protected readonly readOnlyText = computed(() => {
    const v = this.view();
    if (!v || v.writable) return null;
    if (v.readOnlyReason === 'step_not_open') {
      return v.step ? `Responses open on ${formatMoment(v.step.opensAt)} (Rome time).` : 'Responses are not open yet.';
    }
    if (v.readOnlyReason === 'step_closed') return 'Step 2 is closed. Responses are read-only.';
    return 'Responses are read-only.';
  });

  /** QA-21: what changed in Reporting, per field key, built once per view (a fresh object on every check would trip NG0100 and recompute). */
  protected readonly changes = computed<ReadonlyMap<string, ReportingChange>>(() => {
    const v = this.view();
    const map = new Map<string, ReportingChange>();
    if (!v) return map;
    for (const f of [...v.sections.flatMap((s) => s.fields), ...v.other]) {
      const change = reportingChange(f);
      if (change) map.set(f.key, change);
    }
    return map;
  });

  /** Accessible name and tooltip of a field's pencil (QA-21). */
  protected editLabel(label: string): string {
    return `Edit "${label}" in the Reporting Tool`;
  }

  protected goTo(anchor: string): void {
    const heading = this.document.getElementById(anchor);
    if (!heading) return;
    heading.scrollIntoView({ behavior: 'smooth', block: 'start' });
    heading.focus({ preventScroll: true });
  }

  protected onSaved(answer: SpRespondAnswer): void {
    this.notice.set(null);
    this.view.update((v) => (v ? withComment(v, answer.comment, answer.counts) : v));
    this.countsNotice.set(`Answered by SP: ${answer.counts.answered} of ${answer.counts.comments}.`);
  }

  /** The step closed while the page was open: read it again, now read-only. */
  protected onStepClosed(error: ApiError): void {
    this.notice.set(error.message);
    this.result.reload();
  }

  protected onGone(): void {
    this.notice.set('This comment is no longer available. The result was loaded again.');
    this.result.reload();
  }

  protected async exportComments(v: SpResult): Promise<void> {
    if (this.exporting()) return;
    this.exporting.set(true);
    try {
      await this.csv.download(v.header.timeline.id, v.header.resultCode, this.programId());
      this.notice.set(null);
      this.countsNotice.set('Comments exported.');
    } catch (error) {
      this.notice.set(`We could not export the comments. ${toApiError(error).message}`);
    } finally {
      this.exporting.set(false);
    }
  }
}
