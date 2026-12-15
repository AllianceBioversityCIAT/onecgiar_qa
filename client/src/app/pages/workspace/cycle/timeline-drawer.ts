import { DOCUMENT } from '@angular/common';
import { Component, Injector, afterNextRender, computed, effect, inject, input, linkedSignal, model, output, untracked } from '@angular/core';
import { DefaultStep } from '../../../core/api/cycles.models';
import { ApiFieldError } from '../../../core/http/api-envelope';
import { FormField, applyEach, form, required, validate } from '@angular/forms/signals';
import { errorVisible } from '../../../core/forms/field-error';
import { requiredText } from '../../../core/forms/text-validators';
import { HlmInput } from '@spartan/input';
import { QaButtonImports, QaDatePicker, QaDialogImports, QaDrawerImports, QaMultiSelect, QaSelectOption, QaSwitch, QaTimeMask, QaTimePicker, QaTooltipImports, discardGuard } from '../../../ui';
import { DEFAULT_STEP_DATES, PROGRAMS, RESULT_TYPES, STEP_NAMES, Timeline } from './cycle.mock';
import { StepDraftRow, formatNumber, nextOpening, officialRelative, stepOrderErrors, stepRow, stepState } from './cycle.logic';
import { StepDateIssue, boundaryPart, nextAudience, roundsOf, stepDateIssues, toApiDay } from './cycle.mapper';
import { RomeClock } from '../../../core/domain/rome-clock';
import { DEFAULT_CLOSES_TIME, DEFAULT_OPENS_TIME, parseTime, zoneAt } from '../../../core/domain/rome-date';
import { StepDeadline, VIEWER_TIME_ZONE, deadlinesToConfirm, romeMinuteInstant, stepDeadline } from './step-deadline';
import { StepDeadlineNotice } from './step-deadline-notice';
import { StepDeadlineConfirm } from './step-deadline-confirm';
import {
  StepCollision,
  canShift,
  clearRangeLabel,
  clearNextLabel,
  clearableAfter,
  clearedDates,
  clearedNote,
  closingCollision,
  closingShift,
  collisionMessage,
  latestCloseMessage,
  shiftLabel,
  shiftPrompt,
  shiftReachesPast,
  shiftedDates,
  shiftedNote,
} from './step-collision';

/** Edit an existing timeline (official or not) or create a new sub-timeline (timeline null). */
export interface TimelineRequest {
  timeline: Timeline | null;
  /** From the step editor's "Clear … dates": that step's edits, and later steps (0-based) whose dates start empty. */
  handoff?: TimelineHandoff;
}

export interface TimelineHandoff {
  /** 0-based index of the step edited in the step editor. */
  step: number;
  row: Pick<StepDraftRow, 'name' | 'start' | 'end' | 'startTime' | 'endTime'>;
  clear: readonly number[];
  /** From "Move … too": later steps (0-based) moved by the same minutes as this step's closing (MG via Ángel, 11-Dec). */
  shift?: StepShift;
}

/** Later steps moved together with a step's closing: opening and closing by the same minutes, so each keeps its length. */
export interface StepShift {
  rows: readonly number[];
  minutes: number;
}

export interface TimelineSaveEvent {
  /** Null for a new sub-timeline. */
  id: string | null;
  name: string;
  programs: string[];
  types: string[];
  test: boolean;
  runNow: boolean;
  steps: StepDraftRow[];
  /** The admin already agreed to change a step in progress (live data: sent up front). */
  confirmed: boolean;
}

/** What the server answered to the last save (live data): shown on the fields, drawer stays open. */
export interface TimelineSaveFeedback {
  readonly message: string;
  readonly fields: readonly ApiFieldError[];
  readonly needsConfirm?: boolean;
}

/** The API allows 1 to 5 steps (one per audience). */
const MAX_STEPS = 5;
/** QA rounds a timeline can have (server `ROUND_ABOVE_MAX`, contract timeline-sync § 6). */
const MAX_ROUNDS = 2;

interface TimelineDraft {
  name: string;
  programs: readonly string[];
  types: readonly string[];
  steps: StepDraftRow[];
  test: boolean;
  runNow: boolean;
}

/** Mock pickers (design preview without the API); the live view passes the catalogs. */
const PROGRAM_OPTIONS = Object.entries(PROGRAMS).map(([value, name]) => ({ value, label: `${value} ${name}` }));
const TYPE_OPTIONS = RESULT_TYPES.map(([t]) => ({ value: t, label: t }));

/** "Edit official timeline", "Edit timeline" and "New sub-timeline" drawers (steps table, validation). */
/** Step 1 always loads results (the server requires it and its switch is fixed on): the row that ends up first gets the mark. */
function firstLoads(steps: StepDraftRow[]): StepDraftRow[] {
  return steps.length && !steps[0].batch ? [{ ...steps[0], batch: true }, ...steps.slice(1)] : steps;
}

/**
 * A server refusal on a step's date (`steps[i].opensAt` / `.closesAt`), told like the live checks: the step, the
 * field, why and what to do. Codes from `ApiFieldError.code`; any other field or code keeps the server's text.
 */
function serverRowMessage(f: ApiFieldError, i: number): string {
  const side = /\.(opens|closes)/.exec(f.field)?.[1];
  if (!side) return f.message;
  const n = i + 1;
  const which = side === 'opens' ? 'opening' : 'closing';
  switch (f.code) {
    case 'BEFORE_TODAY':
      return `Step ${n} can't ${side === 'opens' ? 'open' : 'close'} in the past. Choose ${side === 'opens' ? 'an opening' : 'a closing'} date and time from now on (Rome time).`;
    case 'CLOSES_BEFORE_OPENS':
      return `Step ${n} must close after it opens. Choose a later closing date or time.`;
    case 'OVERLAPS_PREVIOUS_STEP':
      return `Step ${n} must open after step ${i} closes. Choose a later opening date or time.`;
    case 'DST_HOUR':
      return `Step ${n} ${which} time falls in the hour Rome changes its clocks (02:00 to 02:59 on that day), so it doesn't exist or happens twice. Choose a time outside that hour.`;
    case 'LOCKED':
      return `Step ${n} ${which} can't change any more because the step has already started. Set it back to its saved value.`;
    case 'REQUIRED':
      return `Step ${n} ${which} date and time are missing. Every step needs both to save.`;
    case 'INVALID':
    case 'INVALID_TYPE':
      return `Step ${n} ${which} isn't a real date and time. Use a date like 06 Jul 2026 and a 24-hour time.`;
    default:
      return f.message;
  }
}

