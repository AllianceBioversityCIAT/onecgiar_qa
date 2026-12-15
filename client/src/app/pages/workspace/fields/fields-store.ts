import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { CyclesApi } from '../../../core/api/cycles-api';
import { Cycle } from '../../../core/api/cycles.models';
import { FieldConfigApi } from '../../../core/api/field-config-api';
import {
  FIELD_CONFIG_ERROR,
  FieldConfigEdit,
  FieldConfigPreview,
  FieldConfigView,
} from '../../../core/api/field-config.models';
import { toApiError } from '../../../core/http/api-envelope';
import { Toasts } from '../../../core/http/toasts';
import { isRetryLater } from '../../../core/http/unsent-queue';
import { reloadAfterReplay } from '../../../core/http/write-events';
import { FieldConfig, commonBaseline, editKey, fromOptions, toEdit } from './fields-config';

export type FieldsLoadState = 'loading' | 'ready' | 'no-cycle' | 'no-catalog' | 'error';

/** Review pop-up: the preview being shown, and why it was reloaded (409 stale / nothing to publish). */
export interface PublishReview {
  readonly preview: FieldConfigPreview;
  readonly notice: string;
}

/** The configuration one field of one result type gets. */
export interface FieldEdit {
  readonly typeKey: string;
  readonly fieldKey: string;
  readonly config: FieldConfig;
}

/** A pending edit; `common`: made in Common fields, so it moved the field's common setting (F-069). */
interface PendingEdit extends FieldEdit {
  readonly common?: boolean;
}

/**
 * State and actions of the Fields view (provided by the view). The draft lives on the server: every
 * click is shown at once (local override) and saved through one serial queue; edits made while a
 * save is in flight go together in the next `PATCH`. Every answer is the whole view, which replaces
 * the server copy.
 */
@Injectable()
export class FieldsStore {
  private readonly api = inject(FieldConfigApi);
  private readonly cyclesApi = inject(CyclesApi);
  private readonly toasts = inject(Toasts);

  readonly state = signal<FieldsLoadState>('loading');
  readonly loadError = signal('');
  /** Cycles whose fields can be configured (draft and active), newest year first. */
  readonly cycles = signal<readonly Cycle[]>([]);
  readonly cycle = signal<Cycle | null>(null);
  readonly view = signal<FieldConfigView | null>(null);
  /**
   * The server copy as the screen opened it (load, cycle change, discard, publish). The common setting of each common
   * field starts from it (F-069): draft saves do not move it, so the exceptions made meanwhile cannot turn it over.
   */
  readonly opened = signal<FieldConfigView | null>(null);
  /** Common settings chosen in Common fields since `opened`, by field key (F-069). null: none stands out. */
  readonly commonSettings = signal<ReadonlyMap<string, FieldConfig | null>>(new Map());
  /** Clicks not yet confirmed by the server, by `editKey`. */
  private readonly overrides = signal<ReadonlyMap<string, PendingEdit>>(new Map());
  /** Clicks not yet sent. */
  private pending = new Map<string, PendingEdit>();
  private flushing: Promise<void> | null = null;
  readonly saving = signal(false);

  readonly review = signal<PublishReview | null>(null);
  readonly publishing = signal(false);
  readonly discarding = signal(false);

  /** A closed cycle answers 409 CYCLES_CLOSED on every write. */
  readonly canWrite = computed(() => this.cycle()?.status !== 'closed');

  /** Only the newest load writes its answer. */
  private loadSeq = 0;

  constructor() {
    // A draft write the unsent queue sent later: refresh the server copy in place. Skipped while
    // clicks are pending or saving, publishing or discarding: their own answer brings the copy.
    reloadAfterReplay(
      (path) => path.includes('/field-config'),
      async (fresh) => {
        if (this.state() !== 'ready' || this.pending.size > 0 || this.flushing || this.publishing() || this.discarding()) return true;
        return this.reloadView(fresh);
      },
    );
  }

  /** The configuration shown for one field: the pending click, else the server draft. */
  configOf(typeKey: string, fieldKey: string, draft: FieldConfig): FieldConfig {
    return this.overrides().get(editKey(typeKey, fieldKey))?.config ?? draft;
  }

  hasOverride(typeKey: string, fieldKey: string): boolean {
    return this.overrides().has(editKey(typeKey, fieldKey));
  }

  async load(): Promise<void> {
    this.state.set('loading');
    const seq = ++this.loadSeq;
    try {
      const all = await firstValueFrom(this.cyclesApi.list());
      if (seq !== this.loadSeq) return;
      const open = all.filter((c) => c.status !== 'closed').sort((a, b) => b.year - a.year);
      this.cycles.set(open);
      const pick = open.find((c) => c.id === this.cycle()?.id) ?? open.find((c) => c.status === 'active') ?? open[0] ?? null;
      this.cycle.set(pick);
      if (!pick) {
        this.state.set('no-cycle');
        return;
      }
      await this.loadView(pick.id, seq);
    } catch (error) {
      if (seq !== this.loadSeq) return;
      this.loadError.set(toApiError(error).message);
      this.state.set('error');
    }
  }

