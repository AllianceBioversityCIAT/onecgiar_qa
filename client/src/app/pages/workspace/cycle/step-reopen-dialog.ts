import { Component, DestroyRef, Injector, afterNextRender, computed, effect, inject, input, model, output, signal, untracked } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { firstValueFrom } from 'rxjs';
import { HlmInput } from '@spartan/input';
import { CyclesApi } from '../../../core/api/cycles-api';
import { CYCLE_ERROR, ReopenLatest, ReopenOutcome, ReopenPreview, ReopenStepOneBody, Timeline as ApiTimeline } from '../../../core/api/cycles.models';
import { RomeClock } from '../../../core/domain/rome-clock';
import { DEFAULT_CLOSES_TIME, DEFAULT_OPENS_TIME, formatDay, formatMoment, parseTime, romeInstantLabel, splitMoment, zoneAt } from '../../../core/domain/rome-date';
import { ApiFieldError, toApiError } from '../../../core/http/api-envelope';
import { Toasts } from '../../../core/http/toasts';
import { newId } from '../../../core/http/unsent-queue';
import { QaButtonImports, QaDatePicker, QaDialogImports, QaLoadingImports, QaTimeMask, QaTimePicker } from '../../../ui';
import { boundaryPart, serverRowMessage, stepDateIssues, toApiDay, toApiMoment } from './cycle.mapper';
import { Timeline } from './cycle.mock';
import {
  REOPEN_POLL_MAX_MS,
  REOPEN_POLL_MS,
  dayAfter,
  notRelockedReason,
  previewLines,
  relockStatus,
  reopenErrorMessage,
  reopenReasonText,
  rereadAfter,
  retrySameKey,
  summaryLines,
} from './step-reopen.logic';
import { StepReopenSkeleton } from './step-reopen-skeleton';

type PreviewState =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly preview: ReopenPreview }
  | { readonly status: 'error'; readonly message: string };

type Field = 'closes' | 'step2';

interface ServerIssues {
  readonly closes?: string;
  readonly step2?: string;
  /** The dates they were about: hidden as soon as the admin changes them. */
  readonly draft: string;
}

/**
 * @akili-spec changes/reopen-step-one (T-9; design § 8; FR-1, FR-2, FR-8)
 * "Reopen step 1" of a closed step 1 (Cycle step editor, Admin only). An `alertdialog` with three moments:
 * 1. the new closing of step 1 and, only when it runs into step 2, step 2's new opening (the day after);
 * 2. the preview (FR-2), read again every time the dialog opens; nothing is saved before "Reopen step 1";
 * 3. after the save, the counts the server answered and the re-locks, `reopens/latest` read every 30 s while
 *    some are pending (15 min at most, NFR-2); closing the dialog stops it.
 * `mode="summary"` opens straight on the latest reopen (the step editor's "View reopen summary", FR-8).
 */
@Component({
  selector: 'qa-cycle-step-reopen-dialog',
  imports: [HlmInput, QaButtonImports, QaDatePicker, QaDialogImports, QaLoadingImports, QaTimeMask, QaTimePicker, StepReopenSkeleton],
  templateUrl: './step-reopen-dialog.html',
})
export class StepReopenDialog {
  private readonly api = inject(CyclesApi);
  private readonly toasts = inject(Toasts);
  private readonly clock = inject(RomeClock);
  private readonly injector = inject(Injector);
  private readonly doc = inject(DOCUMENT);

  readonly open = model(false);
  /** The timeline whose step 1 is reopened (view model: Rome days "06 Jul 2026" and `HH:mm`). */
  readonly timeline = input.required<Timeline>();
  readonly mode = input<'reopen' | 'summary'>('reopen');
  /** Saved: the whole timeline the server answered (the view replaces its card). */
  readonly reopened = output<ApiTimeline>();
  /** The timeline changed under the admin (a refusal, a reload): the view reads it again. */
  readonly changed = output<void>();