@Component({
  selector: 'qa-cycle-timeline-drawer',
  imports: [FormField, QaButtonImports, HlmInput, QaDatePicker, QaDialogImports, QaDrawerImports, QaSwitch, QaTimeMask, QaTimePicker, QaTooltipImports, QaMultiSelect, StepDeadlineNotice, StepDeadlineConfirm],
  template: `
    <qa-drawer [(open)]="open" [closeGuard]="discard.guard" [title]="title()" [subtitle]="subtitle()" width="880px">
      @if (open()) {
        @let d = draft();
        @if (feedbackMessage(); as message) {
          <div role="alert" class="rounded-lg bg-(--danger-bg) px-3 py-2 text-(length:--fs-13) leading-[1.5] text-(--danger)">{{ message }}</div>
        }
        @if (!isOfficialEdit()) {
          <!-- "Batch" section: name, then programs and result types side by side, as the other panels (Juanpa, 2026-11-25). -->
          <section class="flex flex-col gap-4" aria-labelledby="cycle-tl-sec-batch">
          <h3 id="cycle-tl-sec-batch" class="m-0 text-(length:--fs-14) font-semibold text-(--text)">Batch</h3>
          <div class="flex flex-col items-stretch gap-[6px]">
            <div class="flex items-center gap-1">
              <label for="cycle-tl-name" class="text-(length:--fs-13) font-medium text-(--text-2)">Name</label>
              <span aria-hidden="true" class="text-(length:--fs-13) font-semibold text-(--danger-strong)">*</span>
            </div>
            <input
              hlmInput
              id="cycle-tl-name"
              type="text"
              [formField]="tlForm.name"
              placeholder="September 2026 complementary batch"
              [attr.data-error]="!!nameError()"
              [attr.aria-invalid]="nameError() ? true : null"
              [attr.aria-describedby]="nameError() ? 'cycle-tl-name-err' : null"
              class="h-9 w-full rounded-lg border-(--border) bg-(--field-bg) px-3 py-0 text-(length:--fs-14) text-(--text) shadow-none placeholder:text-(--text-muted) focus-visible:border-(--primary) focus-visible:ring-0 data-[error=true]:border-(--danger) md:text-(length:--fs-14) dark:bg-(--field-bg)"
            />
            @if (nameError()) {
              <span id="cycle-tl-name-err" class="text-(length:--fs-13) text-(--danger)">{{ nameError() }}</span>
            }
          </div>
          @if (scopeSet()) {
            <!-- Step 1 has started: the scope is set, shown as text with the way forward. -->
            <div class="grid grid-cols-2 gap-4 max-sm:grid-cols-1">
            <div class="flex min-w-0 flex-col items-start gap-[6px]">
              <span class="text-(length:--fs-13) font-medium text-(--text-2)">Science programs</span>
              <span class="text-(length:--fs-14) text-(--text)">{{ programsText() }}</span>
            </div>
            <div class="flex min-w-0 flex-col items-start gap-[6px]">
              <span class="text-(length:--fs-13) font-medium text-(--text-2)">Result types</span>
              <span class="text-(length:--fs-14) text-(--text)">{{ d.types.length ? d.types.join(', ') : 'All result types' }}</span>
            </div>
            </div>
            <span class="-mt-2 text-(length:--fs-12) leading-[1.5] font-normal text-pretty text-(--text-muted)">Set when step 1 opened on {{ d.steps[0]?.start }} at {{ d.steps[0]?.startTime }} (Rome time). To cover other programs or result types, create a new complementary batch.</span>
          } @else {
          <div class="grid grid-cols-2 gap-4 max-sm:grid-cols-1">
          <div class="flex min-w-0 flex-col items-stretch gap-[6px]">
            <div class="flex items-center gap-1">
              <label for="cycle-tl-programs" class="text-(length:--fs-13) font-medium text-(--text-2)">Science programs</label>
              @if (!isMain()) {
                <span aria-hidden="true" class="text-(length:--fs-13) font-semibold text-(--danger-strong)">*</span>
                <button type="button" qaTooltip="Only results from these programs enter this timeline. Everyone else stays on the main batch calendar." aria-label="More about Science programs" class="flex size-4 flex-none cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 text-(--text-muted) outline-none hover:text-(--primary) focus-visible:shadow-(--focus-ring)"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 16v-4M12 8h.01" /></svg></button>
              }
            </div>
            <qa-multi-select
              triggerId="cycle-tl-programs"
              class="w-full"
              [value]="d.programs"
              (valueChange)="patch({ programs: $event })"
              [options]="programChoices()"
              label="Science programs"
              [placeholder]="isMain() ? 'All programs' : 'Select programs'"
              [mutedPlaceholder]="!isMain()"
              allText="All programs"
              [invalid]="!!programsError()"
              searchPlaceholder="Search programs"
              appearance="field"
              summaryMax="99"
              panelWidth="300px"
              listMaxHeight="260px"
            />
            @if (programsError()) {
              <span class="text-(length:--fs-13) text-(--danger)">{{ programsError() }}</span>
            }
          </div>
          <div class="flex min-w-0 flex-col items-stretch gap-[6px]">
            <label for="cycle-tl-types" class="text-(length:--fs-13) font-medium text-(--text-2)">Result types</label>
            <qa-multi-select triggerId="cycle-tl-types" class="w-full" [value]="d.types" (valueChange)="patch({ types: $event })" [options]="typeOptions()" label="Result types" placeholder="All result types" searchPlaceholder="Search result types" appearance="field" summaryMax="99" panelWidth="300px" listMaxHeight="260px" />
            @if (serverError('resultTypeKeys'); as m) {
              <span class="text-(length:--fs-13) text-(--danger)">{{ m }}</span>
            }
          </div>
          </div>
          }
          </section>
        }

        <div class="flex flex-col items-stretch gap-[6px] @container" [class]="isOfficialEdit() ? '' : 'border-t border-(--border-soft) pt-5'">
          <!-- Section title with its one line of help under it, as in the Step panel (Juanpa, 2026-11-25). -->
          <div class="mb-1.5 flex flex-col gap-0.5">
            <span id="cycle-tl-steps" class="text-(length:--fs-14) font-semibold text-(--text)">Steps</span>
            <span class="text-(length:--fs-12) leading-[1.5] font-normal text-pretty text-(--text-muted)">Rome time (CET / CEST), 24-hour clock</span>
          </div>
          <!--
            One line per step (table with a sticky header) only from 56rem, where the name column still gets ~240px
            next to the two 232px date + time columns: below that the longest default name ("QA Platform open for
            assessors") was cut. 42-56rem (the 880px drawer on a desktop): the name takes its own line, then Opens,
            Closes and Loads results side by side. Narrow (< 42rem): each step stacks as a card with inline labels.
          -->
          <div class="rounded-lg border border-(--border)">
            <div aria-hidden="true" class="sticky top-0 z-10 hidden min-h-9 grid-cols-[24px_minmax(0,1fr)_232px_232px_44px_22px] items-center gap-3 rounded-t-[8px] border-b border-(--surface-4) bg-(--surface-3) px-[14px] text-(length:--fs-12) font-medium text-(--text-muted) @min-[56rem]:grid">
              <span></span><span>Step name</span><span>Opens@if (live()) {&ngsp;<span class="font-semibold text-(--danger-strong)">*</span>}</span><span>Closes@if (live()) {&ngsp;<span class="font-semibold text-(--danger-strong)">*</span>}</span><span class="text-center">Load</span><span></span>
            </div>
            @for (rf of tlForm.steps; track $index; let i = $index, last = $last) {
              @let row = rf().value();
              <!-- Round label where a round starts, named as on the Cycle card's round band (Juanpa, 2026-11-05). It follows the Loads results switches live. -->
              @if (i === 0 || rounds()[i] !== rounds()[i - 1]) {
                <div class="px-[14px] pt-3 pb-1 text-(length:--fs-12) font-medium text-(--text-muted)">QA round {{ rounds()[i] }}</div>
              }
              <div [class]="last ? '' : 'border-b border-(--surface-4)'">
                @if (confirmRow() === i) {
                  <div class="flex min-h-[52px] flex-wrap items-center gap-2 px-[14px] py-2 @min-[56rem]:py-0">
                    <span class="mr-auto text-(length:--fs-13) text-(--text-2)">Remove step {{ i + 1 }}?</span>
                    <button hlmBtn qaBtn tone="link" size="sm" type="button" (click)="confirmRow.set(null)">Keep it</button>
                    <button hlmBtn qaBtn tone="danger" size="sm" type="button" (click)="removeRow(i)">Remove</button>
                  </div>
                } @else {
                  <div data-testid="cycle-step-row" class="grid grid-cols-[24px_minmax(0,1fr)_minmax(0,1fr)_40px] @min-[42rem]:@max-[56rem]:grid-cols-[24px_minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-[14px] py-3 @min-[56rem]:min-h-[52px] @min-[56rem]:grid-cols-[24px_minmax(0,1fr)_232px_232px_44px_22px] @min-[56rem]:gap-y-0 @min-[56rem]:py-0">
                    <span class="font-(family-name:--qa-mono) text-(length:--fs-12) font-semibold text-(--text-muted)">{{ i + 1 }}</span>
                    <span class="col-span-2 min-w-0 @min-[56rem]:col-span-1">
                      <input hlmInput type="text" [formField]="rf.name" [attr.aria-label]="'Step ' + (i + 1) + ' name'" [title]="row.name" placeholder="QA platform open for assessors" [attr.data-error]="tried() && !row.name.trim()" class="h-10 min-w-0 rounded-lg border-(--border) bg-(--field-bg) px-[10px] py-0 text-(length:--fs-13) text-ellipsis text-(--text) shadow-none placeholder:text-(--text-muted) focus-visible:border-(--primary) focus-visible:ring-0 data-[error=true]:border-(--danger) md:text-(length:--fs-13) @min-[56rem]:h-8 dark:bg-(--field-bg)" />
                    </span>
                    <span class="col-span-2 col-start-2 flex min-w-0 flex-col gap-1 @min-[42rem]:@max-[56rem]:col-span-1 @min-[42rem]:@max-[56rem]:col-start-2 @min-[56rem]:col-span-1 @min-[56rem]:col-start-auto">
                      <span aria-hidden="true" class="text-(length:--fs-12) font-medium text-(--text-muted) @min-[56rem]:hidden">Opens@if (live()) {&ngsp;<span class="font-semibold text-(--danger-strong)">*</span>}</span>
                      @if (i < closedCount() || i === activeIndex()) {
                        <!-- A fixed date says why on hover or focus (Juanpa, 2026-11-25). -->
                        <span class="flex min-h-10 items-center gap-1.5 text-(length:--fs-13) text-(--text-3) tabular-nums @min-[56rem]:min-h-8">{{ row.start }}, {{ row.startTime }}
                          <button type="button" [qaTooltip]="i < closedCount() ? lockedReason(i) : 'This step is open, so its opening date and time cannot change. You can still move its closing date.'" [attr.aria-label]="(i < closedCount() ? 'Why step ' + (i + 1) + ' dates are locked' : 'Why step ' + (i + 1) + ' opening date is fixed')" class="flex size-4 flex-none cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 text-(--text-muted) outline-none hover:text-(--primary) focus-visible:shadow-(--focus-ring)">@if (i < closedCount()) {<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>} @else {<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 16v-4M12 8h.01" /></svg>}</button>
                        </span>
                      } @else {
                      <span class="flex min-w-0 flex-wrap gap-1.5">
                      <span class="relative flex min-w-[min(100%,calc(11ch+2.25rem+12px))] flex-1 font-(family-name:--qa-mono) text-(length:--fs-13)">
                        <input hlmInput type="text" [formField]="rf.start" [attr.aria-label]="'Step ' + (i + 1) + ' opens'" placeholder="Select date" [attr.data-error]="bad(i, 'start')" [attr.aria-invalid]="bad(i, 'start') || null" [attr.aria-describedby]="opensDescribedBy(i, 'start')" class="h-10 w-full min-w-0 rounded-lg border-(--border) bg-(--field-bg) py-0 pr-9 pl-[10px] font-(family-name:--qa-mono) text-(length:--fs-13) text-(--text) tabular-nums shadow-none placeholder:text-(--text-muted) focus-visible:border-(--primary) focus-visible:ring-0 data-[error=true]:border-(--danger) md:text-(length:--fs-13) @min-[56rem]:h-8 dark:bg-(--field-bg)" />
                        <qa-date-picker [value]="rf.start().value()" [openAt]="openingRef(i)" (valueChange)="rf.start().value.set($event)" [label]="'Pick step ' + (i + 1) + ' opening date'" class="absolute top-1/2 right-1 -translate-y-1/2" />
                      </span>
                      <qa-time-picker [value]="rf.startTime().value()" (valueChange)="rf.startTime().value.set($event); tidyTime(i, 'startTime')" [label]="'Step ' + (i + 1) + ' opening time, 24-hour, Rome'">
                        <input hlmInput qaTimeMask type="text" inputmode="numeric" [formField]="rf.startTime" [attr.aria-label]="'Step ' + (i + 1) + ' opening time, 24-hour, Rome'" placeholder="00:00" (blur)="tidyTime(i, 'startTime')" [attr.data-error]="bad(i, 'startTime')" [attr.aria-invalid]="bad(i, 'startTime') || null" [attr.aria-describedby]="opensDescribedBy(i, 'startTime')" class="h-10 w-[calc(5ch+2.25rem+13px)] min-w-[calc(5ch+2.25rem+13px)] rounded-lg border-(--border) bg-(--field-bg) py-0 pr-9 pl-[10px] font-(family-name:--qa-mono) text-(length:--fs-13) text-(--text) tabular-nums shadow-none placeholder:text-(--text-muted) focus-visible:border-(--primary) focus-visible:ring-0 data-[error=true]:border-(--danger) md:text-(length:--fs-13) @min-[56rem]:h-8 dark:bg-(--field-bg)" />
                      </qa-time-picker>
                      </span>
                      }
                    </span>
                    <span class="col-span-2 col-start-2 flex min-w-0 flex-col gap-1 @min-[42rem]:@max-[56rem]:col-span-1 @min-[42rem]:@max-[56rem]:col-start-3 @min-[56rem]:col-span-1 @min-[56rem]:col-start-auto">
                      <span aria-hidden="true" class="text-(length:--fs-12) font-medium text-(--text-muted) @min-[56rem]:hidden">Closes@if (live()) {&ngsp;<span class="font-semibold text-(--danger-strong)">*</span>}</span>
                      @if (i < closedCount()) {
                        <span class="flex min-h-10 items-center gap-1.5 text-(length:--fs-13) text-(--text-3) tabular-nums @min-[56rem]:min-h-8">{{ row.end ? row.end + ', ' + row.endTime : '—' }}
                          <button type="button" [qaTooltip]="lockedReason(i)" [attr.aria-label]="'Why step ' + (i + 1) + ' closing date is locked'" class="flex size-4 flex-none cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 text-(--text-muted) outline-none hover:text-(--primary) focus-visible:shadow-(--focus-ring)"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg></button>
                        </span>
                      } @else {
                      <span class="flex min-w-0 flex-wrap gap-1.5">
                      <span class="relative flex min-w-[min(100%,calc(11ch+2.25rem+12px))] flex-1 font-(family-name:--qa-mono) text-(length:--fs-13)">
                        <input hlmInput type="text" [formField]="rf.end" [attr.aria-label]="'Step ' + (i + 1) + ' closes'" (blur)="fillNextOpening(i)" [placeholder]="last && !live() ? 'Optional' : 'Select date'" [attr.data-error]="bad(i, 'end')" [attr.aria-invalid]="bad(i, 'end') || null" [aria-describedby]="closesDescribedBy(i, 'end')" class="h-10 w-full min-w-0 rounded-lg border-(--border) bg-(--field-bg) py-0 pr-9 pl-[10px] font-(family-name:--qa-mono) text-(length:--fs-13) text-(--text) tabular-nums shadow-none placeholder:text-(--text-muted) focus-visible:border-(--primary) focus-visible:ring-0 data-[error=true]:border-(--danger) md:text-(length:--fs-13) @min-[56rem]:h-8 dark:bg-(--field-bg)" />
                        <qa-date-picker [value]="rf.end().value()" [openAt]="row.start" (valueChange)="rf.end().value.set($event); fillNextOpening(i)" [label]="'Pick step ' + (i + 1) + ' closing date'" class="absolute top-1/2 right-1 -translate-y-1/2" />
                      </span>
                      <qa-time-picker [value]="rf.endTime().value()" (valueChange)="rf.endTime().value.set($event); tidyTime(i, 'endTime')" [label]="'Step ' + (i + 1) + ' closing time, 24-hour, Rome'">
                        <input hlmInput qaTimeMask type="text" inputmode="numeric" [formField]="rf.endTime" [attr.aria-label]="'Step ' + (i + 1) + ' closing time, 24-hour, Rome'" placeholder="23:59" (blur)="tidyTime(i, 'endTime')" [attr.data-error]="bad(i, 'endTime')" [attr.aria-invalid]="bad(i, 'endTime') || null" [aria-describedby]="closesDescribedBy(i, 'endTime')" class="h-10 w-[calc(5ch+2.25rem+13px)] min-w-[calc(5ch+2.25rem+13px)] rounded-lg border-(--border) bg-(--field-bg) py-0 pr-9 pl-[10px] font-(family-name:--qa-mono) text-(length:--fs-13) text-(--text) tabular-nums shadow-none placeholder:text-(--text-muted) focus-visible:border-(--primary) focus-visible:ring-0 data-[error=true]:border-(--danger) md:text-(length:--fs-13) @min-[56rem]:h-8 dark:bg-(--field-bg)" />
                      </qa-time-picker>
                      </span>
                      }
                    </span>
                    <span class="col-span-3 col-start-2 flex min-h-10 items-center justify-between gap-3 @min-[42rem]:@max-[56rem]:col-span-1 @min-[42rem]:@max-[56rem]:col-start-4 @min-[42rem]:@max-[56rem]:min-h-0 @min-[42rem]:@max-[56rem]:flex-col @min-[42rem]:@max-[56rem]:items-start @min-[42rem]:@max-[56rem]:justify-start @min-[42rem]:@max-[56rem]:gap-1 @min-[56rem]:col-span-1 @min-[56rem]:col-start-auto @min-[56rem]:min-h-0 @min-[56rem]:justify-center">
                      <span aria-hidden="true" class="text-(length:--fs-13) font-medium text-(--text-2) @min-[42rem]:@max-[56rem]:text-(length:--fs-12) @min-[42rem]:@max-[56rem]:text-(--text-muted) @min-[56rem]:hidden">Loads results</span>
                      @if (i === 0 || i < closedCount() || fixedSteps()) {
                        <span class="text-(length:--fs-13) text-(--text-3)">{{ i === 0 || row.batch ? 'Yes' : 'No' }}</span>
                      } @else {
                        <qa-switch [checked]="row.batch" (checkedChange)="patchRow(i, { batch: $event })" [aria-label]="'Step ' + (i + 1) + ' loads results'" />
                      }
                    </span>
                    <span class="col-start-4 row-start-1 flex justify-end @min-[56rem]:col-start-auto @min-[56rem]:row-start-auto @min-[56rem]:block">
                      @if (i >= closedCount() && !fixedSteps()) {
                      <button type="button" (click)="confirmRow.set(i)" [attr.aria-label]="'Remove step ' + (i + 1)" class="flex size-10 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent p-0 text-(--text-3) outline-none hover:text-(--danger) focus-visible:shadow-(--focus-ring) @min-[56rem]:size-[22px]"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12" /></svg></button>
                      }
                    </span>
                  </div>
                  @if (rowErrors(i); as errors) {
                    @if (errors.length) {
                      <!-- One notice per row, under the step name (Yeck with the QA Lead, 01-dec): the cause and what to do. -->
                      <div class="pr-[14px] pb-3 pl-[50px] @min-[56rem]:pt-1">
                        <div role="alert" [id]="rowErrorId(i)" data-testid="cycle-step-row-error" class="flex items-start gap-2 rounded-lg border border-(--danger)/30 bg-(--danger-bg) px-3 py-2 text-(length:--fs-13) leading-[1.5] font-medium text-pretty text-(--danger-strong)">
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="mt-0.5 flex-none"><circle cx="12" cy="12" r="10" /><path d="M12 8v4M12 16h.01" /></svg>
                          <div class="flex min-w-0 flex-col gap-1">
                          @if (errors.length === 1) {
                            <p class="m-0 min-w-0">{{ errors[0] }}</p>
                          } @else {
                            <ul class="m-0 flex min-w-0 list-disc flex-col gap-1 pl-4">
                              @for (m of errors; track m) {
                                <li>{{ m }}</li>
                              }
                            </ul>
                          }
                          <!-- A closing that runs into the next step (Ángel, 11-Dec): the latest valid closing, and clearing the
                               later dates for re-entry (never a step that already opened). Nothing is saved until Save. -->
                          @if (collisionAt(i); as c) {
                            @let range = clearRangeAt(i);
                            <p class="m-0 font-normal text-(--text-2) tabular-nums">{{ latestText(c) }}</p>
                            @if (range.length) {
                              <div class="mt-1 flex flex-wrap gap-2">
                                @if (shiftAt(i); as sh) {
                                  <button hlmBtn qaBtn tone="secondary" size="sm" type="button" data-testid="cycle-tl-shift" (click)="shiftRows(i)">{{ shiftText(sh) }}</button>
                                }
                                <button hlmBtn qaBtn tone="secondary" size="sm" type="button" (click)="clearRows(range.slice(0, 1))">{{ clearNextText(range) }}</button>
                                @if (range.length > 1) {
                                  <button hlmBtn qaBtn tone="secondary" size="sm" type="button" (click)="clearRows(range)">{{ clearAllText(range) }}</button>
                                }
                              </div>
                            } @else {
                              <p class="m-0 font-normal text-(--text-2)">{{ nextOpenedText(c) }}</p>
                            }
                          }
                          </div>
                        </div>
                      </div>
                    } @else if (deadlines()[i]; as dl) {
                      <div class="pr-[14px] pb-3 pl-[50px] @min-[56rem]:pt-1">
                        <qa-cycle-step-deadline-notice [deadline]="dl" compact [noticeId]="deadlineId(i)" />
                      </div>
                    }
                  }
                  @if (!collisionAt(i)) {
                    @if (shiftAt(i); as sh) {
                      <!-- A closing moved (MG via Ángel, 11-Dec): offer to move the later steps the same, keeping their lengths. -->
                      <div class="pr-[14px] pb-3 pl-[50px] @min-[56rem]:pt-1">
                        <div data-testid="cycle-tl-shift-offer" class="flex flex-col gap-2 rounded-lg border border-(--border-soft) bg-(--surface-3) px-3 py-2 text-(length:--fs-13) leading-[1.5] text-pretty text-(--text-2) @min-[42rem]:flex-row @min-[42rem]:items-center @min-[42rem]:justify-between">
                          <p class="m-0 min-w-0">{{ shiftPromptText(i, sh) }}</p>
                          <button hlmBtn qaBtn tone="secondary" size="sm" type="button" data-testid="cycle-tl-shift" class="flex-none self-start @min-[42rem]:self-auto" (click)="shiftRows(i)">{{ shiftText(sh) }}</button>
                        </div>
                      </div>
                    }
                  }
                  @if (shiftedNoteAt(i); as note) {
                    <div class="pr-[14px] pb-3 pl-[50px] @min-[56rem]:pt-1">
                      <p role="status" data-testid="cycle-tl-shifted" class="m-0 flex items-center gap-2 text-(length:--fs-13) leading-[1.5] text-pretty text-(--text-2)">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="flex-none text-(--text-3)"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
                        {{ note }}
                      </p>
                    </div>
                  }
                  @if (clearedNoteAt(i); as note) {
                    <div class="pr-[14px] pb-3 pl-[50px] @min-[56rem]:pt-1">
                      <p role="status" data-testid="cycle-tl-cleared" class="m-0 flex items-center gap-2 text-(length:--fs-13) leading-[1.5] text-pretty text-(--text-2)">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="flex-none text-(--text-3)"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></svg>
                        {{ note }}
                      </p>
                    </div>
                  }
                }
              </div>
            } @empty {
              <p class="m-0 px-[14px] py-4 text-(length:--fs-13) text-pretty text-(--text-3)">No steps yet. Add the first step, or start from the main batch.</p>
            }
            <div class="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-1 border-t border-(--surface-4) px-[6px] py-1 @min-[56rem]:py-0">
              @if (!fixedSteps() && d.steps.length < maxSteps()) {
                <button hlmBtn qaBtn tone="link" size="sm" type="button" (click)="addRow()">Add step</button>
              } @else if (fixedSteps()) {
                <span class="px-2 text-(length:--fs-13) text-(--text-4)">Steps can't be added, removed or reordered once a timeline exists.</span>
              }
              @if (!closedCount() && !fixedSteps() && official()) {
                <button hlmBtn qaBtn tone="link" size="sm" type="button" (click)="resetRows()">Reset to main batch</button>
              }
            </div>
          </div>
          @if (stepsError()) {
            <span role="alert" class="text-(length:--fs-13) text-(--danger)">{{ stepsError() }}</span>
          }
          <span class="text-(length:--fs-12) leading-[1.5] font-normal text-pretty text-(--text-muted)">Loading is manual: use Load results when the step opens. Mark the steps where you will load results; step 1 always does, and each later one starts the next QA round.</span>
          <!-- F-060: what a closing time means, before anyone saves one. -->
          <span class="text-(length:--fs-12) leading-[1.5] font-normal text-pretty text-(--text-muted)">A step closes on its own when its closing time passes: its finished results go to Reporting and its dates can no longer be moved.@if (closedCount()) {&ngsp;Closed steps are locked for that reason; their dates stay as the record of the cycle.}</span>
        </div>

        @if (!isOfficialEdit() && !live()) {
          <div class="flex min-h-[52px] items-center gap-4">
            <div class="flex min-w-0 flex-1 flex-col gap-[2px]">
              <span id="cycle-tl-test" class="text-(length:--fs-14) font-medium text-(--text-2)">Test timeline</span>
              <span class="text-(length:--fs-13) font-normal text-pretty text-(--text-4)">Nobody is notified and you can clear the results afterwards. Use it to rehearse before the reporting peak.</span>
            </div>
            <qa-switch [checked]="d.test" (checkedChange)="patch({ test: $event })" aria-labelledby="cycle-tl-test" />
          </div>
        }
        @if (isNew() && !live()) {
          <!-- On/off = the shared switch, same row as "Test timeline" (client/CLAUDE.md § Form controls). -->
          <div class="flex items-start gap-4 rounded-lg bg-(--surface-3) p-[14px]">
            <div class="flex min-w-0 flex-1 flex-col gap-[2px]">
              <span id="cycle-tl-run-now" class="text-(length:--fs-14) font-medium text-(--text-2)">Load results into step 1 now</span>
              <span id="cycle-tl-run-now-hint" class="text-(length:--fs-13) font-normal text-(--text-3)">Pulls in matching submitted results as soon as the timeline is created.</span>
            </div>
            <qa-switch [checked]="d.runNow" (checkedChange)="patch({ runNow: $event })" aria-labelledby="cycle-tl-run-now" aria-describedby="cycle-tl-run-now-hint" class="mt-[2px]" />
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
        } @else {
          <button hlmBtn qaBtn tone="secondary" type="button" (click)="discard.requestClose()">Cancel</button>
          <button hlmBtn qaBtn tone="primary" type="button" (click)="save()" [loading]="saving()">{{ saving() ? 'Saving…' : isNew() ? (creatingOfficial() ? 'Create main batch' : 'Create complementary batch') : 'Save changes' }}</button>
        }
      </div>
    </qa-drawer>

    <qa-cycle-step-deadline-confirm [(open)]="askDeadline" [deadlines]="deadlineAsks()" [saving]="saving()" [note]="activeChanged() ? activeNote() : ''" (confirm)="confirmDeadline()" />

    <qa-dialog [(open)]="confirmActive" title="Change a step in progress?" width="480px">
      <p class="m-0 text-(length:--fs-14) leading-[1.55] font-normal text-pretty text-(--text-2)">{{ activeNote() }}</p>
      <div qaDialogFooter class="contents">
        <button hlmBtn qaBtn tone="secondary" type="button" (click)="confirmActive.set(false)">Keep editing</button>
        <button hlmBtn qaBtn tone="primary" type="button" (click)="commit(true)">Save changes</button>
      </div>
    </qa-dialog>
  `,
})
export class TimelineDrawer {
  /** "Before now" checks follow the clock while the drawer stays open. */
  private readonly clock = inject(RomeClock);
  private readonly doc = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly timeZone = inject(VIEWER_TIME_ZONE);
  readonly open = model(false);
  readonly request = input.required<TimelineRequest>();
  /** Source of "Reset to official timeline" and of the default step names; null before the cycle has one. */
  readonly official = input.required<Timeline | null>();
  readonly saveTimeline = output<TimelineSaveEvent>();
  /** Live data (API): the drawer stays open until the parent closes it, and the API's rules apply. */
  readonly live = input(false);
  readonly saving = input(false);
  readonly feedback = input<TimelineSaveFeedback | null>(null);
  /** Step proposal of the server (`/timeline-defaults`), used when there is no official timeline yet. */
  readonly defaults = input<readonly DefaultStep[]>([]);
  readonly programOptions = input<readonly QaSelectOption[]>(PROGRAM_OPTIONS);
  readonly typeOptions = input<readonly QaSelectOption[]>(TYPE_OPTIONS);
  /**
   * The catalog plus any selected program it no longer lists (shown as `#<id>`), so that
   * program can still be unticked; otherwise "Clear all" and the list cannot reach it.
   */
  protected readonly programChoices = computed<readonly QaSelectOption[]>(() => {
    const options = this.programOptions();
    const missing = this.draft()
      .programs.filter((c) => !options.some((o) => o.value === c))
      .map((c) => ({ value: c, label: `${c} (not in catalog)` }));
    return missing.length ? [...missing, ...options] : options;
  });