  async selectCycle(id: number): Promise<void> {
    const next = this.cycles().find((c) => c.id === id);
    if (!next || next.id === this.cycle()?.id) return;
    await this.settle();
    this.cycle.set(next);
    // Nothing of the previous cycle stays on screen (publish bar, counts) while this one loads.
    this.open(null);
    this.overrides.set(new Map());
    this.review.set(null);
    this.state.set('loading');
    const seq = ++this.loadSeq;
    try {
      await this.loadView(next.id, seq);
    } catch (error) {
      if (seq !== this.loadSeq) return;
      this.open(null);
      this.loadError.set(toApiError(error).message);
      this.state.set('error');
    }
  }

  /** Shows the click at once and queues it for the server. */
  edit(typeKey: string, fieldKey: string, config: FieldConfig): void {
    this.editMany([{ typeKey, fieldKey, config }]);
  }

  /**
   * Several fields changed by one click (a common field: the same field in every result type that
   * has it). They are shown at once and travel together in one `PATCH`.
   */
  editMany(edits: readonly FieldEdit[]): void {
    this.write(edits);
  }

  /**
   * A change made in Common fields (F-069): `edits` go to the result types that follow the field's common setting, and
   * `setting` becomes that common setting. The exceptions are not in `edits`: they keep their own.
   */
  editCommon(fieldKey: string, edits: readonly FieldEdit[], setting: FieldConfig | null): void {
    if (!this.write(edits, true)) return;
    this.commonSettings.update((all) => new Map(all).set(fieldKey, setting));
  }

  private write(edits: readonly FieldEdit[], common = false): boolean {
    if (!this.canWrite() || !this.view() || edits.length === 0) return false;
    const items = edits.map((e): [string, PendingEdit] => [editKey(e.typeKey, e.fieldKey), common ? { ...e, common } : { ...e }]);
    this.overrides.update((all) => {
      const next = new Map(all);
      for (const [key, item] of items) next.set(key, item);
      return next;
    });
    for (const [key, item] of items) this.pending.set(key, item);
    void this.flush();
    return true;
  }

  /** Discards every unpublished change (back to the latest version). */
  async discard(): Promise<boolean> {
    const cycle = this.cycle();
    if (!cycle || this.discarding()) return false;
    this.discarding.set(true);
    try {
      await this.settle();
      this.open(await firstValueFrom(this.api.discardDraft(cycle.id)));
      this.overrides.set(new Map());
      this.review.set(null);
      return true;
    } catch (error) {
      this.failed(error, 'The changes could not be discarded.');
      return false;
    } finally {
      this.discarding.set(false);
    }
  }

  /** Opens the review: waits for the saves, then asks the server what would be published. */
  async openReview(): Promise<boolean> {
    const cycle = this.cycle();
    if (!cycle) return false;
    await this.settle();
    try {
      this.review.set({ preview: await firstValueFrom(this.api.preview(cycle.id)), notice: '' });
      return true;
    } catch {
      // A read: the interceptor already showed the error.
      return false;
    }
  }

  /** Not while publishing: the answer decides what the dialog shows next. */
  closeReview(): void {
    if (!this.publishing()) this.review.set(null);
  }

  /** Undo one change from the review: the field goes back to what is published, then the preview reloads. */
  async undo(typeKey: string, fieldKey: string): Promise<void> {
    await this.undoMany([{ typeKey, fieldKey }]);
  }

  /**
   * Undo a common field's change in each result type it applies to, in one draft save, then reload the preview. Those
   * types go back to what is published, and so does the field's common setting (F-069): its exceptions stay apart.
   */
  async undoMany(items: readonly { readonly typeKey: string; readonly fieldKey: string }[], common = false): Promise<void> {
    const types = this.view()?.resultTypes ?? [];
    const edits = items.flatMap(({ typeKey, fieldKey }): FieldEdit[] => {
      const field = types
        .find((t) => t.key === typeKey)
        ?.sections.flatMap((s) => s.fields)
        .find((f) => f.key === fieldKey);
      return field ? [{ typeKey, fieldKey, config: fromOptions(field.published) }] : [];
    });
    if (edits.length === 0) return;
    if (common) this.editCommon(edits[0].fieldKey, edits, commonBaseline(edits.map((e) => e.config)));
    else this.editMany(edits);
    await this.settle();
    await this.refreshReview('');
  }

