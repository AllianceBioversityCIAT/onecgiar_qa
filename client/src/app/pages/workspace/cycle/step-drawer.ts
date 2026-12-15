import { Component, computed, effect, inject, input, linkedSignal, model, output, signal, untracked } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { CyclesApi } from '../../../core/api/cycles-api';
import { Timeline as ApiTimeline } from '../../../core/api/cycles.models';
import { FormField, form, validate } from '@angular/forms/signals';
import { errorVisible } from '../../../core/forms/field-error';
import { requiredText } from '../../../core/forms/text-validators';
import { HlmInput } from '@spartan/input';
import { QaButtonImports, QaDatePicker, QaDialogImports, QaDrawerImports, QaLoadingImports, QaSegmented, QaSelect, QaSwitch, QaTimeMask, QaTimePicker, QaTooltipImports, discardGuard } from '../../../ui';
import { AUDIENCES, CORRECTION_AUDIENCE, CycleStep, PROGRAMS, ReopenMode, Timeline } from './cycle.mock';
import { formatNumber, parseDate, stepRound, stepState } from './cycle.logic';
import { boundaryPart, stepDateIssues, toApiDay } from './cycle.mapper';
import { DEFAULT_CLOSES_TIME, DEFAULT_OPENS_TIME, parseTime, romeInstantLabel, zoneAt } from '../../../core/domain/rome-date';
import { RomeClock } from '../../../core/domain/rome-clock';
import { VIEWER_TIME_ZONE, deadlinesToConfirm, romeMinuteInstant, stepDeadline } from './step-deadline';
import { StepDeadlineNotice } from './step-deadline-notice';
import { StepDeadlineConfirm } from './step-deadline-confirm';
import type { StepShift, TimelineSaveFeedback } from './timeline-drawer';
import {
  StepCollision,
  canShift,
  clearRangeLabel,
  clearNextLabel,
  clearableAfter,
  closingCollision,
  closingShift,
  collisionMessage,
  latestCloseMessage,
  shiftLabel,
  shiftPrompt,
  shiftReachesPast,
} from './step-collision';
import { StepReopenDialog } from './step-reopen-dialog';
import { latestReopenLine, reopenReasonText } from './step-reopen.logic';

/** Which step the drawer edits (index) or which timeline gets a new step (index null). */
export interface StepRequest {
  timeline: Timeline;
  isOfficial: boolean;
  index: number | null;
}

export interface StepSaveEvent {
  timelineId: string;
  isOfficial: boolean;
  index: number | null;
  step: Pick<CycleStep, 'name' | 'audience' | 'start' | 'end' | 'startTime' | 'endTime' | 'batch' | 'reopen' | 'access'>;
  /** The admin already agreed to change a step in progress (live data: sent up front). */
  confirmed: boolean;
}

/**
 * "Clear step N dates" / "Clear dates of steps N–M": this drawer saves only its own step, so the clearing goes to the
 * timeline editor with this step's edits (`row`) and the later steps (`clear`, 0-based) emptied. Nothing is saved.
 */
export interface StepClearEvent {
  timelineId: string;
  isOfficial: boolean;
  /** 0-based index of the edited step. */
  step: number;
  row: Pick<StepDraft, 'name'> & { start: string; end: string; startTime: string; endTime: string };
  clear: readonly number[];
  /** "Move … too": the later steps move with this step's closing instead of being emptied. */
  shift?: StepShift;
}

interface AccessRow {
  code: string;
  range: string;
  isNew: boolean;
}

interface StepDraft {
  name: string;
  audience: string;
  opens: string;
  closes: string;
  /** Rome `HH:mm`, 24-hour, as typed. */
  opensTime: string;
  closesTime: string;
  batch: boolean;
  reopen: ReopenMode;
  access: AccessRow[];
}

