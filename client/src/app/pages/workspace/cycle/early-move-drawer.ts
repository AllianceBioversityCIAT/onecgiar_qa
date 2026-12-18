import { Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, inject, input, linkedSignal, model, output, signal, viewChild } from '@angular/core';
import { EarlyCellRef, EarlyReadiness } from '../../../core/api/loads.models';
import { StepTwoReadiness } from '../../../core/api/step-two-moves.models';
import { QaButtonImports, QaDrawerCloseGuard, QaDrawerImports, QaLoadingImports, QaProgress, QaSegmented, QaSegmentedOption, QaSwitch } from '../../../ui';
import { Timeline } from './cycle.mock';
import { formatNumber } from './cycle.logic';
import { EARLY_COPY, EarlyKind, unavailableText } from './early-copy';
import { EarlyGroup, MoveCell, cellBack, cellKey, cellWaiting, cellWouldNotFinish, heldKeys, heroCount, movableKeys, programGroups, selectedCells, typeGroups } from './early-groups';
import { EarlyMoveSkeleton } from './early-move-skeleton';
import { ReadState } from './early-reads';
import { LoadDrawerNames } from './load-drawer';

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
 * @akili-spec changes/move-ahead-early-step-two (MAS-R-1, MAS-R-2; front contract § 1-2, § 4 warning, § 5 chain)
 * "Move results ahead early": pick ready groups (a whole program, a whole result type, or single program x type cells)
 * and send their results to the next step now, without waiting for its date. Groups are computed in the front (Q1,
 * `early-groups.ts`); only ready ones can be picked. The move needs a second, explicit tap (it cannot be undone).
 * One drawer for both moves (`kind`): step 2 → 3 (programs → Lead assessors) and step 1 → 2 (assessors → programs);
 * what each says lives in `early-copy.ts`.
 * Presentational: `EarlyMove` / `StepTwoMove` (the view) read the matrix and run the move.
 */
