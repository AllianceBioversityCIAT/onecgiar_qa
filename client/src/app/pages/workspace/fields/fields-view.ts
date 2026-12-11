import { Component, DestroyRef, ElementRef, afterNextRender, computed, effect, inject, linkedSignal, signal, viewChild } from '@angular/core';
import { cycleShortName } from '../../../core/domain/cycle-label';
import { FieldConfigField, FieldConfigResultType, PublishTimelines } from '../../../core/api/field-config.models';
import { QaButtonImports, QaScopeCardImports, QaSelect, QaSelectOption, QaSkeleton, QaStateCard, QaTooltipImports } from '../../../ui';
import { RouterLink } from '@angular/router';
import { fieldLabel } from '../../../core/domain/field-label';
import {
  COMMON_FIELDS,
  CommonField,
  FieldChangeGroupVm,
  FieldConfig,
  FieldSectionVm,
  FieldState,
  commonBaseline,
  commonRowVm,
  commonSections,
  commonValue,
  countCommon,
  countFields,
  describeChange,
  editKey,
  effective,
  fieldsOf,
  fromOptions,
  groupChanges,
  isActive,
  isException,
  rowVm,
  typeValue,
  withTocSection,
} from './fields-config';
import { FieldsColumnHeader } from './fields-column-header';
import { FIELD_STATES, PUBLISH_HELP } from './fields-copy';
import { FieldsPublishConfirm } from './fields-publish-confirm';
import { FieldRowEvent, FieldsSection } from './fields-section';
import { FieldsSkeleton } from './fields-skeleton';
import { FieldsStore } from './fields-store';

/** Matrix width under which rows switch to the two-line layout (mockup: 900px). */
const COMPACT_BELOW = 900;

/** State chips: the three states, and in Common fields the rows whose result types do not agree. */
type StateFilter = FieldState | 'all' | 'mixed';

/** "Fields in QA": which reporting fields each result type is assessed on, and how. */
@Component({
  selector: 'qa-fields-view',
  templateUrl: './fields-view.html',
  imports: [QaButtonImports, QaScopeCardImports, QaSelect, QaSkeleton, QaStateCard, QaTooltipImports, RouterLink, FieldsColumnHeader, FieldsSection, FieldsPublishConfirm, FieldsSkeleton],
  providers: [FieldsStore],
})
export class FieldsView {
  protected readonly store = inject(FieldsStore);

  // ── State ──────────────────────────────────────────────────────────────
  /** Result types as the matrix shows them: the ToC fields in their own section, as in Review. */
  private readonly types = computed(() => (this.store.view()?.resultTypes ?? []).map(withTocSection));
  /**
   * Result type being configured (or `COMMON_FIELDS`): kept while it exists. Otherwise Common fields when the
   * result types share fields (the baseline, P2-4254), else the first result type.
   */
  protected readonly resultType = linkedSignal<readonly FieldConfigResultType[], string>({
    source: this.types,
    computation: (types, previous) => {
      const kept = previous?.value;
      const hasCommon = commonSections(types).length > 0;
      const exists = kept === COMMON_FIELDS ? hasCommon : types.some((t) => t.key === kept);
      if (exists) return kept!;
      return hasCommon ? COMMON_FIELDS : (types[0]?.key ?? '');
    },
  });
  private readonly collapsed = signal<Readonly<Record<string, boolean>>>({});
  /** "Shared fields" of a result type (F-069): folded by default, so the type still lists its own fields first (P2-4254). */
  protected readonly sharedOpen = signal(false);
  /** Table filters: the state chip and the "Core only" toggle. */
  private readonly stateChoice = signal<StateFilter>('all');
  protected readonly coreOnly = signal(false);
  /** Rows edited while a filter is on stay visible until the filter or the type changes. */
  private readonly kept = signal<ReadonlySet<string>>(new Set());
  /** Width of the matrix column (measured on the summary grid, which has the same width). */
  private readonly contentWidth = signal(0);
  protected readonly headerStuck = signal(false);