  protected readonly maxSteps = computed(() => (this.live() ? MAX_STEPS : Infinity));
  /** An existing timeline keeps its steps (live data): no add, remove, reorder or load switch (spec S-4). */
  protected readonly fixedSteps = computed(() => this.live() && !this.isNew());
  /** The first timeline of a cycle is the official one (the server decides; this is the front's guess). */
  protected readonly creatingOfficial = computed(() => this.isNew() && this.live() && !this.official());

  protected readonly isNew = computed(() => !this.request().timeline);
  protected readonly isOfficialEdit = computed(() => this.request().timeline?.id === 'official');
  /** Official timelines cover every program, so programs are optional. */
  protected readonly isMain = computed(() => {
    const t = this.request().timeline;
    return (!!t && (t.id === 'official' || t.kind === 'Official timeline')) || this.creatingOfficial();
  });

  /** State of each saved step, in order (empty for a new sub-timeline). */
  private readonly states = computed(() => {
    const t = this.request().timeline;
    return t ? t.steps.map((p) => stepState(p, t)) : [];
  });
  /** Closed steps come first; their rows keep their dates. */
  protected readonly closedCount = computed(() => {
    const i = this.states().findIndex((s) => s.kind !== 'done');
    return i < 0 ? this.states().length : i;
  });
  /** Once step 1 has opened, programs and result types are set. */
  protected readonly scopeSet = computed(() => !this.isOfficialEdit() && !!this.states().length && this.states()[0].kind !== 'future');
  protected readonly programsText = computed(() => {
    const p = this.draft().programs;
    const label = (c: string) => this.programOptions().find((o) => o.value === c)?.label ?? `${c} ${PROGRAMS[c] ?? ''}`.trim();
    return p.length ? p.map(label).join(', ') : 'All programs';
  });
  /** The step running now: saving a change to it asks first (pop-up). */
  protected readonly activeIndex = computed(() => (this.live() ? this.states().findIndex((s) => s.kind === 'active') : -1));
  private readonly runningIndex = computed(() => this.states().findIndex((s) => s.kind === 'active'));
  protected readonly activeNote = computed(() => {
    const i = this.runningIndex();
    const st = this.states()[i];
    const progress = st?.kind === 'active' && st.of ? ` (${formatNumber(st.done)} of ${formatNumber(st.of)} results reviewed so far)` : '';
    return `Step ${i + 1} is running right now${progress}. Your changes apply as soon as you save.`;
  });
  protected readonly activeChanged = computed(() => {
    const i = this.runningIndex();
    const p = this.request().timeline?.steps[i];
    const r = this.draft().steps[i];
    if (!p) return false;
    const saved = stepRow(p);
    const time = (t: string) => parseTime(t) ?? t.trim();
    return (
      !r ||
      r.name.trim() !== p.name ||
      r.start.trim() !== p.start ||
      r.end.trim() !== p.end ||
      time(r.startTime) !== saved.startTime ||
      time(r.endTime) !== saved.endTime ||
      r.batch !== p.batch
    );
  });
  /** Also opens when the server asks (409 TIMELINES_IN_PROGRESS_UNCONFIRMED). */
  protected readonly confirmActive = linkedSignal({
    source: () => ({ request: this.request(), feedback: this.feedback() }),
    computation: ({ feedback }) => !!feedback?.needsConfirm,
  });