  protected readonly phase = signal<'form' | 'summary'>('form');
  protected readonly previewState = signal<PreviewState>({ status: 'loading' });
  protected readonly closesDay = signal('');
  protected readonly closesTime = signal(DEFAULT_CLOSES_TIME);
  /** Step 2's opening as the admin typed it; null = follow the suggestion (the day after the new closing). */
  private readonly step2Typed = signal<{ readonly day: string; readonly time: string } | null>(null);
  private readonly touched = signal<ReadonlySet<Field>>(new Set());
  private readonly tried = signal(false);
  protected readonly saving = signal(false);
  protected readonly saveError = signal<{ readonly message: string; readonly stale: boolean } | null>(null);
  private readonly serverIssues = signal<ServerIssues | null>(null);
  protected readonly outcome = signal<ReopenOutcome | null>(null);
  protected readonly latest = signal<ReopenLatest | null>(null);
  /** The summary read `latest` at least once (null = nothing to show). */
  protected readonly latestRead = signal(false);
  protected readonly latestFailed = signal(false);
  protected readonly timedOut = signal(false);

  /** Server id of the timeline, fixed when the dialog opens (a refreshed timeline input never retargets a save). */
  private apiId: number | null = null;
  /** +1 on every open: an answer for an earlier opening is told as a toast, never shown in this one. */
  private openGen = 0;
  private previewGen = 0;
  private pollGen = 0;
  private pollTimer: ReturnType<typeof setTimeout> | null = null;
  private pollUntil = 0;
  /** The key of the last reopen and the body it was for: reused only to retry that same body. */
  private pending: { readonly signature: string; readonly key: string } | null = null;

  constructor() {
    effect(() => {
      const open = this.open();
      untracked(() => (open ? this.start() : this.stop()));
    });
    inject(DestroyRef).onDestroy(() => this.stop());
  }

  // ---- Steps of the timeline ----
  protected readonly stepOne = computed(() => this.timeline().steps[0] ?? null);
  protected readonly stepTwo = computed(() => this.timeline().steps[1] ?? null);
  protected readonly closedText = computed(() => {
    const s = this.stepOne();
    return s?.end ? `${s.end}, ${s.endTime || DEFAULT_CLOSES_TIME}` : '';
  });
  /** Step 2 already open (T-12): the reopen sends it back to Upcoming, so its new opening is always sent. */
  protected readonly step2Running = computed(() => this.stepTwo()?.state === 'in_progress');
  protected readonly step2OpensText = computed(() => {
    const s = this.stepTwo();
    return s ? `${s.start}, ${s.startTime || DEFAULT_OPENS_TIME}` : '';
  });

  // ---- Dates ----
  private readonly closesMoment = computed(() => toApiMoment(this.closesDay(), this.closesTime()));
  /** The new closing runs into step 2's opening (on or after it): step 2 has to move too (FR-1). */
  protected readonly step2Needed = computed(() => {
    const s = this.stepTwo();
    const closes = this.closesMoment();
    const opens = s ? toApiMoment(s.start, s.startTime || DEFAULT_OPENS_TIME) : '';
    return !!closes && !!opens && closes >= opens;
  });
  protected readonly step2Suggested = computed(() => this.step2Typed() == null);
  protected readonly step2 = computed(
    () => this.step2Typed() ?? { day: dayAfter(this.closesDay()), time: this.stepTwo()?.startTime || DEFAULT_OPENS_TIME },
  );