/** "Edit step" / "New step" drawer (every step card and every "Add step" button). */
@Component({
  selector: 'qa-cycle-step-drawer',
  imports: [FormField, QaButtonImports, HlmInput, QaDatePicker, QaDialogImports, QaDrawerImports, QaLoadingImports, QaSegmented, QaSelect, QaSwitch, QaTimeMask, QaTimePicker, QaTooltipImports, StepDeadlineNotice, StepDeadlineConfirm, StepReopenDialog],
  template: `
    <qa-drawer [(open)]="open" [closeGuard]="discard.guard" [title]="title()" [subtitle]="request().timeline.name" width="720px">
      @if (open()) {
        @let d = draft();
        <!-- Titled sections, one line of help each, fields paired in two columns (Juanpa, 2026-11-25: the panel read as
             loose text with no hierarchy). Same fields, bindings and rules as before. -->
        <section class="flex flex-col gap-4" aria-labelledby="cycle-step-sec-step">
          <h3 id="cycle-step-sec-step" class="m-0 text-(length:--fs-14) font-semibold text-(--text)">Step</h3>
          <div class="flex flex-col gap-1.5">
            <div class="flex items-center gap-1">
              <label for="cycle-step-name" class="text-(length:--fs-13) font-medium text-(--text-2)">Name</label>
              <span aria-hidden="true" class="text-(length:--fs-13) font-semibold text-(--danger-strong)">*</span>
  <button type="button" qaTooltip="This is what assessors read in the timeline. Describe what happens, not who does it." aria-label="More about Step name" class="flex size-4 flex-none cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 text-(--text-muted) outline-none hover:text-(--primary) focus-visible:shadow-(--focus-ring)"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 16v-4M12 8h.01" /></svg></button>
            </div>
  <input
            hlmInput
            id="cycle-step-name"
            type="text"
            [formField]="stepForm.name"
            placeholder="QA platform open for assessors"
            [attr.aria-invalid]="nameError() ? true : null"
            [attr.aria-describedby]="nameError() ? 'cycle-step-name-err' : null"
            [attr.data-error]="!!nameError()"
            class="h-9 w-full rounded-lg border-(--border) bg-(--field-bg) px-3 py-0 text-(length:--fs-14) text-(--text) shadow-none placeholder:text-(--text-muted) focus-visible:border-(--primary) focus-visible:ring-0 data-[error=true]:border-(--danger) md:text-(length:--fs-14) dark:bg-(--field-bg)"
          />
            @if (nameError()) {
              <span id="cycle-step-name-err" class="text-(length:--fs-13) text-(--danger)">{{ nameError() }}</span>
            }
          </div>
          <div class="flex flex-col items-start gap-1.5">
            <span id="cycle-step-who" class="text-(length:--fs-13) font-medium text-(--text-2)">Who works in it</span>
            @if (d.audience === correctionAudience) {
              <div aria-labelledby="cycle-step-who" class="text-(length:--fs-14) text-(--text)">Nobody works in QA during this step</div>
              <div class="text-(length:--fs-12) leading-[1.5] text-pretty text-(--text-muted)">Programs correct their results in the reporting tool; QA picks up the changes.</div>
            } @else if (locked() || live()) {
              <!-- Read-only (completed step, or live data): a fixed value reads as text, never as a grey field. -->
              <div aria-labelledby="cycle-step-who" class="text-(length:--fs-14) text-(--text)">{{ d.audience }}</div>
            } @else {
              <qa-select [value]="d.audience || null" (valueChange)="patch({ audience: $event ?? '' })" [options]="audienceOptions" label="Who can work in this step" placeholder="Select who can work" class="w-full sm:max-w-[calc(50%-8px)]" />
            }
          </div>
        </section>

        <section class="flex flex-col gap-4 border-t border-(--border-soft) pt-5" aria-labelledby="cycle-step-sec-dates">
          <div class="flex flex-col gap-0.5">
            <h3 id="cycle-step-sec-dates" class="m-0 text-(length:--fs-14) font-semibold text-(--text)">Dates</h3>
            <p class="m-0 text-(length:--fs-12) leading-[1.5] text-pretty text-(--text-muted)">Rome time ({{ zoneText() }}), 24-hour clock</p>
          </div>
          @if (locked()) {
            <!-- Closed step: its dates are the record of the cycle, so they read as text. Its name can still change
                 (the API locks the dates only), so the footer keeps "Save step" (P2-4080). -->
            <div class="flex flex-col gap-1.5">
              <span id="cycle-step-dates" class="text-(length:--fs-13) font-medium text-(--text-2)">Opens – closes</span>
              <span aria-labelledby="cycle-step-dates" class="text-(length:--fs-14) text-(--text) tabular-nums">{{ d.opens }}, {{ d.opensTime }} – {{ d.closes ? d.closes + ', ' + d.closesTime : 'no closing date' }}</span>
              <!-- Why the dates are locked, said where they are (F-060): a closed step already sent its results on. -->
              <div data-testid="cycle-step-locked" class="mt-1 flex items-start gap-2 rounded-lg border border-(--border-soft) bg-(--surface-3) px-3 py-2.5 text-(length:--fs-13) leading-[1.5] text-pretty text-(--text-2)">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="mt-0.5 flex-none text-(--text-3)"><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>
                <p class="m-0"><span class="font-semibold text-(--text)">Dates locked.</span> {{ lockedReason() }}</p>
              </div>
              <!-- Reopen step 1 (F-060, reopen-step-one T-9): only a closed step 1 asks; the action shows only when the
                   server says it can be reopened, otherwise the reason does. -->
              @if (reopenAsked()) {
                <div aria-live="polite" class="mt-1 flex flex-col">
                  @switch (reopenCheck()) {
                    @case ('loading') {
                      <qa-loading label="Checking whether step 1 can be reopened" class="flex items-center gap-3">
                        <qa-skeleton class="h-3.5 w-64 max-w-[60%] rounded-full" />
                        <qa-skeleton class="ml-auto h-8 w-32 rounded-lg" />
                      </qa-loading>
                    }
                    @case ('eligible') {
                      <div data-testid="cycle-step-reopen" class="flex flex-wrap items-center gap-x-3 gap-y-2">
                        <p class="m-0 min-w-0 flex-[1_1_260px] text-(length:--fs-13) leading-[1.5] text-pretty text-(--text-2)">{{ reopenEligibleText() }}</p>
                        <button hlmBtn qaBtn tone="secondary" size="sm" type="button" (click)="openReopen('reopen')" [disabled]="dirty()" [attr.aria-describedby]="dirty() ? 'cycle-step-reopen-hint' : null" class="gap-[7px]"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="flex-none text-(--text-3)" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /></svg>Reopen step 1</button>
                        @if (dirty()) {
                          <span id="cycle-step-reopen-hint" class="basis-full text-right text-(length:--fs-12) text-(--text-3)">Save or cancel your changes to reopen step 1.</span>
                        }
                      </div>
                    }
                    @case ('refused') {
                      <p data-testid="cycle-step-reopen-reason" class="m-0 text-(length:--fs-13) leading-[1.5] text-pretty text-(--text-3)"><span class="font-semibold text-(--text-2)">Can't be reopened.</span> {{ reopenReason() }}</p>
                    }
                    @case ('error') {
                      <p class="m-0 flex flex-wrap items-center gap-x-2 text-(length:--fs-13) leading-[1.5] text-(--text-3)">We couldn't check whether step 1 can be reopened.<button hlmBtn qaBtn tone="link" size="sm" type="button" (click)="reopenPreview.reload()">Try again</button></p>
                    }
                  }
                </div>
              }
            </div>
          } @else {
            <div class="grid grid-cols-2 gap-4 max-sm:grid-cols-1">
              <div class="flex min-w-0 flex-col gap-1.5">
                <span id="cycle-step-opens" class="text-(length:--fs-13) font-medium text-(--text-2)">Opens</span>
                @if (opensLocked()) {
                  <span class="flex h-9 items-center text-(length:--fs-14) text-(--text) tabular-nums">{{ d.opens }}, {{ d.opensTime }}</span>
                  <span class="text-(length:--fs-12) leading-[1.5] text-pretty text-(--text-muted)">Fixed: the step is open. You can still move its closing date.</span>
                } @else {
              <span class="flex min-w-0 flex-wrap gap-1.5">
              <span class="relative flex min-w-[min(100%,calc(11ch+3.25rem+2px))] flex-1 font-(family-name:--qa-mono) text-(length:--fs-13)">
                <input
                  hlmInput
                  type="text"
                  [formField]="stepForm.opens"
                  aria-labelledby="cycle-step-opens"
                  placeholder="Select date"
                  [attr.aria-invalid]="bad().opens ? true : null"
                  [attr.aria-describedby]="opensError() ? 'cycle-step-opens-err' : null"
                  [attr.data-error]="bad().opens"
                  class="h-9 w-full min-w-0 rounded-lg border-(--border) bg-(--field-bg) py-0 pr-10 pl-3 font-(family-name:--qa-mono) text-(length:--fs-13) text-(--text) tabular-nums shadow-none placeholder:text-(--text-muted) focus-visible:border-(--primary) focus-visible:ring-0 data-[error=true]:border-(--danger) md:text-(length:--fs-13) dark:bg-(--field-bg)"
                />
                <qa-date-picker [value]="stepForm.opens().value()" [openAt]="previousDay()" (valueChange)="stepForm.opens().value.set($event)" label="Pick the opening date" class="absolute top-1/2 right-1 -translate-y-1/2" />
              </span>
              <qa-time-picker [value]="stepForm.opensTime().value()" (valueChange)="stepForm.opensTime().value.set($event); tidyTime('opensTime')" label="Opening time, 24-hour, Rome">
              <input
                hlmInput
                qaTimeMask
                type="text"
                inputmode="numeric"
                [formField]="stepForm.opensTime"
                aria-label="Opening time, 24-hour, Rome"
                placeholder="00:00"
                (blur)="tidyTime('opensTime')"
                [attr.aria-invalid]="bad().opensTime ? true : null"
                [attr.aria-describedby]="opensError() ? 'cycle-step-opens-err' : null"
                [attr.data-error]="bad().opensTime"
                class="h-9 w-[calc(5ch+2.25rem+13px)] min-w-[calc(5ch+2.25rem+13px)] rounded-lg border-(--border) bg-(--field-bg) py-0 pr-9 pl-[10px] font-(family-name:--qa-mono) text-(length:--fs-13) text-(--text) tabular-nums shadow-none placeholder:text-(--text-muted) focus-visible:border-(--primary) focus-visible:ring-0 data-[error=true]:border-(--danger) md:text-(length:--fs-13) dark:bg-(--field-bg)"
              />
              </qa-time-picker>
              </span>
                }
              </div>
              <div class="flex min-w-0 flex-col gap-1.5">
                <span id="cycle-step-closes" class="text-(length:--fs-13) font-medium text-(--text-2)">Closes</span>
              <span class="flex min-w-0 flex-wrap gap-1.5">
                <span class="relative flex min-w-[min(100%,calc(11ch+3.25rem+2px))] flex-1 font-(family-name:--qa-mono) text-(length:--fs-13)">
                  <input hlmInput type="text" [formField]="stepForm.closes" aria-labelledby="cycle-step-closes" placeholder="Select date" [attr.aria-invalid]="bad().closes ? true : null" [aria-describedby]="closesDescribedBy()" [attr.data-error]="bad().closes" class="h-9 w-full min-w-0 rounded-lg border-(--border) bg-(--field-bg) py-0 pr-10 pl-3 font-(family-name:--qa-mono) text-(length:--fs-13) text-(--text) tabular-nums shadow-none placeholder:text-(--text-muted) focus-visible:border-(--primary) focus-visible:ring-0 data-[error=true]:border-(--danger) md:text-(length:--fs-13) dark:bg-(--field-bg)" />
                  <qa-date-picker [value]="stepForm.closes().value()" [openAt]="d.opens" (valueChange)="stepForm.closes().value.set($event)" label="Pick the closing date" class="absolute top-1/2 right-1 -translate-y-1/2" />
                </span>
                <qa-time-picker [value]="stepForm.closesTime().value()" (valueChange)="stepForm.closesTime().value.set($event); tidyTime('closesTime')" label="Closing time, 24-hour, Rome">
                <input
                  hlmInput
                  qaTimeMask
                  type="text"
                  inputmode="numeric"
                  [formField]="stepForm.closesTime"
                  aria-label="Closing time, 24-hour, Rome"
                  placeholder="23:59"
                  (blur)="tidyTime('closesTime')"
                  [attr.aria-invalid]="bad().closesTime ? true : null"
                  [aria-describedby]="closesDescribedBy()"
                  [attr.data-error]="bad().closesTime"
                  class="h-9 w-[calc(5ch+2.25rem+13px)] min-w-[calc(5ch+2.25rem+13px)] rounded-lg border-(--border) bg-(--field-bg) py-0 pr-9 pl-[10px] font-(family-name:--qa-mono) text-(length:--fs-13) text-(--text) tabular-nums shadow-none placeholder:text-(--text-muted) focus-visible:border-(--primary) focus-visible:ring-0 data-[error=true]:border-(--danger) md:text-(length:--fs-13) dark:bg-(--field-bg)"
                />
                </qa-time-picker>
              </span>
              </div>
            </div>
            <!-- A closing that runs into the next step (Ángel, 11-Dec): which step, when it opens, the latest valid closing,
                 and a way out without leaving: clear the later dates for re-entry in the timeline editor. -->
            <div aria-live="polite" class="flex flex-col">
              @if (collision(); as c) {
                <div id="cycle-step-opens-err" data-testid="cycle-step-collision" class="flex items-start gap-2 rounded-lg border border-(--danger)/30 bg-(--danger-bg) px-3 py-2.5 text-(length:--fs-13) leading-[1.5] text-pretty">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="mt-0.5 flex-none text-(--danger-strong)"><circle cx="12" cy="12" r="10" /><path d="M12 8v4M12 16h.01" /></svg>
                  <div class="flex min-w-0 flex-col gap-1">
                    <p class="m-0 font-semibold text-(--danger-strong)">{{ collisionText(c) }}</p>
                    <p class="m-0 text-(--text-2) tabular-nums">{{ latestText(c) }}</p>
                    @if (clearRange().length) {
                      @if (shift()) {
                        <p class="m-0 text-(--text-2)">Or move the later steps with this closing, or clear their dates: the timeline editor opens with them moved or empty. Nothing is saved until you save there.</p>
                      } @else {
                        <p class="m-0 text-(--text-2)">Or clear the later dates: the timeline editor opens with them empty so you can enter them again. Nothing is saved until you save there.</p>
                      }
                      <div class="mt-1 flex flex-wrap gap-2">
                        @if (shift(); as sh) {
                          <button hlmBtn qaBtn tone="secondary" size="sm" type="button" data-testid="cycle-step-shift" (click)="shiftLaterDates(sh)">{{ shiftText(sh) }}</button>
                        }
                        <button hlmBtn qaBtn tone="secondary" size="sm" type="button" (click)="clearLaterDates(clearRange().slice(0, 1))">{{ clearNext() }}</button>
                        @if (clearRange().length > 1) {
                          <button hlmBtn qaBtn tone="secondary" size="sm" type="button" (click)="clearLaterDates(clearRange())">{{ clearAll() }}</button>
                        }
                      </div>
                    } @else {
                      <p class="m-0 text-(--text-2)">{{ nextOpenedText(c) }}</p>
                    }
                  </div>
                </div>
              } @else if (opensError()) {
                <span id="cycle-step-opens-err" class="text-(length:--fs-13) text-(--danger)">{{ opensError() }}</span>
              } @else if (shift(); as sh) {
                <!-- A closing moved (MG via Ángel, 11-Dec): the later steps can move the same, keeping their lengths. -->
                <div data-testid="cycle-step-shift-offer" class="flex flex-col gap-2 rounded-lg border border-(--border-soft) bg-(--surface-3) px-3 py-2.5 text-(length:--fs-13) leading-[1.5] text-pretty text-(--text-2)">
                  <p class="m-0">{{ shiftPromptText(sh) }} The timeline editor opens with them moved. Nothing is saved until you save there.</p>
                  <button hlmBtn qaBtn tone="secondary" size="sm" type="button" data-testid="cycle-step-shift" class="self-start" (click)="shiftLaterDates(sh)">{{ shiftText(sh) }}</button>
                </div>
              }
            </div>
            @if (deadline(); as dl) {
              <qa-cycle-step-deadline-notice [deadline]="dl" noticeId="cycle-step-deadline" />
            }
            <!-- FR-8: the latest reopen of step 1, until it closes again (the server answers null after that). -->
            @if (lastReopen(); as last) {
              <div data-testid="cycle-step-last-reopen" class="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-(--border-soft) bg-(--surface-3) px-3 py-2.5 text-(length:--fs-13) leading-[1.5]">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="flex-none self-start mt-0.5 text-(--text-3)"><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /></svg>
                <div class="flex min-w-0 flex-[1_1_220px] flex-col gap-0.5 text-pretty">
                  <p class="m-0 font-semibold text-(--text)">Step 1 was reopened on {{ last.when }}</p>
                  <p class="m-0 text-(--text-2)">{{ last.line }}</p>
                </div>
                <button hlmBtn qaBtn tone="secondary" size="sm" type="button" (click)="openReopen('summary')">View reopen summary</button>
              </div>
            }
          }
          @if (feedbackText(); as message) {
            <span role="alert" class="text-(length:--fs-13) text-(--danger)">{{ message }}</span>
          }
        </section>

        <section class="flex flex-col gap-4 border-t border-(--border-soft) pt-5" aria-labelledby="cycle-step-load">
          <div class="flex items-start gap-4">
            <div class="flex min-w-0 flex-1 flex-col gap-1">
              <h3 id="cycle-step-load" class="m-0 text-(length:--fs-14) font-semibold text-(--text)">Loads results</h3>
              <p class="m-0 text-(length:--fs-12) leading-[1.5] text-pretty text-(--text-muted)">You load results into this step by hand: what was submitted since the last load, plus what the programs corrected.</p>
              @if (d.batch) {
                <span class="mt-1 inline-flex items-center gap-1 self-start rounded-md border border-(--border) px-1.5 py-px text-(length:--fs-12) font-medium text-(--text-3)">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="flex-none" aria-hidden="true"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1zM4 22v-7" /></svg>
                  Starts QA round {{ round() }}
                </span>
              }
            </div>
            @if (live()) {
              <!-- A sync goes into the step in force at any step (timeline-sync), so a step that starts no round
                   says which round its loads join instead of a bare "No" beside "Load results into this step". -->
              <span data-testid="cycle-step-load-value" class="pt-px text-right text-(length:--fs-14) text-(--text)">{{ d.batch ? 'Yes' : 'Joins QA round ' + joinsRound() }}</span>
            } @else {
              <qa-switch [checked]="d.batch" (checkedChange)="patch({ batch: $event })" aria-labelledby="cycle-step-load" />
            }
          </div>
          @if (!d.batch && first()) {
            <div role="status" class="rounded-lg bg-(--st-editing-bg) px-3 py-2 text-(length:--fs-13) leading-[1.5] text-(--st-editing-fg)">Step 1 doesn't load results, so this timeline starts with nothing to assess.</div>
          }
        </section>

        <!-- Live data: reopened fields and extended access have no API yet, so nothing shows (a "Coming soon"
             block read as broken, review 2026-11-10). TODO(api): reopened fields and extended access. -->
        @if (!live()) {
        @if (d.batch && !first()) {
          <div class="flex flex-col items-start gap-[6px]">
            <span id="cycle-step-reopen" class="text-(length:--fs-13) font-medium text-(--text-2)">Fields reopened in this step</span>
            <qa-segmented [value]="d.reopen" (valueChange)="patch({ reopen: $event === 'all' ? 'all' : 'comments' })" [options]="reopenOptions" size="compact" aria-labelledby="cycle-step-reopen" />
          </div>
        }

        <div class="flex flex-col items-stretch gap-[6px]">
          <div class="flex items-center gap-1">
            <span class="text-(length:--fs-13) font-medium text-(--text-2)">Extended access</span>
            <button type="button" qaTooltip="Give specific programs more time to correct their results after this step closes for everyone else." aria-label="More about Extended access" class="flex size-4 flex-none cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 text-(--text-muted) outline-none hover:text-(--primary) focus-visible:shadow-(--focus-ring)"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 16v-4M12 8h.01" /></svg></button>
          </div>
          <div class="flex flex-col rounded-lg border border-(--border)">
            @for (a of d.access; track $index) {
              <div class="flex min-h-12 flex-wrap items-center gap-3 border-b border-(--surface-4) px-[14px] max-sm:py-2">
                @if (a.isNew) {
                  <input hlmInput type="text" aria-label="Program code" [value]="a.code" (input)="patchAccess($index, { code: value($event) })" placeholder="SP01" class="h-8 w-20 flex-none rounded-lg border-(--border) bg-(--field-bg) px-[10px] py-0 font-(family-name:--qa-mono) text-(length:--fs-13) text-(--text) shadow-none placeholder:text-(--text-muted) focus-visible:border-(--primary) focus-visible:ring-0 md:text-(length:--fs-13) dark:bg-(--field-bg)" />
                  <span class="min-w-0 flex-1 truncate text-(length:--fs-14) text-(--text)">{{ programName(a.code) }}</span>
                  <span class="relative flex flex-none max-sm:order-last max-sm:basis-full">
                    <input hlmInput type="text" aria-label="Access dates" [value]="a.range" (input)="patchAccess($index, { range: value($event) })" placeholder="20 Jul – 24 Jul 2026" class="h-8 w-[220px] min-w-0 flex-none max-sm:w-full rounded-lg border-(--border) bg-(--field-bg) py-0 pr-9 pl-[10px] font-(family-name:--qa-mono) text-(length:--fs-12) text-(--text) tabular-nums shadow-none placeholder:text-(--text-muted) focus-visible:border-(--primary) focus-visible:ring-0 md:text-(length:--fs-12) dark:bg-(--field-bg)" />
                    <qa-date-picker mode="range" [value]="a.range" [openAt]="d.opens" (valueChange)="patchAccess($index, { range: $event })" label="Pick the access dates" class="absolute top-1/2 right-0.5 -translate-y-1/2" />
                  </span>
                } @else {
                  <span class="flex-none font-(family-name:--qa-mono) text-(length:--fs-13) font-semibold text-(--text-2)">{{ a.code }}</span>
                  <span class="min-w-0 truncate text-(length:--fs-14) text-(--text)">{{ programName(a.code) }}</span>
                  <span class="ml-auto flex-none font-(family-name:--qa-mono) text-(length:--fs-12) text-(--text-4) tabular-nums">{{ a.range }}</span>
                }
                <button type="button" [attr.aria-label]="'Remove access for ' + (a.code || 'new program')" (click)="removeAccess($index)" class="flex size-6 flex-none cursor-pointer items-center justify-center rounded-md border-0 bg-transparent p-0 text-(--text-3) outline-none hover:text-(--danger) focus-visible:shadow-(--focus-ring)"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12" /></svg></button>
              </div>
            }
            <div class="px-[10px] py-2">
              <button hlmBtn qaBtn tone="link" size="sm" type="button" (click)="addAccess()">Give a program extra time</button>
            </div>
          </div>
        </div>
        }
      }

      <div qaDrawerFooter class="contents">
        @if (discard.confirming()) {
          <div role="alertdialog" aria-label="Discard changes" class="mr-auto flex min-w-0 flex-[1_1_280px] flex-col gap-1">
            <span class="text-(length:--fs-13) leading-[1.55] font-normal text-(--text-2)">Discard what you wrote?</span>
          </div>
          <button hlmBtn qaBtn tone="secondary" type="button" (click)="discard.keepWriting()">Keep writing</button>
          <button hlmBtn qaBtn tone="danger" type="button" (click)="discard.discard()">Discard and close</button>
        } @else if (confirmRemove()) {
          <div role="alertdialog" aria-label="Remove step" class="flex w-full flex-wrap items-center justify-end gap-[10px]">
            <div class="mr-auto flex min-w-0 flex-[1_1_280px] flex-col gap-1">
              <span class="text-(length:--fs-13) leading-[1.55] font-normal text-(--text-2)">Remove this step? Results in it go back to the previous step.</span>
            </div>
            <button hlmBtn qaBtn tone="secondary" type="button" (click)="confirmRemove.set(false)">Keep it</button>
            <button hlmBtn qaBtn tone="danger" type="button" (click)="doRemove()">Remove</button>
          </div>
        } @else {
          @if (isEdit() && !locked() && !live()) {
            <button hlmBtn qaBtn tone="danger-quiet" type="button" (click)="confirmRemove.set(true)" class="mr-auto">Remove step</button>
          }
          @if (loadedNote()) {
            <span class="flex items-center gap-1.5 text-(length:--fs-13) font-normal text-(--text-4)"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--success)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="flex-none" aria-hidden="true"><path d="M20 6L9 17l-5-5" /></svg>{{ loadedNote() }}</span>
          } @else if (live() ? loadable() : canLoad()) {
            <!-- Loading closes this drawer: with unsaved edits it waits, so nothing typed is lost (N-1). -->
            @if (dirty()) {
              <span id="cycle-step-load-hint" class="basis-full text-right text-(length:--fs-13) text-(--text-3)">Save or cancel your changes to load results.</span>
            }
            <button hlmBtn qaBtn tone="secondary" type="button" (click)="loadIntoStep.emit()" [disabled]="dirty()" [attr.aria-describedby]="dirty() ? 'cycle-step-load-hint' : null" class="gap-[7px] max-sm:basis-full"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--text-3)" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" class="flex-none" aria-hidden="true"><path d="M12 3v12M8 11l4 4 4-4M8 5H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-4" /></svg>Load results into this step</button>
          }
          <button hlmBtn qaBtn tone="secondary" type="button" (click)="discard.requestClose()">Cancel</button>
          <button hlmBtn qaBtn tone="primary" type="button" (click)="save()" [loading]="saving()">{{ saving() ? 'Saving…' : isEdit() ? 'Save step' : 'Add step' }}</button>
        }
      </div>
    </qa-drawer>

    <qa-cycle-step-reopen-dialog [(open)]="reopenOpen" [mode]="reopenMode()" [timeline]="request().timeline" (reopened)="reopened.emit($event)" (changed)="onReopenChanged()" />

    <qa-cycle-step-deadline-confirm [(open)]="askDeadline" [deadlines]="deadlineAsks()" [saving]="saving()" [note]="inProgress() && changed() ? activeNote() : ''" (confirm)="confirmDeadline()" />

    <qa-dialog [(open)]="confirmActive" title="Change a step in progress?" width="480px">
      <p class="m-0 text-(length:--fs-14) leading-[1.55] font-normal text-pretty text-(--text-2)">{{ activeNote() }}</p>
      <div qaDialogFooter class="contents">
        <button hlmBtn qaBtn tone="secondary" type="button" (click)="confirmActive.set(false)">Keep editing</button>
        <button hlmBtn qaBtn tone="primary" type="button" (click)="commit(true)">Save changes</button>
      </div>
    </qa-dialog>
  `,
})
export class StepDrawer {
  /** "Closes in 2 hours" follows the clock while the drawer stays open. */
  private readonly clock = inject(RomeClock);
  private readonly timeZone = inject(VIEWER_TIME_ZONE);
  readonly open = model(false);
  readonly request = input.required<StepRequest>();