  protected readonly title = computed(() =>
    this.isOfficialEdit() ? 'Edit main batch' : this.creatingOfficial() ? 'New main batch' : this.isNew() ? 'New complementary batch' : 'Edit timeline',
  );
  protected readonly subtitle = computed(() =>
    this.isOfficialEdit() || this.creatingOfficial()
      ? 'The main batch of the cycle. Every program follows it unless you add a complementary batch.'
      : this.isMain()
        ? 'Covers the whole cycle for every program.'
        : 'Runs on its own calendar, alongside the main batch.',
  );

  /** The saved timeline, plus the step editor's hand-off when there is one (its step's edits, later dates emptied). */
  protected readonly draft = linkedSignal<TimelineDraft>(() => withHandoff(this.initialDraft(), this.request().handoff));
  /** Round of each step, as the server counts it (step 1 starts round 1, every later "Loads results" step starts the next). */
  protected readonly rounds = computed(() => roundsOf(this.draft().steps));
  /** Esc / overlay / X / Cancel ask before dropping edits (also blocks tab close while open). */
  protected readonly discard = discardGuard(this.open, () => JSON.stringify(this.draft()) !== JSON.stringify(this.initialDraft()));

  private initialDraft(): TimelineDraft {
    const t = this.request().timeline;
    if (t) {
      return {
        name: t.name,
        programs: [...t.programs],
        types: [...t.types],
        steps: t.steps.map(stepRow),
        test: !!t.test,
        runNow: false,
      };
    }
    const off = this.official();
    if (this.live()) {
      // Same steps as the official timeline (or the server's proposal), days left for the admin; times
      // start at the server's own defaults (00:00 / 23:59), so an admin who ignores them changes nothing.
      const blank = { start: '', end: '', startTime: DEFAULT_OPENS_TIME, endTime: DEFAULT_CLOSES_TIME };
      const steps: StepDraftRow[] = off
        ? off.steps.map((p) => ({ name: p.name, ...blank, batch: p.batch, audience: p.audienceKey }))
        : this.defaults().map((p) => ({ name: p.name, ...blank, batch: p.requiresLoad, audience: p.audience }));
      return { name: '', programs: [], types: [], steps, test: false, runNow: false };
    }
    return {
      name: '',
      programs: [],
      types: [],
      steps: DEFAULT_STEP_DATES.map(([start, end], i) => ({
        name: off?.steps[i]?.name ?? STEP_NAMES[i],
        start,
        end,
        startTime: DEFAULT_OPENS_TIME,
        endTime: DEFAULT_CLOSES_TIME,
        batch: i === 0,
      })),
      test: false,
      runNow: true,
    };
  }