  /** The rules the server applies, checked as the admin types (same wording as the step editor). */
  private readonly issues = computed((): { closes?: string; step2?: string } => {
    const s1 = this.stepOne();
    const s2 = this.stepTwo();
    if (!s1) return {};
    const out: { closes?: string; step2?: string } = {};
    const day = this.closesDay();
    const time = this.closesTime();
    if (!day.trim()) out.closes = 'Enter the new closing date, for example 18 Dec 2026.';
    else if (!time.trim()) out.closes = 'Enter the new closing time, for example 23:59.';
    const moving = !!s2 && this.step2Needed();
    const rows = [
      { start: s1.start, startTime: s1.startTime || DEFAULT_OPENS_TIME, end: day, endTime: time },
      ...(moving && s2 ? [{ start: this.step2().day, startTime: this.step2().time, end: s2.end, endTime: s2.endTime || DEFAULT_CLOSES_TIME }] : []),
    ];
    const found = stepDateIssues(rows);
    out.closes ??= found[0]?.end;
    const closes = this.closesMoment();
    const now = this.clock.minute();
    const at = splitMoment(now);
    if (!out.closes && closes && at && closes < now) {
      out.closes = `Step 1 can't close in the past. It is ${at.time} in Rome now (${formatDay(at.day)}): choose a later closing.`;
    }
    if (moving && s2) {
      if (!this.step2().day.trim()) out.step2 = "Enter step 2's new opening date, for example 19 Dec 2026.";
      out.step2 ??= found[1]?.start;
      if (!out.step2 && found[1]?.end) {
        out.step2 = `Step 2 closes on ${s2.end}, ${s2.endTime || DEFAULT_CLOSES_TIME}: choose an opening before then, or first move step 2's closing in the timeline editor.`;
      }
    }
    return out;
  });

  private readonly draftKey = computed(() => JSON.stringify([this.closesDay(), this.closesTime(), this.step2Needed() ? this.step2() : null]));

  private fieldError(field: Field): string {
    const server = this.serverIssues();
    if (server && server.draft === this.draftKey() && server[field]) return server[field] ?? '';
    const own = this.issues()[field];
    if (!own) return '';
    // A missing value waits for the confirm; a wrong one shows once the field was left.
    const typed = field === 'closes' ? !!this.closesDay().trim() : true;
    return this.tried() || (this.touched().has(field) && typed) ? own : '';
  }

  protected readonly closesError = computed(() => this.fieldError('closes'));
  protected readonly step2Error = computed(() => (this.step2Needed() ? this.fieldError('step2') : ''));
  protected readonly closesBad = computed(() => partsOf(this.closesError(), this.closesDay(), this.closesTime()));
  protected readonly step2Bad = computed(() => partsOf(this.step2Error(), this.step2().day, this.step2().time));

  protected readonly zoneText = computed(() => {
    const day = toApiDay(this.closesDay());
    const time = parseTime(this.closesTime());
    return day && time ? zoneAt(day, time) : 'CET / CEST';
  });

  // ---- Preview ----
  protected readonly preview = computed(() => {
    const s = this.previewState();
    return s.status === 'ready' ? s.preview : null;
  });
  protected readonly previewError = computed(() => {
    const s = this.previewState();
    return s.status === 'error' ? s.message : '';
  });
  protected readonly notEligible = computed(() => {
    const p = this.preview();
    return !!p && !p.eligible;
  });
  protected readonly reasonText = computed(() => reopenReasonText(this.preview()?.reason));
  protected readonly lines = computed(() => {
    const p = this.preview();
    return p ? previewLines(p.counts) : [];
  });
  /** Off while a date error is in view: the client's until the date is fixed, the server's until the field is edited. */
  protected readonly canConfirm = computed(() => !!this.preview()?.eligible && !this.saving() && !this.closesError() && !this.step2Error());

  // ---- Summary ----
  protected readonly title = computed(() => (this.phase() === 'summary' ? 'Step 1 reopened' : 'Reopen step 1'));
  private readonly summaryCounts = computed(() => this.outcome()?.counts ?? this.latest()?.counts ?? null);
  protected readonly summary = computed(() => {
    const c = this.summaryCounts();
    return c ? summaryLines(c) : [];
  });
  protected readonly openUntil = computed(() => {
    const closes = this.outcome()?.timeline.steps?.find((s) => s.position === 1)?.closesAt;
    if (closes) return formatMoment(closes);
    const moment = toApiMoment(this.closesDay(), this.closesTime());
    return moment ? formatMoment(moment) : '';
  });
  protected readonly reopenedAt = computed(() => {
    const l = this.latest();
    return l ? (romeInstantLabel(l.createdAt) ?? '') : '';
  });
  protected readonly relock = computed(() => {
    const queued = this.latest()?.counts.relockQueued ?? this.outcome()?.counts.relockQueued ?? 0;
    return relockStatus(queued, this.latest(), { timedOut: this.timedOut() });
  });
  protected readonly notRelocked = computed(() => (this.latest()?.notRelocked ?? []).map((r) => ({ resultCode: r.resultCode, reason: notRelockedReason(r.reason) })));
  protected readonly polling = computed(() => this.relock().tone === 'waiting');