  readonly saveStep = output<StepSaveEvent>();
  /** Live data (API): name and dates only; the parent closes the drawer once the server saved it. */
  readonly live = input(false);
  /** On live data: this is the step in force of a timeline that can take a sync now (the view decides). */
  readonly loadable = input(false);
  readonly saving = input(false);
  readonly feedback = input<TimelineSaveFeedback | null>(null);
  /** One step has no row of its own to mark: show the server's first field message, else its message. */
  private readonly feedbackDraft = linkedSignal({ source: this.feedback, computation: () => untracked(() => JSON.stringify(this.draft())) });
  /** Hidden as soon as the step is edited again (it described the values that were sent). */
  protected readonly feedbackText = computed(() => {
    const fb = this.feedback();
    if (!fb || this.feedbackDraft() !== JSON.stringify(this.draft())) return '';
    return fb.fields[0]?.message ?? fb.message ?? '';
  });
  readonly removeStep = output<void>();
  readonly clearLater = output<StepClearEvent>();
  /** "Load results into this step" (sub-timeline steps that load results and have not run yet). */
  readonly loadIntoStep = output<void>();
  /** Step 1 was reopened (F-060): the whole timeline the server answered, to replace the card. */
  readonly reopened = output<ApiTimeline>();
  /** A reopen was refused because the timeline changed under the admin: the view reads it again. */
  readonly timelineChanged = output<void>();

