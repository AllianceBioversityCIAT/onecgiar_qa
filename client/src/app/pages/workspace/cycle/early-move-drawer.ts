import { Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, inject, input, linkedSignal, model, output, signal, viewChild } from '@angular/core';
import { EarlyCellRef, EarlyReadinessCell } from '../../../core/api/loads.models';
import { QaButtonImports, QaDrawerCloseGuard, QaDrawerImports, QaLoadingImports, QaProgress, QaSegmented, QaSegmentedOption, QaSwitch } from '../../../ui';
import { Timeline } from './cycle.mock';
import { formatNumber } from './cycle.logic';
import { EarlyGroup, cellKey, cellReady, heroCount, programGroups, selectedCells, typeGroups } from './early-groups';
import { EarlyReadState } from './early-move';
import { EarlyMoveSkeleton } from './early-move-skeleton';
import { LoadDrawerNames } from './load-drawer';
import { earlyReasonText } from './load.copy';

type Mode = 'program' | 'type' | 'cell';

const MODES: readonly QaSegmentedOption[] = [
  { value: 'program', label: 'Science program' },
  { value: 'type', label: 'Result type' },
  { value: 'cell', label: 'Program and type' },
];

let nextId = 0;

/**
 * How long "Yes, move results" stays disabled after the question shows: longer than a double click (500 ms by default
 * on macOS and Windows), so the second click of a double click on "Move N results" can never confirm, even when large
 * text grows the footer buttons and puts "Yes" under the pointer.
 */
export const CONFIRM_ARM_MS = 600;

/**
 * @akili-spec changes/move-ahead-early (MAE-R-1, MAE-R-2; front contract § 1-2; mockup state 2)
 * "Move results ahead early": pick ready groups (a whole program, a whole result type, or single program x type cells)
 * and send their results to the Lead's step now, without waiting for its date. Groups are computed in the front (Q1,
 * `early-groups.ts`); only ready ones can be picked. The move needs a second, explicit tap (it cannot be undone).
 * Presentational: `EarlyMove` (the view) reads the matrix and runs the move.
 */