  protected readonly tlForm = form(this.draft, (f) => {
    requiredText(f.name, { message: 'Enter a name for the timeline.', when: () => !this.isOfficialEdit() });
    validate(f.programs, ({ value }) =>
      !this.isMain() && !value().length ? { kind: 'required', message: 'Select at least one program.' } : undefined,
    );
    applyEach(f.steps, (s) => {
      requiredText(s.name, { message: 'Enter a name for the step.' });
      // Live data: both dates of every step are required (the API has no open-ended step). `required` underneath
      // makes each input report itself as required, next to the asterisk of its column (UX-15).
      const live = () => this.live();
      const missing = {
        start: 'Opening date is missing. Every step needs one to save, for example 06 Jul 2026.',
        startTime: 'Opening time is missing. Every step needs one to save, for example 09:00.',
        end: 'Closing date is missing. Every step needs one to save, for example 11 Jul 2026.',
        endTime: 'Closing time is missing. Every step needs one to save, for example 17:30.',
      };
      required(s.start, { when: live, message: missing.start });
      required(s.startTime, { when: live, message: missing.startTime });
      required(s.end, { when: live, message: missing.end });
      required(s.endTime, { when: live, message: missing.endTime });
      // Same rule as before; the message says whether the value is missing or not a real date / time.
      const why = (text: string, empty: string, wrong: string) => (text.trim() ? wrong : empty);
      validate(s.start, ({ value }) =>
        this.live() && !toApiDay(value()) ? { kind: 'date', message: why(value(), missing.start, "Opening date isn't a real date. Type it like 06 Jul 2026.") } : undefined,
      );
      validate(s.end, ({ value }) =>
        this.live() && !toApiDay(value()) ? { kind: 'date', message: why(value(), missing.end, "Closing date isn't a real date. Type it like 11 Jul 2026.") } : undefined,
      );
      validate(s.startTime, ({ value }) =>
        this.live() && !parseTime(value())
          ? { kind: 'time', message: why(value(), missing.startTime, "Opening time isn't a real time. Use the 24-hour clock, for example 09:00.") }
          : undefined,
      );
      validate(s.endTime, ({ value }) =>
        this.live() && !parseTime(value())
          ? { kind: 'time', message: why(value(), missing.endTime, "Closing time isn't a real time. Use the 24-hour clock, for example 17:30.") }
          : undefined,
      );
    });
  });