  protected readonly correctionAudience = CORRECTION_AUDIENCE;
  protected readonly audienceOptions = AUDIENCES.filter((a) => a !== CORRECTION_AUDIENCE).map((a) => ({ value: a, label: a }));
  protected readonly reopenOptions = [
    { value: 'comments', label: 'Fields with comments only' },
    { value: 'all', label: 'All assessed fields' },
  ];

  private readonly existing = computed(() => {
    const r = this.request();
    return r.index == null ? null : (r.timeline.steps[r.index] ?? null);
  });
  protected readonly isEdit = computed(() => this.existing() != null);
  protected readonly locked = computed(() => {
    const p = this.existing();
    return !!p && stepState(p, this.request().timeline).kind === 'done';
  });
  /** The step is running now: saving a change asks first (pop-up). */
  private readonly activeState = computed(() => {
    const p = this.existing();
    const st = p ? stepState(p, this.request().timeline) : null;
    return st?.kind === 'active' ? st : null;
  });
  protected readonly inProgress = computed(() => !!this.activeState());
  /** Live data: an open step keeps its opening day (the server answers LOCKED otherwise). */
  protected readonly opensLocked = computed(() => this.live() && this.inProgress());
  protected readonly activeNote = computed(() => {
    const st = this.activeState();
    const who = this.existing()?.audience ?? 'Assessors';
    if (who === CORRECTION_AUDIENCE) return 'Programs are correcting their results in this step right now. Your changes apply as soon as you save.';
    const progress = st && st.of ? ` (${formatNumber(st.done)} of ${formatNumber(st.of)} results reviewed so far)` : '';
    return `${who} are working in this step right now${progress}. Your changes apply as soon as you save.`;
  });
  protected readonly changed = computed(() => {
    const p = this.existing();
    const d = this.draft();
    if (!p) return false;
    const moved =
      d.opens.trim() !== p.start ||
      d.closes.trim() !== p.end ||
      (parseTime(d.opensTime) ?? d.opensTime) !== (p.startTime || DEFAULT_OPENS_TIME) ||
      (parseTime(d.closesTime) ?? d.closesTime) !== (p.endTime || DEFAULT_CLOSES_TIME);
    return d.name.trim() !== p.name || d.audience !== p.audience || moved || d.batch !== p.batch;
  });
  /** Also opens when the server asks (409 TIMELINES_IN_PROGRESS_UNCONFIRMED). */
  protected readonly confirmActive = linkedSignal({
    source: () => ({ request: this.request(), feedback: this.feedback() }),
    computation: ({ feedback }) => !!feedback?.needsConfirm,
  });