  // ── Derived ────────────────────────────────────────────────────────────
  private readonly type = computed(() => this.types().find((t) => t.key === this.resultType()) ?? null);
  /** Fields most result types share, by section (F-004). Empty with a single result type. */
  private readonly common = computed(() => commonSections(this.types()));
  private readonly commonFields = computed(() => this.common().flatMap((s) => s.fields));
  private readonly commonKeys = computed(() => new Set(this.commonFields().map((f) => f.key)));
  private readonly commonByKey = computed(() => new Map(this.commonFields().map((f) => [f.key, f])));
  /**
   * The common setting of each common field when the draft opened (F-069): the one most of its result types follow,
   * the published one on a tie. Read from the opened copy, so the exceptions made since do not move it; the changes made
   * in Common fields do (`commonOf`). A type that never classified the field does not count.
   */
  private readonly openedBaselines = computed(() => {
    const opened = new Map((this.store.opened()?.resultTypes ?? []).flatMap((t) => fieldsOf(t).map((f) => [editKey(t.key, f.key), f] as const)));
    return new Map(
      this.commonFields().map((c) => {
        const at = c.types.map((t) => opened.get(editKey(t.typeKey, c.key))).filter((f): f is FieldConfigField => !!f && !f.unclassified);
        const published = at.flatMap((f) => (f.published ? [fromOptions(f.published)] : []));
        return [c.key, commonBaseline(at.map((f) => fromOptions(f.draft)), published)] as const;
      }),
    );
  });
  /**
   * A result type's view lists only its own fields: the common ones are set in Common fields, the
   * baseline (P2-4254 AC3). Only the rows change: the draft, the PATCH and the changes stay per type.
   */
  private readonly ownSections = computed(() => {
    const type = this.type();
    if (!type) return [];
    const common = this.commonKeys();
    return type.sections.map((s) => ({ ...s, fields: s.fields.filter((f) => !common.has(f.key)) })).filter((s) => s.fields.length > 0);
  });
  private readonly ownFields = computed(() => this.ownSections().flatMap((s) => s.fields));
  /** Above a result type's table: how many of its fields it shows, and how many are set in Common fields. */
  protected readonly ownNote = computed(() => {
    const type = this.type();
    if (this.isCommon() || !type) return null;
    const shared = fieldsOf(type).filter((f) => this.commonKeys().has(f.key)).length;
    if (shared === 0) return null;
    const own = this.ownFields().length;
    const lead = own > 0 ? `Showing the ${own} ${own === 1 ? 'field' : 'fields'} specific to ${type.label}.` : `${type.label} has no fields of its own.`;
    const rest =
      (shared === 1 ? 'Its 1 field shared with other result types is set in Common fields' : `Its ${shared} fields shared with other result types are set in Common fields`) +
      '; open Shared fields below to make an exception.';
    return { own, shared, text: `${lead} ${rest}` };
  });
  /**
   * A result type's common fields, in its own section order (F-069, MG: "common for every type, except where I choose
   * otherwise"). Same rows and controls as its own fields: a change here is an exception for this type only (the same
   * draft and PATCH). Each row says when it differs from the common setting and can go back to it. The chips and
   * "Core only" do not reach this block: they count the type's own fields, and the block has its own count.
   */
  protected readonly sharedSections = computed<readonly FieldSectionVm[]>(() => {
    const type = this.type();
    if (this.isCommon() || !type) return [];
    const collapsed = this.collapsed();
    const common = this.commonByKey();
    return type.sections
      .map((s) => ({ ...s, fields: s.fields.filter((f) => common.has(f.key)) }))
      .filter((s) => s.fields.length > 0)
      .map((s) => {
        const id = `shared:${s.key}`;
        const open = !collapsed[id];
        const rows = s.fields.map((f) => this.sharedRow(type.key, f, common.get(f.key)!));
        return {
          id,
          // Its sticky bar can sit over an own section of the same name ("Contributors & partners"): it says it is shared.
          name: `Shared · ${s.label}`,
          open,
          total: rows.length,
          assessed: rows.filter((r) => r.active).length,
          rows: open ? rows : [],
          exceptions: rows.filter((r) => r.exception).length,
        };
      });
  });
  /** What the folded "Shared fields" bar says: how many there are, how many assessed, how many exceptions. */
  protected readonly sharedSummary = computed(() => {
    const sections = this.sharedSections();
    return {
      total: sections.reduce((n, s) => n + s.total, 0),
      assessed: sections.reduce((n, s) => n + s.assessed, 0),
      exceptions: sections.reduce((n, s) => n + (s.exceptions ?? 0), 0),
    };
  });
  /** Each shared section's place in the entrance once the block opens: the block animates on its own. */
  protected readonly sharedRevealFrom = computed(() => {
    let next = 0;
    return this.sharedSections().map((s) => {
      const start = next;
      next += 1 + s.rows.length;
      return start;
    });
  });
  /** Configuring the common fields: every edit goes to each result type that follows the common setting. */
  protected readonly isCommon = computed(() => this.resultType() === COMMON_FIELDS);
  /** The state chip in use; "Varies by type" only exists in Common fields. */
  protected readonly stateFilter = computed<StateFilter>(() => (this.stateChoice() === 'mixed' && !this.isCommon() ? 'all' : this.stateChoice()));
  private readonly counts = computed(() => {
    if (this.isCommon()) return countCommon(this.commonFields().map((f) => this.commonValueOf(f)));
    const type = this.type();
    return countFields(type ? this.ownFields().map((f) => this.configOf(type.key, f)) : []);
  });