@Component({
  selector: 'qa-cycle-early-drawer',
  imports: [QaButtonImports, QaDrawerImports, QaLoadingImports, QaProgress, QaSegmented, QaSwitch, EarlyMoveSkeleton],
  template: `
    <qa-drawer
      [(open)]="open"
      [closeGuard]="stayWhileMoving"
      title="Move results ahead early"
      subtitle="Sends groups whose results were all resubmitted in the Reporting Tool to the Lead assessors now, without waiting for the step to open. The rest keep their dates."
      width="720px"
    >
      @if (open()) {
        @let s = state();
        @if (timeline(); as t) {
          <p class="m-0 flex flex-wrap items-center gap-2 text-(length:--fs-13) text-(--text-2)">
            <span class="font-semibold text-(--text)">{{ t.name }}</span>
            <span class="rounded-md border border-(--border) px-1.5 py-px text-(length:--fs-12) font-medium whitespace-nowrap text-(--text-3)">From step 2</span>
          </p>
        }
        @if (!s || (s.status === 'loading' && !readiness())) {
          <qa-cycle-early-move-skeleton />
        } @else if (s.status === 'error') {
          <div role="alert" class="flex flex-wrap items-center gap-3 rounded-xl bg-(--st-editing-bg) px-5 py-4 text-(length:--fs-13) leading-[1.55] text-(--st-editing-fg)">
            <span class="min-w-0 flex-1">{{ s.message }}</span>
            @if (s.retry) {
              <button hlmBtn qaBtn tone="secondary" type="button" (click)="retry.emit()">Try again</button>
            }
          </div>
        } @else if (readiness(); as r) {
          @if (!r.available) {
            <p data-testid="early-unavailable" role="status" class="m-0 rounded-lg bg-(--st-editing-bg) px-3 py-2 text-(length:--fs-13) leading-[1.55] text-(--st-editing-fg)">{{ reason() }}</p>
          } @else {
            <div class="flex flex-col gap-1.5" [attr.aria-busy]="s.status === 'loading' || null">
              <span [id]="ids.mode" class="text-(length:--fs-13) font-medium text-(--text-2)">Move by</span>
              <qa-segmented [value]="mode()" (valueChange)="setMode($event)" [options]="modes" [aria-labelledby]="ids.mode" />
              <p class="m-0 text-(length:--fs-12) text-pretty text-(--text-3)">
                @if (mode() === 'cell') {
                  Each cell is one program and one result type: resubmitted of all its results. A dashed cell still has results not resubmitted.
                } @else {
                  A group is ready when every one of its results was resubmitted in the Reporting Tool.
                }
              </p>
            </div>

            @if (mode() === 'cell') {
              <div class="flex-none overflow-x-auto rounded-[10px] border border-(--border)">
                <table class="w-full min-w-[560px] border-collapse text-(length:--fs-13)">
                  <caption class="sr-only">Resubmitted results by science program and result type</caption>
                  <thead>
                    <tr>
                      <th scope="col" class="px-2.5 py-2 text-left align-bottom text-(length:--fs-12) font-medium text-(--text-4)">Program</th>
                      @for (type of matrix().types; track type) {
                        <th scope="col" class="px-2.5 py-2 text-center align-bottom text-(length:--fs-12) leading-[1.3] font-medium text-(--text-4)">{{ names().type(type) }}</th>
                      }
                    </tr>
                  </thead>
                  <tbody>
                    @for (p of matrix().programs; track p.id) {
                      <tr [qaReveal]="$index" class="border-t border-(--surface-4)">
                        <th scope="row" class="px-2.5 py-2 text-left font-semibold whitespace-nowrap text-(--text)">{{ programName(p) }}</th>
                        @for (type of matrix().types; track type) {
                          @let c = matrix().at.get(p.id + '|' + type);
                          <td class="px-2.5 py-2 text-center">
                            @if (!c) {
                              <span class="text-(--text-muted)" aria-hidden="true">–</span><span class="sr-only">No results</span>
                            } @else {
                              <span [attr.data-testid]="'early-cell-' + key(c)" class="inline-flex">
                                @if (ready(c)) {
                                  <span class="inline-flex min-w-16 items-center justify-center gap-1.5 rounded-[7px] border px-2 py-1 font-semibold tabular-nums" [class]="isCellOn(c) ? 'border-(--tint-border-2) bg-(--tint-2) text-(--accent)' : 'border-(--border) bg-(--surface) text-(--text-2)'">
                                    <qa-switch [checked]="isCellOn(c)" (checkedChange)="toggleCell(c, $event)" [disabled]="!pickable()" [aria-label]="cellLabel(c)" />
                                    {{ fmt(back(c)) }}
                                  </span>
                                } @else if (back(c) + c.waiting === 0) {
                                  <span class="inline-flex min-w-16 justify-center rounded-[7px] bg-(--surface-5) px-2 py-1 font-medium text-(--text-muted)">Moved<span class="sr-only">: {{ c.moved }} already in step 3</span></span>
                                } @else {
                                  <span class="inline-flex min-w-16 justify-center rounded-[7px] border border-dashed border-(--border-strong) px-2 py-1 font-medium text-(--text-3) tabular-nums" [title]="cellLabel(c)">
                                    <span aria-hidden="true">{{ back(c) }}/{{ back(c) + c.waiting }}</span>
                                    <span class="sr-only">{{ cellLabel(c) }}</span>
                                  </span>
                                }
                              </span>
                            }
                          </td>
                        }
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            } @else {
              <ul class="m-0 flex flex-none list-none flex-col overflow-hidden rounded-[10px] border border-(--border) p-0" [attr.aria-label]="mode() === 'type' ? 'Result types' : 'Science programs'">
                @for (g of groups(); track g.kind + g.id) {
                  <li
                    data-testid="early-group"
                    [qaReveal]="$index"
                    class="grid grid-cols-[32px_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 border-t border-(--surface-4) px-3.5 py-3 first:border-t-0 max-[520px]:grid-cols-[32px_minmax(0,1fr)]"
                    [class.bg-(--tint)]="isGroupOn(g)"
                  >
                    <qa-switch
                      [checked]="isGroupOn(g)"
                      (checkedChange)="toggleGroup(g, $event)"
                      [disabled]="!g.ready || !pickable()"
                      [aria-labelledby]="rowId(g) + '-name'"
                      [aria-describedby]="rowId(g) + '-count'"
                    />
                    <div class="flex min-w-0 flex-col gap-1">
                      <span data-testid="early-group-name" [id]="rowId(g) + '-name'" class="min-w-0 text-(length:--fs-14) font-semibold break-words" [class]="g.ready ? 'text-(--text)' : 'text-(--text-3)'">{{ groupName(g) }}</span>
                      @if (allMoved(g)) {
                        <span [id]="rowId(g) + '-count'" class="text-(length:--fs-12) text-(--text-3)"><span class="font-semibold text-(--text) tabular-nums">{{ fmt(g.moved) }}</span> in step 3</span>
                      } @else {
                        <qa-progress class="max-w-40" [value]="g.back" [max]="g.back + g.waiting || 1" [attr.aria-label]="groupName(g) + ': resubmitted'" />
                        <span [id]="rowId(g) + '-count'" class="text-(length:--fs-12) text-(--text-3)">
                          <span class="font-semibold text-(--text) tabular-nums">{{ fmt(g.back) }}</span> resubmitted@if (g.moved) {<span> · {{ fmt(g.moved) }} moved</span>}
                        </span>
                      }
                    </div>
                    <span class="justify-self-end max-[520px]:col-start-2 max-[520px]:justify-self-start">
                      @if (allMoved(g)) {
                        <span class="qa-tag qa-tag--muted">Moved</span>
                      } @else if (g.ready) {
                        <span class="qa-tag qa-dot qa-tag--ok">Ready</span>
                      } @else if (g.waiting) {
                        <span class="qa-tag qa-dot qa-tag--warn">{{ fmt(g.waiting) }} not resubmitted</span>
                      } @else {
                        <span class="qa-tag qa-tag--muted">Nothing to move</span>
                      }
                    </span>
                  </li>
                }
              </ul>
            }

            <!-- What the move does, readable in two seconds: the figure, big, and where it goes. -->
            <div data-testid="early-hero" aria-live="polite" class="flex flex-col gap-3 rounded-xl px-5 py-4 ring-1 ring-inset" [class]="hero() ? 'bg-(--tint) ring-(--tint-border)' : 'bg-(--surface-2) ring-(--border)'">
              @if (hero(); as n) {
                <p class="m-0 flex flex-wrap items-baseline gap-x-2.5 gap-y-1.5">
                  <span data-testid="early-total" class="text-(length:--fs-30) leading-[1.05] font-bold tracking-[-0.02em] text-(--text) tabular-nums">{{ fmt(n) }}</span>
                  <span class="text-(length:--fs-16) font-semibold text-(--text-2)"> {{ n === 1 ? 'result' : 'results' }} will move to </span>
                  @if (r.target; as target) {
                    <span data-testid="early-target" class="qa-tag border-(--tint-border) bg-(--surface) whitespace-normal text-(--text-2)">QA round {{ target.round }} · Step {{ target.stepPosition }} · {{ target.stepName }}</span>
                  }
                </p>
                @if (chips().length) {
                  <ul class="m-0 flex list-none flex-wrap gap-1.5 p-0" aria-label="By science program">
                    @for (chip of chips(); track chip.code) {
                      <li class="qa-tag">{{ chip.code }} · {{ fmt(chip.count) }}</li>
                    }
                  </ul>
                }
                <div class="flex flex-col gap-1.5 border-t border-(--tint-border) pt-3 text-(length:--fs-13) leading-[1.5] text-(--text-2)">
                  <p class="m-0">Lead assessors can review them <span class="font-semibold text-(--text)">from today</span>, before their step opens.</p>
                  <p class="m-0">Programs can no longer respond on these results. The other <span class="font-semibold text-(--text) tabular-nums">{{ fmt(rest()) }}</span> stay in step 2 with their dates.</p>
                </div>
              } @else {
                <p class="m-0 flex flex-wrap items-baseline gap-x-2.5">
                  <span class="text-(length:--fs-30) leading-[1.05] font-bold tracking-[-0.02em] text-(--text-3) tabular-nums">0</span>
                  <span class="text-(length:--fs-16) font-semibold text-(--text-2)"> results selected</span>
                </p>
                <p class="m-0 text-(length:--fs-13) text-(--text-3)">Pick a ready group above. Only groups whose results were all resubmitted can move.</p>
              }
            </div>
          }

          <details class="group rounded-lg border border-(--border)">
            <summary class="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg px-4 outline-none focus-visible:shadow-(--focus-ring) [&::-webkit-details-marker]:hidden">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--text-muted)" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" class="flex-none" aria-hidden="true"><path d="M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 16v-4M12 8h.01" /></svg>
              <span class="text-(length:--fs-13) font-medium text-(--text-2)">How moving ahead works</span>
              <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="var(--text-3)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" class="ml-auto flex-none transition-transform group-open:rotate-90"><path d="M9 6l6 6-6 6" /></svg>
            </summary>
            <ul class="m-0 flex flex-col gap-1 pr-4 pb-3 pl-10 text-(length:--fs-13) leading-[1.55] text-pretty text-(--text-3)">
              <li>Only a group whose results were all resubmitted in the Reporting Tool (or carried to the Lead) can move.</li>
              <li>Moved results enter QA round 2 for the Lead assessors, as the step 3 load does, with the same rules.</li>
              <li>The step dates do not change. Everything not moved goes on as planned.</li>
              <li>A move cannot be undone.</li>
            </ul>
          </details>
        }
      }
      <div qaDrawerFooter class="contents">
        <!-- A refused move shows where the admin just clicked: below a long list it was out of sight. -->
        @if (error(); as message) {
          <p data-testid="early-error" role="alert" class="m-0 w-full rounded-lg bg-(--st-editing-bg) px-3 py-2 text-(length:--fs-13) leading-[1.5] text-pretty text-(--st-editing-fg)">{{ message }}</p>
        }
        @if (movable()) {
          @if (confirming()) {
            <!-- "Go back" takes the right-most spot the move button had, and the focus; "Yes" waits CONFIRM_ARM_MS before it
                 accepts a tap. A double click or a second Enter on "Move N results" never confirms, whatever the layout. -->
            <div role="alertdialog" aria-label="Confirm the move" [attr.aria-describedby]="ids.confirm" class="flex w-full flex-wrap items-center justify-end gap-[10px]">
              <p [id]="ids.confirm" class="m-0 mr-auto min-w-0 flex-[1_1_280px] text-(length:--fs-13) leading-[1.55] text-(--text-2)">Move {{ fmt(hero()) }} {{ hero() === 1 ? 'result' : 'results' }} to step 3 now? Programs can no longer respond on them. This cannot be undone.</p>
              <button hlmBtn qaBtn tone="primary" type="button" [loading]="busy()" [disabled]="busy() || !canSubmit() || !armed()" (click)="submit()">Yes, move results</button>
              <button #goBack hlmBtn qaBtn tone="secondary" type="button" [disabled]="busy()" (click)="cancelConfirm()">Go back</button>
            </div>
          } @else {
            <button hlmBtn qaBtn tone="secondary" type="button" (click)="open.set(false)">Cancel</button>
            <button #ask hlmBtn qaBtn tone="primary" type="button" [disabled]="!canSubmit()" (click)="askConfirm()">{{ hero() ? 'Move ' + fmt(hero()) + ' ' + (hero() === 1 ? 'result' : 'results') : 'Move results' }}</button>
          }
        } @else {
          <button hlmBtn qaBtn tone="secondary" type="button" (click)="open.set(false)">Close</button>
        }
      </div>
    </qa-drawer>
  `,
})
export class EarlyMoveDrawer {
  readonly open = model(false);
  readonly timeline = input<Timeline | null>(null);
  readonly state = input<EarlyReadState | null>(null);
  readonly names = input.required<LoadDrawerNames>();
  /** The move is in flight (spinner, no second tap). */
  readonly busy = input(false);
  /** Why the last move was refused (plain words). */
  readonly error = input<string | null>(null);
  /** False while another load runs or the cycle is read only. */
  readonly canMove = input(true);
  readonly move = output<EarlyCellRef[]>();
  readonly retry = output<void>();