  protected readonly first = computed(() => {
    const r = this.request();
    return r.index === 0 || (r.index == null && !r.timeline.steps.length);
  });

  /** Day of the step before this one (its closing, or its opening if it has none): where the opening calendar starts. */
  protected readonly previousDay = computed(() => {
    const r = this.request();
    const prev = r.timeline.steps[(r.index ?? r.timeline.steps.length) - 1];
    return prev ? prev.end.trim() || prev.start : '';
  });

  protected readonly draft = linkedSignal<StepDraft>(() => this.initialDraft());
  /** Esc / overlay / X / Cancel ask before dropping edits (also blocks tab close while open). */
  protected readonly dirty = computed(() => JSON.stringify(this.draft()) !== JSON.stringify(this.initialDraft()));
  protected readonly discard = discardGuard(this.open, () => this.dirty());

  private initialDraft(): StepDraft {
    const r = this.request();
    const p = this.existing();
    if (!p) {
      return {
        name: '',
        audience: AUDIENCES[r.timeline.steps.length] ?? 'Assessors',
        opens: '',
        closes: '',
        opensTime: DEFAULT_OPENS_TIME,
        closesTime: DEFAULT_CLOSES_TIME,
        batch: false,
        reopen: 'comments',
        access: [],
      };
    }
    return {
      name: p.name,
      audience: p.audience,
      opens: p.start,
      closes: p.end,
      opensTime: p.startTime || DEFAULT_OPENS_TIME,
      closesTime: p.endTime || DEFAULT_CLOSES_TIME,
      batch: p.batch,
      reopen: p.reopen ?? 'comments',
      // No access list on the step = none (never sample people).
      access: (p.access ?? []).map((a) => ({ ...a, isNew: false })),
    };
  }