  /** Unpublished changes of every result type (publishing is page-wide), in selector order: one per field and type. */
  private readonly typeChanges = computed<readonly FieldChangeGroupVm[]>(() =>
    this.types()
      .map((t) => ({ typeKey: t.key, type: t.label, changes: this.changesOf(t) }))
      .filter((g) => g.changes.length > 0),
  );
  /** Changes as the admin made them: a common field changed alike in its result types counts once. */
  private readonly changeGroups = computed(() => groupChanges(this.typeChanges(), this.commonFields(), this.isTypeException));
  protected readonly changeCount = computed(() => this.changeGroups().reduce((n, g) => n + g.changes.length, 0));
  /** "in Innovation development" or "across 9 result types". */
  protected readonly changeScope = computed(() => {
    const types = this.typeChanges();
    return types.length === 1 ? 'in ' + types[0].type : `across ${types.length} result types`;
  });
  /** The review pop-up lists what the server will publish (its preview), not the local count. */
  protected readonly reviewGroups = computed<readonly FieldChangeGroupVm[]>(() => {
    const changes = this.store.review()?.preview.changes ?? [];
    const perType = this.types()
      .map((t) => ({
        typeKey: t.key,
        type: t.label,
        changes: changes
          .filter((c) => c.resultTypeKey === t.key)
          .map((c) => {
            const f = fieldsOf(t).find((x) => x.key === c.fieldKey);
            return {
              id: c.fieldKey,
              name: f ? fieldLabel(f.key, f.label) : c.fieldKey,
              description: describeChange(effective(fromOptions(c.before)), effective(fromOptions(c.after))),
            };
          }),
      }))
      .filter((g) => g.changes.length > 0);
    // Same grouping as the publish bar, so its number and the dialog's rows match.
    return groupChanges(perType, this.commonFields(), this.isTypeException);
  });
  protected readonly noTimelines: PublishTimelines = { receive: [], keep: [] };
  protected readonly publishHelp = PUBLISH_HELP;
  protected readonly openingReview = signal(false);
  protected readonly reviewBusy = computed(() => this.store.publishing() || this.store.discarding() || this.store.saving());
  /** What the last bulk action did, shown in the publish bar for a few seconds once nothing is pending. Cleared by any edit. */
  protected readonly lastAction = signal<'published' | 'discarded' | null>(null);
  private lastActionTimer: ReturnType<typeof setTimeout> | undefined;