  constructor() {
    // Each opening starts with a clean form (no touched fields from the last timeline).
    effect(() => {
      this.request();
      untracked(() => this.tlForm().reset());
    });
    // A hand-off from the step editor: the admin lands on the first emptied opening.
    effect(() => {
      const h = this.request().handoff;
      const first = h?.clear[0] ?? h?.shift?.rows[0];
      if (this.open() && first != null) untracked(() => this.focusOpening(first));
    });
  }

  protected readonly tried = linkedSignal({ source: this.request, computation: () => false });
  protected readonly confirmRow = linkedSignal<TimelineRequest, number | null>({ source: this.request, computation: () => null });

  protected readonly nameError = computed(
    () => (errorVisible(this.tlForm.name(), this.tried()) ? (this.tlForm.name().errors()[0]?.message ?? '') : '') || this.serverError('name'),
  );
  protected readonly programsError = computed(
    () => (this.tried() ? (this.tlForm.programs().errors()[0]?.message ?? '') : '') || this.serverError('programIds'),
  );

  /** First server message on exactly this field (`name`, `programIds`…). */
  protected serverError(field: string): string {
    if (this.feedbackDraft() !== JSON.stringify(this.draft())) return '';
    return this.feedback()?.fields.find((f) => f.field === field)?.message ?? '';
  }

  /** Date problems of every row, checked as the admin types (live data); the mock keeps its own order rule. */
  private readonly dateIssues = computed((): readonly StepDateIssue[] => {
    const rows = this.draft().steps;
    if (!this.live()) {
      return stepOrderErrors(rows).map((bad, i) =>
        bad ? { start: `Step ${i + 1} must open on a later day than step ${i} closes (${rows[i - 1].end.trim() || rows[i - 1].start}).` } : {},
      );
    }
    return stepDateIssues(rows, { now: this.isNew() ? this.clock.minute() : undefined });
  });

  /** Step `i`'s closing runs into step `i + 1`'s opening (live data; never a closed row). */
  protected readonly collisions = computed((): readonly (StepCollision | null)[] => {
    const rows = this.draft().steps;
    if (!this.live()) return rows.map(() => null);
    const issues = this.dateIssues();
    return rows.map((_, i) => (i < this.closedCount() ? null : closingCollision(rows, i, issues)));
  });
  protected collisionAt(i: number): StepCollision | null {
    return this.collisions()[i] ?? null;
  }
  /** Row `i`'s opening problem is that collision: it is told on row `i - 1` (the closing side), not twice. */
  private toldAbove(i: number): boolean {
    return !!this.dateIssues()[i]?.startOrder && !!this.collisionAt(i - 1);
  }
  /** Steps after `i` that have not opened (0-based): the ones its clear actions may empty. */
  protected clearRangeAt(i: number): number[] {
    const states = this.states();
    const notOpened = this.draft().steps.map((_, k) => k >= this.closedCount() && (states[k]?.kind ?? 'future') === 'future');
    return clearableAfter(i, notOpened);
  }
  protected readonly latestText = latestCloseMessage;
  protected readonly clearNextText = (range: readonly number[]) => clearNextLabel(range[0]);
  protected readonly clearAllText = clearRangeLabel;
  protected nextOpenedText(c: StepCollision): string {
    return `Step ${c.next} already opened, so its dates can't be cleared. Close step ${c.step} by the latest valid closing.`;
  }