  protected readonly stepForm = form(this.draft, (f) => {
    requiredText(f.name, { message: 'Enter a name for the step.' });
    validate(f.closes, ({ value }) =>
      this.live() && !toApiDay(value()) ? { kind: 'date', message: 'Enter a closing date, for example 11 Jul 2026.' } : undefined,
    );
    validate(f.opens, ({ value }) =>
      (this.live() ? toApiDay(value()) : parseDate(value())) ? undefined : { kind: 'date', message: 'Enter an opening date, for example 06 Jul 2026.' },
    );
    validate(f.opensTime, ({ value }) => (parseTime(value()) ? undefined : { kind: 'time', message: 'Enter an opening time, for example 09:00.' }));
    validate(f.closesTime, ({ value }) =>
      this.live() && !parseTime(value()) ? { kind: 'time', message: 'Enter a closing time, for example 17:30.' } : undefined,
    );
  });

  constructor() {
    // Each opening starts with a clean form (no touched fields from the last step).
    effect(() => {
      this.request();
      untracked(() => this.stepForm().reset());
    });
  }

  /** Errors show once a field is changed and left, or after a save attempt (`errorVisible`, same as Assessors). */
  private readonly tried = linkedSignal({ source: this.request, computation: () => false });
  protected readonly confirmRemove = linkedSignal({ source: this.request, computation: () => false });