  protected readonly fmt = formatNumber;
  protected readonly modes = MODES;
  /** Esc / overlay / X wait for the move's answer, so a refusal shows here instead of after the drawer is gone. */
  protected readonly stayWhileMoving: QaDrawerCloseGuard = () => !this.busy();
  protected readonly key = cellKey;
  protected readonly ready = cellReady;
  private readonly uid = `qa-early-${++nextId}`;
  protected readonly ids = { mode: `${this.uid}-mode`, confirm: `${this.uid}-confirm` };
  private readonly injector = inject(Injector);
  private readonly askButton = viewChild<ElementRef<HTMLButtonElement>>('ask');
  private readonly goBackButton = viewChild<ElementRef<HTMLButtonElement>>('goBack');

  /**
   * How groups are shown. Opens on the first view that has something to pick: programs, else result types, else
   * single program x type cells (QA Test 14-dic: only one cell ready, no whole group).
   */
  protected readonly mode = linkedSignal<{ open: boolean; id: string | null; loaded: boolean }, Mode>({
    source: () => ({ open: this.open(), id: this.timeline()?.id ?? null, loaded: !!this.readiness() }),
    computation: (src, prev) => {
      if (prev && prev.source.open === src.open && prev.source.id === src.id && prev.source.loaded === src.loaded) return prev.value;
      if (prev && prev.source.loaded && src.loaded && prev.source.open === src.open && prev.source.id === src.id) return prev.value;
      const cells = this.cells();
      if (programGroups(cells).some((g) => g.ready)) return 'program';
      if (typeGroups(cells).some((g) => g.ready)) return 'type';
      return cells.some(cellReady) ? 'cell' : 'program';
    },
  });