  /** Publishes the reviewed draft (`revision` of the preview the admin saw). */
  async publish(): Promise<boolean> {
    const cycle = this.cycle();
    const review = this.review();
    if (!cycle || !review || this.publishing()) return false;
    this.publishing.set(true);
    try {
      const result = await firstValueFrom(this.api.publish(cycle.id, review.preview.revision));
      const reach = result.timelines.receive.length;
      const timelines = reach === 1 ? '1 timeline will use it' : `${reach} timelines will use it`;
      this.toasts.success(`Version ${result.version.number} published. ${timelines}.`);
      this.review.set(null);
      await this.reloadView();
      // A new version: the common settings start again from it.
      this.open(this.view());
      return true;
    } catch (error) {
      const code = toApiError(error).code;
      if (code === FIELD_CONFIG_ERROR.REVISION_STALE) {
        await this.reloadView();
        await this.refreshReview('The draft changed since you opened this review. Check the changes below and publish again.');
      } else if (code === FIELD_CONFIG_ERROR.NOTHING_TO_PUBLISH) {
        await this.reloadView();
        await this.refreshReview('There is nothing new to publish: the draft is the same as the latest version.');
      } else {
        this.failed(error, 'The fields could not be published.', true);
      }
      return false;
    } finally {
      this.publishing.set(false);
    }
  }

  /** Waits until every click is saved (or failed). */
  async settle(): Promise<void> {
    while (this.flushing) await this.flushing;
  }

  // ── Internals ──────────────────────────────────────────────────────────
  private async loadView(cycleId: number, seq: number): Promise<void> {
    try {
      const view = await firstValueFrom(this.api.view(cycleId));
      if (seq !== this.loadSeq) return;
      this.open(view);
      this.overrides.set(new Map());
      this.pending.clear();
      this.state.set('ready');
    } catch (error) {
      if (seq !== this.loadSeq) return;
      if (toApiError(error).code === FIELD_CONFIG_ERROR.CATALOG_MISSING) {
        this.open(null);
        this.state.set('no-catalog');
        return;
      }
      throw error;
    }
  }

  /** A fresh copy the screen starts from: the common settings are read again from it (F-069). */
  private open(view: FieldConfigView | null): void {
    this.view.set(view);
    this.opened.set(view);
    this.commonSettings.set(new Map());
  }

  /** Quiet refresh of the server copy (keeps the screen; pending clicks stay on top). */
  private async reloadView(fresh: () => boolean = () => true): Promise<boolean> {
    const cycle = this.cycle();
    if (!cycle) return true;
    try {
      const view = await firstValueFrom(this.api.view(cycle.id));
      // A write moved meanwhile: painting this copy could undo it on screen.
      if (!fresh()) return false;
      if (this.cycle()?.id === cycle.id) this.view.set(view);
    } catch {
      // Keep what is shown: the next action reports the problem.
    }
    return true;
  }

  private async refreshReview(notice: string): Promise<void> {
    const cycle = this.cycle();
    if (!cycle) return;
    try {
      this.review.set({ preview: await firstValueFrom(this.api.preview(cycle.id)), notice });
    } catch {
      // A read: the interceptor already showed the error.
      this.review.set(null);
    }
  }

  private flush(): Promise<void> {
    if (this.flushing) return this.flushing;
    this.flushing = this.drain().finally(() => {
      this.flushing = null;
      this.saving.set(false);
    });
    return this.flushing;
  }

  private async drain(): Promise<void> {
    while (this.pending.size > 0) {
      const cycle = this.cycle();
      if (!cycle) return;
      const batch = [...this.pending.entries()];
      this.pending = new Map();
      this.saving.set(true);
      const items: FieldConfigEdit[] = batch.map(([, e]) => toEdit(e.typeKey, e.fieldKey, e.config));
      try {
        const view = await firstValueFrom(this.api.editDraft(cycle.id, items));
        if (this.cycle()?.id !== cycle.id) return;
        this.view.set(view);
        this.dropOverrides(batch);
      } catch (error) {
        if (this.cycle()?.id !== cycle.id) return;
        this.dropOverrides(batch);
        this.dropCommonSettings(batch);
        this.failed(error, 'The change could not be saved.');
        await this.reloadView();
      }
    }
  }

  /** Drops the overrides the server answered for; a newer click on the same field keeps its own. */
  private dropOverrides(batch: readonly (readonly [string, PendingEdit])[]): void {
    this.overrides.update((all) => {
      const next = new Map(all);
      for (const [key, sent] of batch) if (next.get(key) === sent) next.delete(key);
      return next;
    });
  }

  /** A change in Common fields that did not save: its field reads its common setting from the opened copy again. */
  private dropCommonSettings(batch: readonly (readonly [string, PendingEdit])[]): void {
    const keys = new Set(batch.filter(([, e]) => e.common).map(([, e]) => e.fieldKey));
    if (keys.size === 0) return;
    this.commonSettings.update((all) => new Map([...all].filter(([key]) => !keys.has(key))));
  }

  /**
   * Tells the admin why a write failed. `queued`: the request may sit in the Unsent list, which
   * already says so when it could not reach the server. A closed cycle or a catalog that went away
   * reloads the screen, so it shows the right state.
   */
  private failed(error: unknown, fallback: string, queued = false): void {
    const e = toApiError(error);
    if (e.code === FIELD_CONFIG_ERROR.CYCLE_CLOSED || e.code === FIELD_CONFIG_ERROR.CATALOG_MISSING) void this.load();
    if (queued && isRetryLater(e.status, e.code)) return;
    this.toasts.error(e.fields[0]?.message ?? (e.message || fallback));
  }
}