  protected readonly nameError = computed(() => (errorVisible(this.stepForm.name(), this.tried()) ? (this.stepForm.name().errors()[0]?.message ?? '') : ''));
  /**
   * Live data: the server's date rules against the steps around this one, checked as the admin types
   * (closing before opening, opening on or before the previous step closes, closing on or after the next one opens).
   */
  /** Live data: the timeline's steps with this step's draft dates in place (what the server will judge). */
  private readonly liveRows = computed(() => {
    const r = this.request();
    if (!this.live() || r.index == null) return null;
    const d = this.draft();
    return r.timeline.steps.map((p, i) =>
      i === r.index
        ? { start: d.opens, end: d.closes, startTime: d.opensTime, endTime: d.closesTime }
        : { start: p.start, end: p.end, startTime: p.startTime || DEFAULT_OPENS_TIME, endTime: p.endTime || DEFAULT_CLOSES_TIME },
    );
  });
  /** This step's closing runs into the next step's opening (said from the closing side, with the latest valid one). */
  protected readonly collision = computed((): StepCollision | null => {
    const rows = this.liveRows();
    const i = this.request().index;
    return rows && i != null ? closingCollision(rows, i) : null;
  });
  private readonly liveIssues = computed((): { start?: string; end?: string } => {
    const r = this.request();
    const rows = this.liveRows();
    if (!rows || r.index == null) return {};
    const issues = stepDateIssues(rows);
    const own = issues[r.index];
    const after = rows[r.index + 1];
    const c = this.collision();
    const next = c ? collisionMessage(c) : issues[r.index + 1]?.start ? `Must close before step ${r.index + 2} opens (${after.start}, ${after.startTime}).` : undefined;
    return { start: own.start, end: own.end ?? next };
  });
  /** Later steps whose dates can be cleared: the ones right after this one that have not opened (0-based). */
  protected readonly clearRange = computed(() => {
    const r = this.request();
    if (r.index == null) return [];
    return clearableAfter(r.index, r.timeline.steps.map((p) => stepState(p, r.timeline).kind === 'future'));
  });
  /**
   * This step's closing moved from the saved one: the later steps that have not opened can move by the same amount
   * (MG via Ángel, 11-Dec). Done in the timeline editor, since this drawer saves only its own step.
   */
  protected readonly shift = computed((): StepShift | null => {
    const r = this.request();
    const rows = this.liveRows();
    if (!rows || r.index == null) return null;
    const p = r.timeline.steps[r.index];
    if (stepDateIssues(rows)[r.index]?.end) return null;
    const minutes = closingShift({ end: p.end, endTime: p.endTime || DEFAULT_CLOSES_TIME }, rows[r.index]);
    if (!minutes) return null;
    const range = this.clearRange().filter((k) => canShift(rows[k]));
    if (!range.length || shiftReachesPast(rows, range, minutes, this.clock.minute())) return null;
    return { rows: range, minutes };
  });
  protected readonly shiftText = (s: StepShift) => shiftLabel(s.rows, s.minutes);
  protected shiftPromptText(s: StepShift): string {
    return shiftPrompt(this.request().index ?? 0, s.rows, s.minutes);
  }
  protected readonly clearNext = computed(() => clearNextLabel(this.clearRange()[0] ?? 0));
  protected readonly clearAll = computed(() => clearRangeLabel(this.clearRange()));
  protected readonly collisionText = collisionMessage;
  protected readonly latestText = latestCloseMessage;
  protected nextOpenedText(c: StepCollision): string {
    return `Step ${c.next} already opened, so its dates can't be cleared. Close step ${c.step} by the latest valid closing.`;
  }
  protected readonly liveDateIssue = computed(() => this.liveIssues().start ?? this.liveIssues().end ?? '');

  /** Inputs to outline: only the ones a problem points at (the day, the time, or both for an order rule). */
  protected readonly bad = computed(() => {
    const f = this.stepForm;
    const d = this.draft();
    const live = this.liveIssues();
    const shown = (x: typeof f.opens) => errorVisible(x(), this.tried()) && x().errors().length > 0;
    const [ps, pe] = [boundaryPart(d.opens, d.opensTime), boundaryPart(d.closes, d.closesTime)];
    return {
      opens: shown(f.opens) || (!!live.start && ps !== 'time'),
      opensTime: shown(f.opensTime) || (!!live.start && ps !== 'day'),
      closes: shown(f.closes) || (!!live.end && pe !== 'time'),
      closesTime: shown(f.closesTime) || (!!live.end && pe !== 'day'),
    };
  });

  protected readonly opensError = computed(() => {
    const f = this.stepForm;
    const fields = [f.opens, f.opensTime, f.closes, f.closesTime];
    if (this.liveDateIssue()) return this.liveDateIssue();
    const shown = fields.find((x) => errorVisible(x(), this.tried()) && x().errors().length > 0);
    return shown ? (shown().errors()[0]?.message ?? '') : '';
  });

  /** Rome zone of the step's minutes ("CET", or "CEST / CET" across a clock change). */
  protected readonly zoneText = computed(() => {
    const d = this.draft();
    const zones = [
      [d.opens, d.opensTime],
      [d.closes, d.closesTime],
    ].flatMap(([day, time]) => {
      const iso = toApiDay(day);
      const t = parseTime(time);
      return iso && t ? [zoneAt(iso, t)] : [];
    });
    return [...new Set(zones)].join(' / ') || 'CET / CEST';
  });

  protected readonly title = computed(() => this.draft().name.trim() || 'New step');

  /**
   * When this step closes, on the admin's clock (F-060): shown under the dates of a step that has not closed, as soon
   * as its closing day and time are readable. Null on a closed step (its dates are locked) or while unreadable.
   */
  protected readonly deadline = computed(() => {
    const now = romeMinuteInstant(this.clock.minute());
    // An invalid closing is not the plan: no "Closes in 3 days" under a value the save will refuse (Ángel, 11-Dec).
    if (this.locked() || now == null || this.liveIssues().end) return null;
    const r = this.request();
    const p = this.existing();
    const d = this.draft();
    const saved = p ? { day: p.end, time: p.endTime || DEFAULT_CLOSES_TIME } : null;
    return stepDeadline({ step: (r.index ?? r.timeline.steps.length) + 1, day: d.closes, time: d.closesTime, saved }, now, this.timeZone);
  });
  /** A new closing moment under a day away (or past): saving asks first. */
  protected readonly deadlineAsks = computed(() => deadlinesToConfirm([this.deadline()]));
  /** Closed with the server's answer (feedback), when the drawer closes, or when another step opens. */
  protected readonly askDeadline = linkedSignal({
    source: () => ({ request: this.request(), feedback: this.feedback(), open: this.open() }),
    computation: () => false,
  });
  protected readonly closesDescribedBy = computed(() => [this.opensError() ? 'cycle-step-opens-err' : '', this.deadline() ? 'cycle-step-deadline' : ''].filter(Boolean).join(' ') || null);

  /** Why a closed step's dates cannot move (F-060). */
  protected readonly lockedReason = computed(() => {
    const d = this.draft();
    const day = toApiDay(d.closes);
    const time = parseTime(d.closesTime) ?? DEFAULT_CLOSES_TIME;
    const when = day ? ` on ${d.closes} at ${time} ${zoneAt(day, time)} (Rome)` : '';
    return `This step closed${when}. Its finished results went to Reporting then, so its dates can no longer be moved; they stay as the record of the cycle. You can still rename it.`;
  });