  protected readonly readiness = computed(() => {
    const s = this.state();
    return s && s.status !== 'error' ? s.readiness : null;
  });
  private readonly cells = computed(() => this.readiness()?.cells ?? []);
  protected readonly reason = computed(() => {
    const r = this.readiness();
    return r ? earlyReasonText(r.reason, r.roundOneOpen) : '';
  });
  /** The move can be offered: the matrix is here and the server says a move may start now. */
  protected readonly movable = computed(() => this.readiness()?.available === true && this.state()?.status !== 'error');
  protected readonly pickable = computed(() => this.canMove() && !this.busy());
  protected readonly groups = computed(() => (this.mode() === 'type' ? typeGroups(this.cells()) : programGroups(this.cells())));

  /** Rows (programs) and columns (types) of the program x type matrix, and each cell by key. */
  protected readonly matrix = computed(() => {
    const cells = this.cells();
    return {
      programs: programGroups(cells),
      types: [...new Set(cells.map((c) => c.resultTypeKey))],
      at: new Map(cells.map((c) => [cellKey(c), c] as const)),
    };
  });

  /**
   * The chosen cells. Empty when the drawer opens (or the timeline changes); after a re-read (a 409, a move that
   * ended) it keeps only the cells that are still ready.
   */
  protected readonly selected = linkedSignal<{ open: boolean; id: string | null; cells: readonly EarlyReadinessCell[] }, ReadonlySet<string>>({
    source: () => ({ open: this.open(), id: this.timeline()?.id ?? null, cells: this.cells() }),
    computation: (src, prev) => {
      if (!prev || prev.source.open !== src.open || prev.source.id !== src.id) return new Set();
      // A chosen cell is no longer ready: start the pick again on the refreshed groups (keeping part of a group the
      // admin picked whole would move something they did not see chosen).
      const stillReady = new Set(src.cells.filter(cellReady).map(cellKey));
      return [...prev.value].every((k) => stillReady.has(k)) ? prev.value : new Set();
    },
  });