  // ---- Lifecycle ----
  private start(): void {
    this.openGen++;
    this.stopPolling();
    this.apiId = this.timeline().apiId ?? null;
    this.closesDay.set('');
    this.closesTime.set(DEFAULT_CLOSES_TIME);
    this.step2Typed.set(null);
    this.touched.set(new Set());
    this.tried.set(false);
    this.saveError.set(null);
    this.serverIssues.set(null);
    this.outcome.set(null);
    this.latest.set(null);
    this.latestRead.set(false);
    this.latestFailed.set(false);
    this.timedOut.set(false);
    this.pending = null;
    if (this.mode() === 'summary') {
      this.phase.set('summary');
      if (this.apiId != null) this.startPolling(this.apiId);
    } else {
      this.phase.set('form');
      void this.readPreview();
    }
  }

  private stop(): void {
    this.stopPolling();
    this.previewGen++;
  }

  // ---- Actions ----
  protected async readPreview(): Promise<void> {
    if (this.apiId == null) return;
    const gen = ++this.previewGen;
    this.previewState.set({ status: 'loading' });
    try {
      const preview = await firstValueFrom(this.api.reopenPreview(this.apiId));
      if (gen === this.previewGen) this.previewState.set({ status: 'ready', preview });
    } catch (error) {
      if (gen === this.previewGen) this.previewState.set({ status: 'error', message: toApiError(error).message });
    }
  }

  /** "Reload" after a stale version: the preview carries the current version; the view reads the timeline again. */
  protected reload(): void {
    this.saveError.set(null);
    this.changed.emit();
    void this.readPreview();
  }

  protected touch(field: Field): void {
    if (!this.touched().has(field)) this.touched.update((s) => new Set(s).add(field));
  }

  protected setStep2(part: Partial<{ day: string; time: string }>): void {
    this.step2Typed.set({ ...this.step2(), ...part });
  }

  /** `9` → `09:00` once the admin leaves a time field. */
  protected tidy(field: Field): void {
    if (field === 'closes') {
      const t = parseTime(this.closesTime());
      if (t && t !== this.closesTime()) this.closesTime.set(t);
    } else {
      const t = parseTime(this.step2().time);
      if (t && t !== this.step2().time) this.setStep2({ time: t });
    }
    this.touch(field);
  }