  /** Rows emptied by a clear action (or the hand-off), for the "… dates cleared" line until they are filled again. */
  private readonly cleared = linkedSignal<TimelineRequest, readonly number[]>({ source: this.request, computation: (r) => r.handoff?.clear ?? [] });
  protected clearedNoteAt(i: number): string {
    const range = this.cleared();
    if (range[0] !== i) return '';
    const rows = this.draft().steps;
    return range.some((k) => rows[k] && (!rows[k].start.trim() || !rows[k].end.trim())) ? clearedNote(range) : '';
  }

  /** Empties those rows' dates for re-entry (nothing is saved: Save still asks for every date). */
  protected clearRows(range: readonly number[]): void {
    if (!range.length) return;
    this.draft.update((d) => ({ ...d, steps: d.steps.map((s, k) => (range.includes(k) ? clearedDates(s) : s)) }));
    this.autoOpenings.update((m) => new Map([...m].filter(([k]) => !range.includes(k))));
    this.cleared.set(range);
    this.focusOpening(range[0]);
  }

  /**
   * "Move … too" (MG via Ángel, 11-Dec): when a step's closing changes, the later steps that have not opened can move by
   * the same amount, opening and closing together, so each keeps its length. Measured from the closing the later rows
   * were last lined up with (the saved one, or the one of the last move). Nothing is saved until Save.
   */
  private readonly shiftBase = linkedSignal<TimelineRequest, readonly Pick<StepDraftRow, 'end' | 'endTime'>[]>({
    source: this.request,
    computation: () => untracked(() => this.draft().steps.map((r) => ({ end: r.end, endTime: r.endTime }))),
  });
  protected readonly shifts = computed((): readonly (StepShift | null)[] => {
    const rows = this.draft().steps;
    const base = this.shiftBase();
    return rows.map((row, i) => {
      if (i < this.closedCount() || !base[i] || this.dateIssues()[i]?.end) return null;
      const minutes = closingShift(base[i], row);
      if (!minutes) return null;
      const range = this.clearRangeAt(i).filter((k) => canShift(rows[k]));
      if (!range.length || shiftReachesPast(rows, range, minutes, this.clock.minute())) return null;
      return { rows: range, minutes };
    });
  });
  protected shiftAt(i: number): StepShift | null {
    return this.shifts()[i] ?? null;
  }
  protected readonly shiftText = (s: StepShift) => shiftLabel(s.rows, s.minutes);
  protected shiftPromptText(i: number, s: StepShift): string {
    return shiftPrompt(i, s.rows, s.minutes);
  }
  /** The last move, for its "… moved +2 days" line under the step that was changed (until another edit or move). */
  private readonly shifted = linkedSignal<TimelineRequest, { step: number; shift: StepShift } | null>({
    source: this.request,
    computation: (r) => (r.handoff?.shift ? { step: r.handoff.step, shift: r.handoff.shift } : null),
  });
  protected shiftedNoteAt(i: number): string {
    const last = this.shifted();
    return last && last.step === i && !this.shiftAt(i) ? shiftedNote(last.shift.rows, last.shift.minutes) : '';
  }

  /** Moves the later rows with step `i`'s closing; they and step `i` count as lined up again (the button goes away). */
  protected shiftRows(i: number): void {
    const s = this.shiftAt(i);
    if (!s) return;
    this.draft.update((d) => ({ ...d, steps: d.steps.map((r, k) => (s.rows.includes(k) ? shiftedDates(r, s.minutes) : r)) }));
    const rows = this.draft().steps;
    this.shiftBase.update((b) => b.map((x, k) => (k === i || s.rows.includes(k) ? { end: rows[k].end, endTime: rows[k].endTime } : x)));
    this.autoOpenings.update((m) => new Map([...m].filter(([k]) => !s.rows.includes(k))));
    this.shifted.set({ step: i, shift: s });
  }

  /** After the render (and the drawer's own first focus), the opening day of row `k`. */
  private focusOpening(k: number): void {
    afterNextRender(
      () => setTimeout(() => this.doc.querySelector<HTMLInputElement>(`input[aria-label="Step ${k + 1} opens"]`)?.focus()),
      { injector: this.injector },
    );
  }

  protected opensDescribedBy(i: number, input: 'start' | 'startTime'): string | null {
    if (!this.bad(i, input)) return null;
    return this.toldAbove(i) ? this.rowErrorId(i - 1) : this.rowErrorId(i);
  }

  protected issue(i: number, key: 'start' | 'end'): string {
    if (i < this.closedCount()) return '';
    return this.dateIssues()[i]?.[key] ?? '';
  }

  /** Outline only the input a row problem points at (the day, the time, or both for an order rule). */
  protected bad(i: number, input: 'start' | 'startTime' | 'end' | 'endTime'): boolean {
    if (this.tried() && (this.tlForm.steps[i]?.[input]().errors().length ?? 0) > 0) return true;
    const side = input.startsWith('start') ? 'start' : 'end';
    if (side === 'end' && this.collisionAt(i)) return true;
    const r = this.draft().steps[i];
    if (!r || !this.issue(i, side)) return false;
    const part = side === 'start' ? boundaryPart(r.start, r.startTime) : boundaryPart(r.end, r.endTime);
    return input.endsWith('Time') ? part !== 'day' : part !== 'time';
  }

  /** Rows as they were when the server answered: its row errors hide as soon as that row is edited. */
  private readonly feedbackRows = linkedSignal({
    source: this.feedback,
    computation: () => untracked(() => this.draft().steps.map((r) => JSON.stringify(r))),
  });
  private readonly feedbackDraft = linkedSignal({ source: this.feedback, computation: () => untracked(() => JSON.stringify(this.draft())) });
  /** The server's general message, only while the form is still as it was sent. */
  protected readonly feedbackMessage = computed(() =>
    this.feedbackDraft() === JSON.stringify(this.draft()) ? (this.feedback()?.message ?? '') : '',
  );

  /**
   * Every problem of the row at once (UX-15: the opening and the closing, not one after the other): its live date
   * problems, else its required dates and times after a save attempt, else the server's (until the row changes).
   */
  protected rowErrorId(i: number): string {
    return `cycle-tl-step-${i + 1}-err`;
  }

  /**
   * When each step closes, on the admin's clock (F-060), against its saved closing moment. Null for a closed row
   * (locked) or while its closing day or time is unreadable.
   */
  protected readonly deadlines = computed((): readonly (StepDeadline | null)[] => {
    const now = romeMinuteInstant(this.clock.minute());
    const saved = this.request().timeline?.steps ?? [];
    return this.draft().steps.map((r, i) => {
      if (now == null || i < this.closedCount()) return null;
      const p = saved[i];
      return stepDeadline({ step: i + 1, day: r.end, time: r.endTime, saved: p ? { day: p.end, time: p.endTime || DEFAULT_CLOSES_TIME } : null }, now, this.timeZone);
    });
  });
  /** Steps whose new closing moment is under a day away (or past): saving asks first. Never an untouched step. */
  protected readonly deadlineAsks = computed(() => deadlinesToConfirm(this.deadlines()));
  /** Closed with the server's answer (feedback), when the drawer closes, or when another timeline opens. */
  protected readonly askDeadline = linkedSignal({
    source: () => ({ request: this.request(), feedback: this.feedback(), open: this.open() }),
    computation: () => false,
  });

  protected deadlineId(i: number): string {
    return `cycle-tl-step-${i + 1}-deadline`;
  }

  /** A closing input points at its row's error, else at its row's closing notice. */
  protected closesDescribedBy(i: number, input: 'end' | 'endTime'): string | null {
    if (this.bad(i, input)) return this.rowErrorId(i);
    return this.deadlines()[i] && !this.rowErrors(i).length ? this.deadlineId(i) : null;
  }