  protected readonly cycleOptions = computed<readonly QaSelectOption[]>(() =>
    this.store.cycles().map((c) => ({
      value: String(c.id),
      label: cycleShortName(c.name),
      description: c.status === 'active' ? 'Active cycle' : 'Draft cycle',
    })),
  );
  protected readonly cycleShortName = cycleShortName;
  /** Under the result type in the context card: its cycle, unless the cycle has its own picker at the right. */
  protected readonly scopeMeta = computed(() => {
    const cycle = this.store.cycle();
    return cycle && this.cycleOptions().length <= 1 ? `Cycle ${cycleShortName(cycle.name)}` : null;
  });
  protected readonly cycleValue = computed(() => (this.store.cycle() ? String(this.store.cycle()!.id) : null));

  protected readonly typeOptions = computed<readonly QaSelectOption[]>(() => {
    const shared = this.commonFields().length;
    // With common fields the list reads in two groups: set once for all, or one result type.
    const group = shared > 0 ? 'One result type' : undefined;
    const types = this.types().map((t): QaSelectOption => {
      const assessed = countFields(fieldsOf(t).map((f) => this.configOf(t.key, f))).assessed;
      const pending = this.changesOf(t).length;
      const unpublished = pending ? ` · ${pending} unpublished` : '';
      return { value: t.key, label: t.label, description: `${assessed} ${assessed === 1 ? 'field' : 'fields'} assessed${unpublished}`, group };
    });
    if (shared === 0) return types;
    return [
      { value: COMMON_FIELDS, label: 'Common fields', description: `${shared} ${shared === 1 ? 'field' : 'fields'} shared by the result types`, group: 'All result types' },
      ...types,
    ];
  });

  /** State chips above the table; each count is the number of rows that chip shows. */
  protected readonly stateFilters = computed(() => {
    const c = this.counts();
    const chips: { value: StateFilter; label: string; count: number }[] = [
      { value: 'all', label: 'All fields', count: c.total },
      { value: 'hidden', label: 'Hidden', count: c.hidden },
      { value: 'view_only', label: 'View only', count: c.view },
      { value: 'assessed', label: 'Assessed', count: c.assessed },
    ];
    // Common fields: the rows still to be made the same for every result type.
    if (this.isCommon()) chips.push({ value: 'mixed', label: 'Varies by type', count: c.mixed });
    return chips;
  });
  protected readonly coreCount = computed(() => this.counts().core);
  protected readonly filtering = computed(() => this.stateFilter() !== 'all' || this.coreOnly());

  /** Whole result type (common fields included): "No fields are assessed for this result type" must be true. */
  protected readonly hasAssessed = computed(() => {
    if (this.isCommon()) return this.counts().assessed > 0;
    const type = this.type();
    return !!type && fieldsOf(type).some((f) => isActive(effective(this.configOf(type.key, f)).state));
  });
  protected readonly readOnly = computed(() => !this.store.canWrite());

  protected readonly compact = computed(() => this.contentWidth() > 0 && this.contentWidth() < COMPACT_BELOW);

  /** Fields the catalog no longer lists for their type (read only). */
  protected readonly notInCatalog = computed(() => {
    const types = this.types();
    return (this.store.view()?.notInCatalog ?? []).map((f) => ({
      key: `${f.resultTypeKey}/${f.fieldKey}`,
      type: types.find((t) => t.key === f.resultTypeKey)?.label ?? f.resultTypeKey,
      field: f.fieldKey,
      state: FIELD_STATES.find((s) => s.value === f.draft.visibility)?.label ?? f.draft.visibility,
    }));
  });

  /** Rows that pass the chips, plus rows edited while filtering (so a row does not vanish under the pointer). */
  private matches(f: FieldConfigField, cfg: FieldConfig): boolean {
    const e = effective(cfg);
    return this.passes(f.key, e.state, e.core);
  }

  /** `state` null: a common field whose result types do not share one state. `varies`: its result types disagree. */
  private passes(key: string, state: FieldState | null, core: boolean, varies = false): boolean {
    if (this.kept().has(key)) return true;
    const filter = this.stateFilter();
    return (filter === 'all' || (filter === 'mixed' ? varies : state === filter)) && (!this.coreOnly() || core);
  }