  // ---- Reopen step 1 (F-060, reopen-step-one T-9; design § 8) ----
  private readonly cycles = inject(CyclesApi);
  /** Server id of a live step 1 being edited (null on mock data, another step or a new one). */
  private readonly stepOneApiId = computed(() => {
    const r = this.request();
    return this.live() && r.index === 0 && this.isEdit() ? (r.timeline.apiId ?? null) : null;
  });
  /** A closed step 1 asks the server whether it can be reopened (every step can be closed; only step 1 reopens). */
  protected readonly reopenAsked = computed(() => this.open() && this.locked() && this.stepOneApiId() != null);
  protected readonly reopenPreview = rxResource({
    params: () => (this.reopenAsked() ? this.stepOneApiId() ?? undefined : undefined),
    stream: ({ params }) => this.cycles.reopenPreview(params),
  });
  protected readonly reopenCheck = computed((): 'loading' | 'eligible' | 'refused' | 'error' => {
    const res = this.reopenPreview;
    if (res.status() === 'error') return 'error';
    const p = res.hasValue() ? res.value() : undefined;
    if (!p || res.isLoading()) return 'loading';
    return p.eligible ? 'eligible' : 'refused';
  });
  /** Step 2 open (T-12): it can still be reopened while no program has responded, and step 2 goes back to Upcoming. */
  protected readonly reopenEligibleText = computed(() =>
    this.request().timeline.steps[1]?.state === 'in_progress'
      ? 'Step 2 is open, but no science program has responded yet, so step 1 can still be reopened: the results its close ended go back to step 1 until the new closing, and step 2 goes back to Upcoming until its new opening.'
      : "Step 2 hasn't opened yet, so step 1 can still be reopened: the results its close ended go back to step 1 until the new closing.",
  );
  protected readonly reopenReason = computed(() => {
    const res = this.reopenPreview;
    return reopenReasonText(res.hasValue() ? res.value()?.reason : undefined);
  });
  /** Step 1 open now (maybe reopened): its latest reopen, shown until the next close (FR-8). */
  private readonly latestReopen = rxResource({
    params: () => {
      const id = this.stepOneApiId();
      return this.open() && id != null && this.existing()?.state === 'in_progress' ? id : undefined;
    },
    stream: ({ params }) => this.cycles.latestReopen(params),
  });
  protected readonly lastReopen = computed(() => {
    const res = this.latestReopen;
    const l = res.hasValue() ? res.value() : null;
    return l ? { when: romeInstantLabel(l.createdAt) ?? l.createdAt, line: latestReopenLine(l) } : null;
  });
  protected readonly reopenOpen = signal(false);
  protected readonly reopenMode = signal<'reopen' | 'summary'>('reopen');

  protected openReopen(mode: 'reopen' | 'summary'): void {
    this.reopenMode.set(mode);
    this.reopenOpen.set(true);
  }

  /** A refusal said the timeline changed: ask again whether step 1 can be reopened, and let the view refresh. */
  protected onReopenChanged(): void {
    this.reopenPreview.reload();
    this.timelineChanged.emit();
  }

  protected readonly round = computed(() => {
    const r = this.request();
    const upto = r.index ?? r.timeline.steps.length;
    return r.timeline.steps.slice(0, upto).filter((p) => p.batch).length + 1;
  });

  private readonly canRun = computed(() => !this.request().isOfficial && this.isEdit() && this.draft().batch);
  protected readonly loadedNote = computed(() => (this.canRun() ? (this.existing()?.ran ?? '') : ''));
  protected readonly canLoad = computed(() => this.canRun() && !this.existing()?.ran);
  /** QA round a load into this step joins (the server's stored round first; labels only). */
  protected readonly joinsRound = computed(() => {
    const r = this.request();
    return r.index == null ? this.round() : stepRound(r.timeline, r.index);
  });

  protected patch(p: Partial<StepDraft>): void {
    this.draft.update((d) => ({ ...d, ...p }));
  }

  protected patchAccess(i: number, p: Partial<AccessRow>): void {
    this.draft.update((d) => ({ ...d, access: d.access.map((a, j) => (j === i ? { ...a, ...p } : a)) }));
  }

  protected addAccess(): void {
    this.draft.update((d) => ({ ...d, access: [...d.access, { code: '', range: '', isNew: true }] }));
  }

  protected removeAccess(i: number): void {
    this.draft.update((d) => ({ ...d, access: d.access.filter((_, j) => j !== i) }));
  }

  /** `9` → `09:00` once the admin leaves the field. */
  protected tidyTime(key: 'opensTime' | 'closesTime'): void {
    const t = parseTime(this.draft()[key]);
    if (t && t !== this.draft()[key]) this.patch({ [key]: t });
  }

  protected programName(code: string): string {
    return PROGRAMS[(code || '').trim().toUpperCase()] ?? '';
  }

  protected value(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  protected save(): void {
    this.tried.set(true);
    // A closed step shows no date inputs and sends no dates: only its name can stop the save.
    if (this.locked() ? this.stepForm.name().invalid() : this.stepForm().invalid() || !!this.liveDateIssue()) return;
    if (this.deadlineAsks().length) {
      this.askDeadline.set(true);
      return;
    }
    if (this.inProgress() && this.changed()) {
      this.confirmActive.set(true);
      return;
    }
    this.commit();
  }

  /** "Save this closing time": the dialog keeps spinning until the drawer's save answers (`askDeadline` resets). */
  protected confirmDeadline(): void {
    this.commit(this.inProgress() && this.changed());
  }

  protected commit(confirmed = false): void {
    this.confirmActive.set(false);
    const d = this.draft();
    const r = this.request();
    // TODO(api): PUT / POST the step of this timeline.
    this.saveStep.emit({
      timelineId: r.timeline.id,
      isOfficial: r.isOfficial,
      index: r.index,
      step: {
        name: d.name.trim(),
        audience: d.audience,
        start: d.opens.trim(),
        end: d.closes.trim(),
        startTime: parseTime(d.opensTime) ?? d.opensTime.trim(),
        endTime: parseTime(d.closesTime) ?? d.closesTime.trim(),
        batch: d.batch,
        reopen: d.reopen,
        access: d.access.filter((a) => a.code.trim()).map((a) => ({ code: a.code.trim().toUpperCase(), range: a.range.trim() })),
      },
      confirmed,
    });
    if (!this.live()) this.open.set(false);
  }

  /** Hands this step's edits and the later steps to clear to the timeline editor (the view opens it). Saves nothing. */
  protected clearLaterDates(clear: readonly number[]): void {
    const r = this.request();
    const d = this.draft();
    if (r.index == null || !clear.length) return;
    this.clearLater.emit({
      timelineId: r.timeline.id,
      isOfficial: r.isOfficial,
      step: r.index,
      row: { name: d.name, start: d.opens, end: d.closes, startTime: d.opensTime, endTime: d.closesTime },
      clear: [...clear],
    });
    this.open.set(false);
  }

  /** Hands this step's edits and the later steps to move to the timeline editor (the view opens it). Saves nothing. */
  protected shiftLaterDates(shift: StepShift): void {
    const r = this.request();
    const d = this.draft();
    if (r.index == null || !shift.rows.length) return;
    this.clearLater.emit({
      timelineId: r.timeline.id,
      isOfficial: r.isOfficial,
      step: r.index,
      row: { name: d.name, start: d.opens, end: d.closes, startTime: d.opensTime, endTime: d.closesTime },
      clear: [],
      shift,
    });
    this.open.set(false);
  }

  protected doRemove(): void {
    // TODO(api): DELETE the step; its results go back to the previous step.
    this.removeStep.emit();
    this.open.set(false);
  }
}