  protected readonly hero = computed(() => heroCount(this.cells(), this.selected()));
  /** Results of the timeline's candidates that stay in step 2 after this move. */
  protected readonly rest = computed(() => {
    const t = this.readiness()?.totals;
    return t ? Math.max(0, t.resubmitted + t.carried + t.waiting - this.hero()) : 0;
  });
  protected readonly chips = computed(() => {
    const out = new Map<string, number>();
    for (const c of this.cells()) {
      if (!this.selected().has(cellKey(c))) continue;
      const code = c.programCode ?? this.names().program(c.programId);
      out.set(code, (out.get(code) ?? 0) + this.back(c));
    }
    return [...out].map(([code, count]) => ({ code, count }));
  });
  protected readonly canSubmit = computed(() => this.movable() && this.pickable() && this.hero() > 0);

  /** Asked "are you sure?": drops when the drawer closes, the timeline changes or the selection changes. */
  protected readonly confirming = linkedSignal<unknown, boolean>({
    source: () => [this.open(), this.timeline(), this.selected()],
    computation: () => false,
  });
  /** A move was emitted and the parent has not flagged `busy` yet: a second tap in the same frame sends nothing. */
  private readonly sent = linkedSignal<boolean, boolean>({ source: () => this.busy(), computation: () => false });