  /** Why a closed row's dates cannot move (F-060). */
  protected lockedReason(i: number): string {
    const r = this.draft().steps[i];
    const day = r ? toApiDay(r.end) : '';
    const time = (r && parseTime(r.endTime)) ?? DEFAULT_CLOSES_TIME;
    const when = day ? ` on ${r.end} at ${time} ${zoneAt(day, time)} (Rome)` : '';
    return `Step ${i + 1} closed${when}. Its finished results went to Reporting then, so its dates can no longer be moved.`;
  }

  protected rowErrors(i: number): readonly string[] {
    const unique = (list: readonly (string | undefined)[]) => [...new Set(list.filter((m): m is string => !!m))];
    const c = this.collisionAt(i);
    const live = unique([this.toldAbove(i) ? '' : this.issue(i, 'start'), this.issue(i, 'end'), c ? collisionMessage(c) : '']);
    if (live.length) return live;
    if (this.tried()) {
      const row = this.tlForm.steps[i];
      const local = row ? unique([row.start, row.startTime, row.end, row.endTime].map((f) => f().errors()[0]?.message)) : [];
      if (local.length) return local;
    }
    if (this.feedbackRows()[i] !== JSON.stringify(this.draft().steps[i])) return [];
    return unique((this.feedback()?.fields ?? []).filter((f) => f.field.startsWith(`steps[${i}]`)).map((f) => serverRowMessage(f, i)));
  }

  /**
   * More "Loads results" steps than the server accepts on create (`ROUND_ABOVE_MAX`): shown as soon as the switch
   * moves. Not on an existing live timeline: its switches are fixed and the edit sends no round, so an older
   * timeline with more rounds can still be renamed or re-dated.
   */
  protected readonly tooManyRounds = computed(() => !this.fixedSteps() && this.rounds().some((r) => r > MAX_ROUNDS));

  /** Whole-list problems: at most 2 QA rounds, step 1 must load results (live data), or the server's `steps` message. */
  protected readonly stepsError = computed(() => {
    const first = this.draft().steps[0];
    if (this.tooManyRounds()) return `A timeline has at most ${MAX_ROUNDS} QA rounds. Turn off "Loads results" on a later step.`;
    if (this.live() && this.tried() && first && !first.batch) return 'Step 1 must load results.';
    return this.serverError('steps');
  });

  protected patch(p: Partial<TimelineDraft>): void {
    this.draft.update((d) => ({ ...d, ...p }));
  }

  protected patchRow(i: number, p: Partial<StepDraftRow>): void {
    this.draft.update((d) => ({ ...d, steps: d.steps.map((s, k) => (k === i ? { ...s, ...p } : s)) }));
  }

  protected addRow(): void {
    this.confirmRow.set(null);
    this.draft.update((d) => {
      if (d.steps.length >= this.maxSteps()) return d;
      const audience = this.live() ? nextAudience(d.steps.flatMap((s) => (s.audience ? [s.audience] : []))) ?? undefined : undefined;
      return { ...d, steps: firstLoads([...d.steps, { name: '', start: '', end: '', startTime: DEFAULT_OPENS_TIME, endTime: DEFAULT_CLOSES_TIME, batch: false, audience }]) };
    });
  }

  /** `9` → `09:00` once the admin leaves the field. */
  protected tidyTime(i: number, key: 'startTime' | 'endTime'): void {
    const typed = this.draft().steps[i]?.[key] ?? '';
    const t = parseTime(typed);
    if (t && t !== typed) this.patchRow(i, { [key]: t });
    if (key === 'endTime') this.fillNextOpening(i);
  }

  /** Openings this drawer filled on its own, by row: they follow the close until the admin edits them. */
  private readonly autoOpenings = linkedSignal<TimelineRequest, ReadonlyMap<number, string>>({ source: this.request, computation: () => new Map() });

  /**
   * A step's close is set → the next step opens the minute after, if its opening is empty or still the one filled
   * here (date first, then time: the opening follows the new time). An opening the admin typed is never touched.
   */
  protected fillNextOpening(i: number): void {
    const row = this.draft().steps[i];
    const next = this.draft().steps[i + 1];
    if (!row || !next || i + 1 < this.closedCount() || i + 1 === this.activeIndex()) return;
    const ours = this.autoOpenings().get(i + 1) === `${next.start} ${next.startTime}`;
    if (next.start.trim() && !ours) return;
    const at = nextOpening(row.end, row.endTime);
    if (!at) return;
    this.patchRow(i + 1, at);
    this.autoOpenings.update((m) => new Map(m).set(i + 1, `${at.start} ${at.startTime}`));
  }

  /** Where a step's opening calendar starts when empty: the previous step's closing day (its opening if it has none). */
  protected openingRef(i: number): string {
    const prev = this.draft().steps[i - 1];
    return prev ? prev.end.trim() || prev.start : '';
  }

  protected removeRow(i: number): void {
    this.confirmRow.set(null);
    this.draft.update((d) => ({ ...d, steps: firstLoads(d.steps.filter((_, k) => k !== i)) }));
    // The later rows move up one place: their "lined up with" closings move with them (only new or mock timelines
    // can remove rows; a new live one starts without dates, so nothing is offered there anyway).
    this.shiftBase.update((b) => b.filter((_, k) => k !== i));
  }

  protected resetRows(): void {
    this.confirmRow.set(null);
    const official = this.official();
    if (!official) return;
    this.draft.update((d) => ({ ...d, steps: officialRelative(d.steps[0]?.start ?? '', official) }));
    // Fresh rows from the main batch are lined up already: nothing to offer to move.
    this.shiftBase.set(this.draft().steps.map((r) => ({ end: r.end, endTime: r.endTime })));
  }

  protected save(): void {
    this.tried.set(true);
    if (this.tlForm().invalid() || this.draft().steps.some((_, i) => this.issue(i, 'start') || this.issue(i, 'end'))) return;
    if (this.live() && this.draft().steps[0] && !this.draft().steps[0].batch) return;
    if (this.tooManyRounds()) return;
    if (this.deadlineAsks().length) {
      this.askDeadline.set(true);
      return;
    }
    if (this.activeChanged()) {
      this.confirmActive.set(true);
      return;
    }
    this.commit();
  }

  /** "Save this closing time": the dialog keeps spinning until the drawer's save answers (`askDeadline` resets). */
  protected confirmDeadline(): void {
    this.commit(this.activeChanged());
  }

  protected commit(confirmed = false): void {
    this.confirmActive.set(false);
    const d = this.draft();
    // TODO(api): PUT the timeline (or POST a new sub-timeline).
    this.saveTimeline.emit({
      id: this.request().timeline?.id ?? null,
      name: d.name.trim(),
      programs: [...d.programs],
      types: [...d.types],
      test: d.test,
      runNow: d.runNow,
      steps: d.steps
        .filter((s) => s.start.trim())
        .map((s) => ({
          name: s.name.trim(),
          start: s.start.trim(),
          end: s.end.trim(),
          startTime: parseTime(s.startTime) ?? s.startTime.trim(),
          endTime: parseTime(s.endTime) ?? s.endTime.trim(),
          batch: s.batch,
          audience: s.audience,
        })),
      confirmed,
    });
    // Live data: the parent closes the drawer once the server saved it.
    if (!this.live()) this.open.set(false);
  }
}

/** The step editor's hand-off on top of the saved timeline: its step's edits in place, the later rows emptied. */
function withHandoff(draft: TimelineDraft, handoff: TimelineHandoff | undefined): TimelineDraft {
  if (!handoff) return draft;
  const shift = handoff.shift;
  return {
    ...draft,
    steps: draft.steps.map((s, k) =>
      k === handoff.step
        ? { ...s, ...handoff.row }
        : handoff.clear.includes(k)
          ? clearedDates(s)
          : shift?.rows.includes(k)
            ? shiftedDates(s, shift.minutes)
            : s,
    ),
  };
}