  /** Common fields: one row per shared field, with what its result types agree on. */
  private readonly commonSectionVms = computed<readonly FieldSectionVm[]>(() => {
    const collapsed = this.collapsed();
    const totalTypes = this.types().length;
    return this.common()
      .map((s) => {
        const items = s.fields.map((f) => {
          const of = this.commonOf(f);
          return { f, ...of, value: commonValue(of.configs, of.baseline, of.unset) };
        });
        const shown = items.filter((i) => this.passes(i.f.key, i.value.state, i.value.core, i.value.varies));
        const open = !collapsed[s.key];
        return {
          id: s.key,
          name: s.label,
          open,
          total: items.length,
          assessed: items.filter((i) => i.value.state === 'assessed').length,
          shown: shown.length,
          rows: open
            ? shown.map((i) =>
                commonRowVm(i.f, i.configs, i.unset.every(Boolean), totalTypes, i.baseline, i.unset),
              )
            : [],
        };
      })
      .filter((s) => s.shown > 0)
      .map(({ shown: _shown, ...s }) => s);
  });

  protected readonly sections = computed<readonly FieldSectionVm[]>(() => {
    if (this.isCommon()) return this.commonSectionVms();
    const type = this.type();
    if (!type) return [];
    const collapsed = this.collapsed();
    // Only the type's own fields (common ones are in Common fields). Sections with no matching row are left out;
    // their "N of M assessed" counts the own fields of the section, filter or not.
    return this.ownSections()
      .map((s) => {
        const configs = s.fields.map((f) => this.configOf(type.key, f));
        const shown = s.fields.filter((f, i) => this.matches(f, configs[i]));
        const open = !collapsed[s.key];
        return {
          id: s.key,
          name: s.label,
          open,
          total: s.fields.length,
          assessed: configs.filter((c) => isActive(c.state)).length,
          shown: shown.length,
          rows: open
            ? shown.map((f) => rowVm(f, this.configOf(type.key, f), f.unclassified && !this.store.hasOverride(type.key, f.key)))
            : [],
        };
      })
      .filter((s) => s.shown > 0)
      .map(({ shown: _shown, ...s }) => s);
  });

  /** Widths of the filter chips while they load (All fields, Hidden, View only, Assessed). */
  protected readonly chipWidths = ['w-[88px]', 'w-[74px]', 'w-[82px]', 'w-[86px]'];

  /** Where each section starts in the one-after-another entrance: its bar, then its rows. */
  protected readonly revealFrom = computed(() => {
    let next = 0;
    return this.sections().map((s) => {
      const start = next;
      next += 1 + s.rows.length;
      return start;
    });
  });

  // ── Layout observers ───────────────────────────────────────────────────
  private readonly summaryGrid = viewChild<ElementRef<HTMLElement>>('summaryGrid');
  private readonly stickSentinel = viewChild<ElementRef<HTMLElement>>('stickSentinel');