@Component({
  selector: 'qa-cycle-early-drawer',
  imports: [QaButtonImports, QaDrawerImports, QaLoadingImports, QaProgress, QaSegmented, QaSwitch, EarlyMoveSkeleton],
  template: `
    <qa-drawer
      [(open)]="open"
      [closeGuard]="stayWhileMoving"
      [title]="copy().title"
      [subtitle]="copy().subtitle"
      width="720px"
    >
      @if (open()) {
        @let s = state();
        @if (timeline(); as t) {
          <p class="m-0 flex flex-wrap items-center gap-2 text-(length:--fs-13) text-(--text-2)">
            <span class="font-semibold text-(--text)">{{ t.name }}</span>
            <span class="rounded-md border border-(--border) px-1.5 py-px text-(length:--fs-12) font-medium whitespace-nowrap text-(--text-3)">From step {{ copy().from }}</span>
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
                {{ mode() === 'cell' ? copy().cellHint : copy().groupHint }}
              </p>
            </div>

            @if (mode() === 'cell') {
              <!-- Its own container: under 32rem (a phone, or large text) there is no room for one column per result
                   type, so the matrix stacks: a block per program, a line per result type it has, nothing cut off.
                   The roles keep it a table for assistive tech whatever the layout; stacked, the column headers are
                   gone and each cell names its result type itself. -->
              <div data-testid="early-matrix" class="@container flex-none overflow-x-auto rounded-[10px] border border-(--border)">
                <table role="table" class="w-full border-collapse text-(length:--fs-13) @lg:min-w-[560px] @max-lg:block">
                  <caption class="sr-only">{{ copy().matrixCaption }}</caption>
                  <thead role="rowgroup" class="@max-lg:hidden">
                    <tr role="row">
                      <th role="columnheader" scope="col" class="px-2.5 py-2 text-left align-bottom text-(length:--fs-12) font-medium text-(--text-4)">Program</th>
                      @for (type of matrix().types; track type) {
                        <th role="columnheader" scope="col" class="px-2.5 py-2 text-center align-bottom text-(length:--fs-12) leading-[1.3] font-medium text-(--text-4)">{{ names().type(type) }}</th>
                      }
                    </tr>
                  </thead>
                  <tbody role="rowgroup" class="@max-lg:block">
                    @for (p of matrix().programs; track p.id) {
                      <tr role="row" [qaReveal]="$index" class="border-t border-(--surface-4) @max-lg:flex @max-lg:flex-col @max-lg:gap-2 @max-lg:px-3 @max-lg:py-3 @max-lg:first:border-t-0">
                        <th role="rowheader" scope="row" class="px-2.5 py-2 text-left font-semibold whitespace-nowrap text-(--text) @max-lg:p-0 @max-lg:whitespace-normal">{{ programName(p) }}</th>
                        @for (type of matrix().types; track type) {
                          @let c = matrix().at.get(p.id + '|' + type);
                          <td role="cell" [attr.data-empty]="c ? null : 'true'" class="px-2.5 py-2 text-center @max-lg:flex @max-lg:items-center @max-lg:justify-between @max-lg:gap-3 @max-lg:p-0 @max-lg:text-left @max-lg:data-[empty=true]:hidden">
                            <span data-testid="early-cell-type" class="hidden min-w-0 flex-1 break-words text-(--text-2) @max-lg:block">{{ names().type(type) }}</span>
                            @if (!c) {
                              <span class="text-(--text-muted)" aria-hidden="true">–</span><span class="sr-only">No results</span>
                            } @else {
                              <span [attr.data-testid]="'early-cell-' + key(c)" class="inline-flex">
                                @if (canPick(c)) {
                                  <span class="inline-flex min-w-16 items-center justify-center gap-1.5 rounded-[7px] border px-2 py-1 font-semibold tabular-nums" [class]="isCellOn(c) ? 'border-(--tint-border-2) bg-(--tint-2) text-(--accent)' : 'border-(--border) bg-(--surface) text-(--text-2)'">
                                    <qa-switch [checked]="isCellOn(c)" (checkedChange)="toggleCell(c, $event)" [disabled]="!pickable()" [aria-label]="cellLabel(c)" />
                                    {{ fmt(back(c)) }}
                                    @if (catchUp() && waiting(c) > 0) {
                                      <!-- What stays out is visible per cell (DD-9). -->
                                      <span data-testid="early-cell-out" class="text-(length:--fs-12) font-medium text-(--text-3)" aria-hidden="true">+{{ fmt(waiting(c)) }} out</span>
                                      <span class="sr-only">{{ fmt(waiting(c)) }} {{ copy().waiting }} stay out</span>
                                    }
                                  </span>
                                } @else if (back(c) + waiting(c) === 0) {
                                  <span class="inline-flex min-w-16 justify-center rounded-[7px] bg-(--surface-5) px-2 py-1 font-medium text-(--text-muted)">Moved<span class="sr-only">: {{ c.moved }} already in step {{ copy().to }}</span></span>
                                } @else if (isHeld(c)) {
                                  <!-- Step 2 → 3 while step 1 is in force: the cell is not in step 2 yet. Its count alone could read as ready. -->
                                  <span data-testid="early-cell-held" class="inline-flex min-w-16 justify-center rounded-[7px] bg-(--surface-5) px-2 py-1 font-medium text-(--text-muted)" [title]="cellLabel(c)">
                                    <span aria-hidden="true">Waits for step 2</span>
                                    <span class="sr-only">{{ cellLabel(c) }}</span>
                                  </span>
                                } @else {
                                  <span class="inline-flex min-w-16 justify-center rounded-[7px] border border-dashed border-(--border-strong) px-2 py-1 font-medium text-(--text-3) tabular-nums" [title]="cellLabel(c)">
                                    <span aria-hidden="true">{{ back(c) }}/{{ back(c) + waiting(c) }}</span>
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
                    class="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 border-t border-(--surface-4) px-3.5 py-3 first:border-t-0 max-[520px]:grid-cols-[auto_minmax(0,1fr)]"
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
                        <span [id]="rowId(g) + '-count'" class="text-(length:--fs-12) text-(--text-3)"><span class="font-semibold text-(--text) tabular-nums">{{ fmt(g.moved) }}</span> in step {{ copy().to }}</span>
                      } @else {
                        <qa-progress class="max-w-40" [value]="g.back" [max]="g.back + g.waiting || 1" [attr.aria-label]="groupName(g) + ': ' + copy().back" />
                        <span [id]="rowId(g) + '-count'" class="text-(length:--fs-12) text-(--text-3)">
                          <span class="font-semibold text-(--text) tabular-nums">{{ fmt(g.back) }}</span> {{ copy().back }}@if (g.moved) {<span> · {{ fmt(g.moved) }} moved</span>}
                        </span>
                      }
                    </div>
                    <span class="flex flex-wrap justify-end gap-1.5 justify-self-end max-[520px]:col-start-2 max-[520px]:justify-start max-[520px]:justify-self-start">
                      @if (allMoved(g)) {
                        <span class="qa-tag qa-tag--muted">Moved</span>
                      } @else if (g.ready) {
                        <span class="qa-tag qa-dot qa-tag--ok">Ready</span>
                        @if (catchUp() && g.waiting > 0) {
                          <span data-testid="early-group-out" class="qa-tag qa-tag--muted">{{ fmt(g.waiting) }} {{ copy().waiting }} stay out</span>
                        }
                      } @else if (g.held) {
                        <!-- Step 2 → 3 while step 1 is in force: only what an early move already put in step 2 can go on. -->
                        <span data-testid="early-held" class="qa-tag qa-tag--muted">Waits for step 2</span>
                      } @else if (g.waiting) {
                        <!-- Disjoint counts: what is not assessed / not resubmitted, and (step 1 → 2) what would not finish, each on its own. -->
                        @if (g.waiting - g.wouldNotFinish; as n) {
                          <span data-testid="early-waiting" class="qa-tag qa-dot qa-tag--warn">{{ fmt(n) }} {{ copy().waiting }}</span>
                        }
                        @if (g.wouldNotFinish; as n) {
                          <span data-testid="early-would-not-finish" class="qa-tag qa-dot qa-tag--warn">{{ fmt(n) }} would not finish</span>
                        }
                      } @else {
                        <span class="qa-tag qa-tag--muted">Nothing to move</span>
                      }
                    </span>
                  </li>
                }
              </ul>
            }

            <!-- @akili-spec changes/round-two-core-comments-only (RCC-R-3): the results still out, by program. -->
            @if (catchUp() && waitingLines().length) {
              <div data-testid="early-waiting-codes" class="flex flex-col gap-1.5 rounded-xl bg-(--surface-2) px-4 py-3 ring-1 ring-(--border) ring-inset">
                <p class="m-0 text-(length:--fs-12) font-semibold text-(--text-3)">{{ copy().waitingListTitle }}</p>
                @for (line of waitingLines(); track line.code) {
                  <p class="m-0 text-(length:--fs-12) break-words text-(--text-2) tabular-nums">{{ line.code }}: {{ line.codes.join(', ') }}</p>
                }
              </div>
            }

            <!-- What the move does, readable in two seconds: the figure, big, and where it goes. -->
            <div data-testid="early-hero" aria-live="polite" class="flex flex-col gap-3 rounded-xl px-5 py-4 ring-1 ring-inset" [class]="hero() ? 'bg-(--tint) ring-(--tint-border)' : 'bg-(--surface-2) ring-(--border)'">
              @if (hero(); as n) {
                <p class="m-0 flex flex-wrap items-baseline gap-x-2.5 gap-y-1.5">
                  <span data-testid="early-total" class="text-(length:--fs-30) leading-[1.05] font-bold tracking-[-0.02em] text-(--text) tabular-nums">{{ fmt(n) }}</span>
                  <span class="text-(length:--fs-16) font-semibold text-(--text-2)"> {{ n === 1 ? 'result' : 'results' }} {{ copy().willMove }} </span>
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
                  @for (line of heroNotes(); track $index) {
                    <p class="m-0">
                      @for (part of line; track $index) {
                        @if (part.strong) {
                          <span class="font-semibold text-(--text)" [class.tabular-nums]="part.figure">{{ part.text }}</span>
                        } @else {
                          <span>{{ part.text }}</span>
                        }
                      }
                    </p>
                  }
                </div>
              } @else {
                <p class="m-0 flex flex-wrap items-baseline gap-x-2.5">
                  <span class="text-(length:--fs-30) leading-[1.05] font-bold tracking-[-0.02em] text-(--text-3) tabular-nums">0</span>
                  <span class="text-(length:--fs-16) font-semibold text-(--text-2)"> results selected</span>
                </p>
                <p class="m-0 text-(length:--fs-13) text-(--text-3)">{{ copy().pickHint }}</p>
              }
            </div>
          }

          <details class="group rounded-lg border border-(--border)">
            <summary class="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg px-4 outline-none focus-visible:shadow-(--focus-ring) [&::-webkit-details-marker]:hidden">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--text-muted)" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" class="flex-none" aria-hidden="true"><path d="M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 16v-4M12 8h.01" /></svg>
              <span class="text-(length:--fs-13) font-medium text-(--text-2)">{{ copy().howTitle }}</span>
              <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="var(--text-3)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" class="ml-auto flex-none transition-transform group-open:rotate-90"><path d="M9 6l6 6-6 6" /></svg>
            </summary>
            <ul class="m-0 flex flex-col gap-1 pr-4 pb-3 pl-10 text-(length:--fs-13) leading-[1.55] text-pretty text-(--text-3)">
              @for (line of copy().how; track $index) {
                <li>{{ line }}</li>
              }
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
              <p data-testid="early-confirm" [id]="ids.confirm" class="m-0 mr-auto min-w-0 flex-[1_1_280px] text-(length:--fs-13) leading-[1.55] text-(--text-2)">{{ copy().confirm(hero()) }}</p>
              <button hlmBtn qaBtn tone="primary" type="button" [loading]="busy()" [disabled]="busy() || !canSubmit() || !armed()" (click)="submit()">{{ copy().yes }}</button>
              <button #goBack hlmBtn qaBtn tone="secondary" type="button" [disabled]="busy()" (click)="cancelConfirm()">Go back</button>
            </div>
          } @else {
            <button hlmBtn qaBtn tone="secondary" type="button" (click)="open.set(false)">Cancel</button>
            <button #ask hlmBtn qaBtn tone="primary" type="button" [disabled]="!canSubmit()" (click)="askConfirm()">{{ copy().submit(hero()) }}</button>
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
  /** Which early move this drawer runs: step 2 → 3 (default) or step 1 → 2. */
  readonly kind = input<EarlyKind>('step-three');
  readonly state = input<ReadState<EarlyReadiness | StepTwoReadiness> | null>(null);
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
  protected readonly back = cellBack;
  protected readonly waiting = cellWaiting;
  protected readonly copy = computed(() => EARLY_COPY[this.kind()]);
  /** The round-2 catch-up: results still waiting do not hold a cell or a group (RTM-R-6). */
  protected readonly catchUp = computed(() => this.kind() === 'catch-up');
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
      const allowWaiting = this.catchUp();
      if (programGroups(cells, allowWaiting).some((g) => g.ready)) return 'program';
      if (typeGroups(cells, allowWaiting).some((g) => g.ready)) return 'type';
      return movableKeys(cells, allowWaiting).size ? 'cell' : 'program';
    },
  });

  protected readonly readiness = computed(() => {
    const s = this.state();
    return s && s.status !== 'error' ? s.readiness : null;
  });
  private readonly cells = computed<readonly MoveCell[]>(() => this.readiness()?.cells ?? []);
  /** The cells a move can send now: ready, and (step 2 → 3 in the by-move window) already in step 2. */
  private readonly movableCells = computed(() => movableKeys(this.cells(), this.catchUp()));
  protected readonly heroNotes = computed(() => this.copy().heroNotes(this.fmt(this.rest())));
  private readonly held = computed(() => heldKeys(this.cells()));
  protected readonly reason = computed(() => {
    const r = this.readiness();
    return r ? unavailableText(this.kind(), r) : '';
  });
  /** The move can be offered: the matrix is here and the server says a move may start now. */
  protected readonly movable = computed(() => this.readiness()?.available === true && this.state()?.status !== 'error');
  protected readonly pickable = computed(() => this.canMove() && !this.busy());
  protected readonly groups = computed(() => (this.mode() === 'type' ? typeGroups(this.cells(), this.catchUp()) : programGroups(this.cells(), this.catchUp())));

  /** Rows (programs) and columns (types) of the program x type matrix, and each cell by key. */
  protected readonly matrix = computed(() => {
    const cells = this.cells();
    return {
      programs: programGroups(cells, this.catchUp()),
      types: [...new Set(cells.map((c) => c.resultTypeKey))],
      at: new Map(cells.map((c) => [cellKey(c), c] as const)),
    };
  });

  /**
   * The chosen cells. Empty when the drawer opens (or the timeline changes); after a re-read (a 409, a move that
   * ended) it keeps only the cells that are still ready.
   */
  protected readonly selected = linkedSignal<{ open: boolean; id: string | null; cells: readonly MoveCell[] }, ReadonlySet<string>>({
    source: () => ({ open: this.open(), id: this.timeline()?.id ?? null, cells: this.cells() }),
    computation: (src, prev) => {
      if (!prev || prev.source.open !== src.open || prev.source.id !== src.id) return new Set();
      // A chosen cell is no longer ready: start the pick again on the refreshed groups (keeping part of a group the
      // admin picked whole would move something they did not see chosen).
      const stillReady = movableKeys(src.cells, this.catchUp());
      return [...prev.value].every((k) => stillReady.has(k)) ? prev.value : new Set();
    },
  });

  protected readonly hero = computed(() => heroCount(this.cells(), this.selected()));
  /** Results of the timeline's candidates that stay in the step they are in after this move. */
  protected readonly rest = computed(() => {
    const t = this.readiness()?.totals;
    if (!t) return 0;
    const candidates = 'assessed' in t ? t.assessed + t.notAssessed + t.wouldNotFinish : t.resubmitted + t.carried + t.waiting;
    return Math.max(0, candidates - this.hero());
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
  /** Waiting result codes per program (catch-up list); cells from an older server carry none. */
  protected readonly waitingLines = computed(() => {
    const out = new Map<string, number[]>();
    for (const c of this.cells()) {
      if (!('waitingCodes' in c) || !c.waitingCodes?.length) continue;
      const code = c.programCode ?? this.names().program(c.programId);
      out.set(code, [...(out.get(code) ?? []), ...c.waitingCodes]);
    }
    return [...out].map(([code, codes]) => ({ code, codes: codes.sort((a, b) => a - b) }));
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

  protected canPick(c: MoveCell): boolean {
    return this.movableCells().has(cellKey(c));
  }

  protected isHeld(c: MoveCell): boolean {
    return this.held().has(cellKey(c));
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

  protected cellLabel(c: MoveCell): string {
    const copy = this.copy();
    const wouldNotFinish = cellWouldNotFinish(c);
    const notBack = cellWaiting(c) - wouldNotFinish;
    return [
      `${c.programCode ?? this.names().program(c.programId)}, ${this.names().type(c.resultTypeKey)}: ${cellBack(c)} ${copy.back}`,
      notBack ? `${notBack} ${copy.waiting}` : '',
      wouldNotFinish ? `${wouldNotFinish} would not finish` : '',
      this.isHeld(c) ? 'waits for step 2 to open' : '',
    ]
      .filter(Boolean)
      .join(', ');
  }

  protected isGroupOn(g: EarlyGroup): boolean {
    const sel = this.selected();
    return g.movable.length > 0 && g.movable.every((c) => sel.has(cellKey(c)));
  }

  protected isCellOn(c: MoveCell): boolean {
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

  protected toggleCell(c: MoveCell, on: boolean): void {
    if (!this.canPick(c)) return;
    this.selected.update((sel) => {
      const next = new Set(sel);
      if (on) next.add(cellKey(c));
      else next.delete(cellKey(c));
      return next;
    });
  }

  protected submit(): void {
    if (!this.confirming() || !this.armed() || !this.canSubmit() || this.sent()) return;
    const cells = selectedCells(this.cells(), this.selected(), this.catchUp());
    if (!cells.length) return;
    this.sent.set(true);
    this.move.emit(cells);
  }
}