  protected value(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  /**
   * One POST per confirmation: the lock is taken before anything else, so a second click does nothing. A new
   * `Idempotency-Key` for every new body; the same one only to retry that body after a 5xx, a network failure or
   * `IDEMPOTENCY_IN_PROGRESS`. A refusal keeps the dialog open (toast + in place); 400 field problems go on the fields.
   */
  protected async confirm(): Promise<void> {
    const preview = this.preview();
    if (this.saving() || !preview?.eligible || this.apiId == null) return;
    this.tried.set(true);
    this.serverIssues.set(null);
    const issues = this.issues();
    if (issues.closes || issues.step2) {
      this.focus(issues.closes ? '#reopen-closes-day' : '#reopen-step2-day');
      return;
    }
    const apiId = this.apiId;
    const name = this.timeline().name;
    const body = this.body(preview.timelineVersion);
    const signature = JSON.stringify([apiId, body]);
    const key = this.pending?.signature === signature ? this.pending.key : newId();
    this.pending = { signature, key };
    const gen = this.openGen;
    const draft = this.draftKey();
    const stillHere = () => this.open() && this.openGen === gen;
    this.saving.set(true);
    this.saveError.set(null);
    try {
      const outcome = await firstValueFrom(this.api.reopenStepOne(apiId, name, body, key));
      this.pending = null;
      this.reopened.emit(outcome.timeline);
      if (!stillHere()) {
        this.toasts.success(`Step 1 of ${name} is open again.`);
        return;
      }
      this.outcome.set(outcome);
      this.phase.set('summary');
      if (outcome.counts.relockQueued > 0) this.startPolling(apiId);
      this.focus('[data-reopen-done]');
    } catch (error) {
      const e = toApiError(error);
      if (!retrySameKey(e)) this.pending = null;
      const onFields = e.status === 400 && e.fields.length ? fieldIssues(e.fields) : null;
      if (onFields && (onFields.closes || onFields.step2) && stillHere()) {
        this.serverIssues.set({ ...onFields, draft });
        this.focus(onFields.closes ? '#reopen-closes-day' : '#reopen-step2-day');
        return;
      }
      const message = onFields?.other ?? reopenErrorMessage(e);
      this.toasts.error(message);
      if (stillHere()) this.saveError.set({ message, stale: e.code === CYCLE_ERROR.TIMELINES_VERSION_STALE });
      if (rereadAfter(e.code) || e.code === CYCLE_ERROR.TIMELINES_NOT_FOUND) {
        this.changed.emit();
        if (stillHere() && e.code !== CYCLE_ERROR.TIMELINES_NOT_FOUND) void this.readPreview();
      }
    } finally {
      this.saving.set(false);
    }
  }

  private body(version: number): ReopenStepOneBody {
    const closesAt = toApiMoment(this.closesDay(), this.closesTime());
    if (!this.step2Needed()) return { version, closesAt };
    return { version, closesAt, step2OpensAt: toApiMoment(this.step2().day, this.step2().time) };
  }

  // ---- Polling of `reopens/latest` ----
  private startPolling(apiId: number): void {
    this.stopPolling();
    const gen = ++this.pollGen;
    this.timedOut.set(false);
    this.pollUntil = Date.now() + REOPEN_POLL_MAX_MS;
    void this.poll(apiId, gen);
  }

  private stopPolling(): void {
    this.pollGen++;
    if (this.pollTimer) clearTimeout(this.pollTimer);
    this.pollTimer = null;
  }

  private async poll(apiId: number, gen: number): Promise<void> {
    this.pollTimer = null;
    try {
      const latest = await firstValueFrom(this.api.latestReopen(apiId));
      if (gen !== this.pollGen) return;
      this.latest.set(latest);
      this.latestRead.set(true);
      this.latestFailed.set(false);
    } catch {
      if (gen !== this.pollGen) return;
      this.latestFailed.set(true);
    }
    const latest = this.latest();
    const waiting = this.latestFailed() || (latest?.pendingRelocks ?? 0) > 0;
    if (!waiting) return;
    if (Date.now() + REOPEN_POLL_MS > this.pollUntil) {
      this.timedOut.set(true);
      return;
    }
    this.pollTimer = setTimeout(() => void this.poll(apiId, gen), REOPEN_POLL_MS);
  }

  private focus(selector: string): void {
    afterNextRender(() => this.doc.querySelector<HTMLElement>(selector)?.focus(), { injector: this.injector });
  }
}

/** Which inputs an error points at: the day, the time, or both (an order rule). */
function partsOf(error: string, day: string, time: string): { day: boolean; time: boolean } {
  if (!error) return { day: false, time: false };
  const part = boundaryPart(day, time);
  return { day: part !== 'time', time: part !== 'day' };
}

/** A 400's field problems, told like the timeline editor (`serverRowMessage`): step 1's closing, step 2's opening. */
function fieldIssues(fields: readonly ApiFieldError[]): { closes?: string; step2?: string; other?: string } {
  const closes = fields.find((f) => f.field.startsWith('steps[0]') || f.field === 'closesAt');
  const step2 = fields.find((f) => f.field.startsWith('steps[1]') || f.field === 'step2OpensAt');
  const other = fields.find((f) => f !== closes && f !== step2);
  return {
    closes: closes ? serverRowMessage({ ...closes, field: closes.field === 'closesAt' ? 'steps[0].closesAt' : closes.field }, 0) : undefined,
    step2: step2 ? serverRowMessage({ ...step2, field: step2.field === 'step2OpensAt' ? 'steps[1].opensAt' : step2.field }, 1) : undefined,
    other: other ? other.message : undefined,
  };
}