  constructor() {
    const destroyRef = inject(DestroyRef);
    destroyRef.onDestroy(() => clearTimeout(this.lastActionTimer));
    void this.store.load();

    // The summary grid only exists once the configuration is loaded.
    effect((onCleanup) => {
      const el = this.summaryGrid()?.nativeElement;
      if (!el || typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(() => this.contentWidth.set(el.clientWidth));
      observer.observe(el);
      onCleanup(() => observer.disconnect());
    });
    afterNextRender(() => {
      const el = this.summaryGrid()?.nativeElement;
      if (el) this.contentWidth.set(el.clientWidth);
    });

    // Square the header corners while it is stuck to the top of the scrolling <main>.
    effect((onCleanup) => {
      const sentinel = this.stickSentinel()?.nativeElement;
      if (!sentinel || typeof IntersectionObserver === 'undefined') {
        this.headerStuck.set(false);
        return;
      }
      const root = sentinel.closest('main');
      const observer = new IntersectionObserver(
        ([entry]) => {
          const top = entry.rootBounds?.top ?? 0;
          this.headerStuck.set(!entry.isIntersecting && entry.boundingClientRect.top < top);
        },
        { root, threshold: 0 },
      );
      observer.observe(sentinel);
      onCleanup(() => observer.disconnect());
    });
  }

  // ── Actions ────────────────────────────────────────────────────────────
  protected selectCycle(id: string | null): void {
    if (id) void this.store.selectCycle(Number(id));
    this.kept.set(new Set());
  }

  protected showCommon(): void {
    this.selectType(COMMON_FIELDS);
  }

  protected selectType(type: string | null): void {
    if (!type || type === this.resultType()) return;
    this.resultType.set(type);
    this.sharedOpen.set(false);
    this.lastAction.set(null);
    this.kept.set(new Set());
  }

  protected setStateFilter(value: StateFilter): void {
    this.stateChoice.set(value);
    this.kept.set(new Set());
  }

  protected toggleCoreOnly(): void {
    this.coreOnly.update((on) => !on);
    this.kept.set(new Set());
  }

  protected clearFilters(): void {
    this.stateChoice.set('all');
    this.coreOnly.set(false);
    this.kept.set(new Set());
  }

  protected toggleShared(): void {
    this.sharedOpen.update((open) => !open);
  }

  /** "Reset to common": this result type takes the common setting again (its exception is gone). */
  protected resetToCommon(id: string): void {
    const type = this.type();
    const common = this.commonByKey().get(id);
    const baseline = common && this.commonOf(common).baseline;
    if (!type || !baseline || this.readOnly()) return;
    this.lastAction.set(null);
    this.store.edit(type.key, id, baseline);
  }

  protected toggleSection(id: string): void {
    this.collapsed.update((all) => ({ ...all, [id]: !all[id] }));
  }

  protected setState(e: FieldRowEvent<FieldState>): void {
    this.patch(e.id, { state: e.value });
  }

  protected setCore(e: FieldRowEvent<boolean>): void {
    this.patch(e.id, { core: e.value });
  }

  protected setAi(e: FieldRowEvent<boolean>): void {
    this.patch(e.id, { ai: e.value });
  }

  protected async openConfirm(): Promise<void> {
    if (this.openingReview()) return;
    this.openingReview.set(true);
    try {
      await this.store.openReview();
    } finally {
      this.openingReview.set(false);
    }
  }

  /** A tap does not open a tooltip (touch is ignored) and does not focus a button on iOS: focusing it does. */
  protected focusHelp(e: MouseEvent): void {
    (e.currentTarget as HTMLElement).focus();
  }

  protected cancelConfirm(): void {
    this.store.closeReview();
  }

  protected async publish(): Promise<void> {
    if (await this.store.publish()) this.flash('published');
  }

  /** Undo one change from the review: the field goes back to its published configuration. */
  protected undoChange(e: { type: string; id: string }): void {
    if (e.type !== COMMON_FIELDS) {
      void this.store.undo(e.type, e.id);
      return;
    }
    // A common change: undone in every result type it applies to.
    const typeKeys = this.reviewGroups().find((g) => g.typeKey === COMMON_FIELDS)?.changes.find((c) => c.id === e.id)?.typeKeys ?? [];
    void this.store.undoMany(
      typeKeys.map((typeKey) => ({ typeKey, fieldKey: e.id })),
      true,
    );
  }

  protected async discard(): Promise<void> {
    if (await this.store.discard()) this.flash('discarded');
  }

  protected retry(): void {
    void this.store.load();
  }

  /** Shows the outcome in the publish bar, then hides the bar. */
  private flash(action: 'published' | 'discarded'): void {
    clearTimeout(this.lastActionTimer);
    this.lastAction.set(action);
    this.lastActionTimer = setTimeout(() => this.lastAction.set(null), 4000);
  }

  // ── Helpers ────────────────────────────────────────────────────────────
  private configOf(typeKey: string, f: FieldConfigField): FieldConfig {
    return this.store.configOf(typeKey, f.key, fromOptions(f.draft));
  }

  /** Fields of a result type whose draft differs from what is published. */
  private changesOf(type: FieldConfigResultType) {
    return fieldsOf(type)
      .map((f) => ({ f, draft: effective(this.configOf(type.key, f)), base: effective(fromOptions(f.published)) }))
      .filter(({ draft, base }) => describeChange(base, draft) !== '')
      .map(({ f, draft, base }) => ({ id: f.key, name: fieldLabel(f.key, f.label), description: describeChange(base, draft) }));
  }

  /** The configuration each result type of a common field shows, in `common.types` order. */
  private commonConfigs(common: CommonField): FieldConfig[] {
    return common.types.map((t) => this.configOf(t.typeKey, t.field));
  }

  /**
   * A common field as its result types hold it now (F-069): each type's configuration (in `common.types` order), which
   * of them never classified it, and its common setting: the opened one, or the last one chosen in Common fields. null
   * when none stands out, or when every type is an exception to it: then a change in Common fields reaches every type.
   */
  private commonOf(common: CommonField): { configs: FieldConfig[]; unset: boolean[]; baseline: FieldConfig | null } {
    const configs = this.commonConfigs(common);
    const unset = common.types.map((t) => t.field.unclassified && !this.store.hasOverride(t.typeKey, common.key));
    const chosen = this.store.commonSettings();
    const setting = chosen.has(common.key) ? (chosen.get(common.key) ?? null) : (this.openedBaselines().get(common.key) ?? null);
    const followed = !!setting && configs.some((cfg, i) => !isException(cfg, setting, unset[i]));
    return { configs, unset, baseline: followed ? setting : null };
  }

  private commonValueOf(common: CommonField) {
    const { configs, baseline, unset } = this.commonOf(common);
    return commonValue(configs, baseline, unset);
  }

  /** Whether a result type's setting of a common field is an exception to its common setting (F-069). */
  private readonly isTypeException = (typeKey: string, fieldKey: string): boolean => {
    const common = this.commonByKey().get(fieldKey);
    const i = common ? common.types.findIndex((t) => t.typeKey === typeKey) : -1;
    if (!common || i < 0) return false;
    const { configs, baseline, unset } = this.commonOf(common);
    return isException(configs[i], baseline, unset[i]);
  };

  /** A result type's row in "Shared fields": its own value, marked when it differs from the common setting. */
  private sharedRow(typeKey: string, f: FieldConfigField, common: CommonField) {
    const cfg = this.configOf(typeKey, f);
    const { baseline } = this.commonOf(common);
    const unset = f.unclassified && !this.store.hasOverride(typeKey, f.key);
    return {
      ...rowVm(f, cfg, unset),
      exception: isException(cfg, baseline, unset),
      commonLabel: baseline ? typeValue(baseline) : undefined,
    };
  }

  /**
   * Common fields: the same change in every result type that follows the common setting, in one draft save. A type
   * with an exception keeps it (F-069); with no common setting (every type differs, or a tie) it reaches every type.
   */
  private patchCommon(id: string, patch: Partial<FieldConfig>): void {
    const common = this.commonFields().find((f) => f.key === id);
    if (!common) return;
    this.lastAction.set(null);
    if (this.filtering()) this.kept.update((ids) => new Set(ids).add(id));
    const { configs, baseline, unset } = this.commonOf(common);
    // The types that follow the common setting take it with the change; with none, each type keeps what the click
    // does not touch (its own Core / AI when only the state changes).
    const target = baseline && effective({ ...baseline, ...patch });
    const edits = common.types.flatMap((t, i) =>
      isException(configs[i], baseline, unset[i]) ? [] : [{ typeKey: t.typeKey, fieldKey: id, config: target ?? { ...effective(configs[i]), ...patch } }],
    );
    this.store.editCommon(id, edits, target ?? commonBaseline(edits.map((e) => e.config)));
  }

  private patch(id: string, patch: Partial<FieldConfig>): void {
    if (this.isCommon()) return this.patchCommon(id, patch);
    const type = this.type();
    const field = type && fieldsOf(type).find((f) => f.key === id);
    if (!type || !field) return;
    this.lastAction.set(null);
    if (this.filtering()) this.kept.update((ids) => new Set(ids).add(id));
    // From what applies: a Core left on while the field was not assessed never comes back by itself.
    this.store.edit(type.key, id, { ...effective(this.configOf(type.key, field)), ...patch });
  }
}