  /** "Yes, move results" takes a tap only once the question has been on screen for CONFIRM_ARM_MS. */
  protected readonly armed = signal(false);
  private armTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.armTimer));
  }

  /** "Are you sure?": the focus moves to the safe answer (the button that was pressed is gone). */
  protected askConfirm(): void {
    this.confirming.set(true);
    this.armed.set(false);
    clearTimeout(this.armTimer);
    this.armTimer = setTimeout(() => this.armed.set(true), CONFIRM_ARM_MS);
    afterNextRender(() => this.goBackButton()?.nativeElement.focus(), { injector: this.injector });
  }

  protected cancelConfirm(): void {
    this.confirming.set(false);
    afterNextRender(() => this.askButton()?.nativeElement.focus(), { injector: this.injector });
  }

  protected setMode(value: string | null): void {
    if (value === 'program' || value === 'type' || value === 'cell') this.mode.set(value);
  }

  protected back(c: EarlyReadinessCell): number {
    return c.resubmitted + c.carried;
  }

  protected allMoved(g: EarlyGroup): boolean {
    return g.back + g.waiting === 0 && g.moved > 0;
  }

  protected rowId(g: EarlyGroup): string {
    return `${this.uid}-${g.kind}-${g.id}`;
  }

  protected groupName(g: EarlyGroup): string {
    return g.kind === 'type' ? this.names().type(g.id) : this.names().program(Number(g.id), g.programCode ?? undefined);
  }

  protected programName(g: EarlyGroup): string {
    return g.programCode ?? this.names().program(Number(g.id));
  }

  protected cellLabel(c: EarlyReadinessCell): string {
    const head = `${c.programCode ?? this.names().program(c.programId)}, ${this.names().type(c.resultTypeKey)}: ${this.back(c)} resubmitted`;
    return c.waiting ? `${head}, ${c.waiting} not resubmitted` : head;
  }

  protected isGroupOn(g: EarlyGroup): boolean {
    const sel = this.selected();
    return g.movable.length > 0 && g.movable.every((c) => sel.has(cellKey(c)));
  }

  protected isCellOn(c: EarlyReadinessCell): boolean {
    return this.selected().has(cellKey(c));
  }

  protected toggleGroup(g: EarlyGroup, on: boolean): void {
    this.selected.update((sel) => {
      const next = new Set(sel);
      for (const c of g.movable) {
        if (on) next.add(cellKey(c));
        else next.delete(cellKey(c));
      }
      return next;
    });
  }

  protected toggleCell(c: EarlyReadinessCell, on: boolean): void {
    if (!cellReady(c)) return;
    this.selected.update((sel) => {
      const next = new Set(sel);
      if (on) next.add(cellKey(c));
      else next.delete(cellKey(c));
      return next;
    });
  }

  protected submit(): void {
    if (!this.confirming() || !this.armed() || !this.canSubmit() || this.sent()) return;
    const cells = selectedCells(this.cells(), this.selected());
    if (!cells.length) return;
    this.sent.set(true);
    this.move.emit(cells);
  }
}
