// Pure helpers for the Fields view: the API's field configuration mapped to what the matrix renders.
import { fieldLabel } from '../../../core/domain/field-label';
import {
  FieldConfigEdit,
  FieldConfigField,
  FieldConfigResultType,
  FieldConfigSection,
  FieldOptions,
  FieldVisibility,
} from '../../../core/api/field-config.models';
import { TOC_SECTION_KEY, TOC_SECTION_LABEL, isTocField } from '../../../core/api/assessment.models';
import { FIELD_STATES } from './fields-copy';

export type FieldState = FieldVisibility;

/** How one reporting field behaves in QA for one result type (UI names of the API's `FieldOptions`). */
export interface FieldConfig {
  readonly state: FieldState;
  readonly core: boolean;
  readonly ai: boolean;
}

export interface FieldCounts {
  readonly total: number;
  readonly assessed: number;
  readonly core: number;
  readonly ai: number;
  readonly hidden: number;
  readonly view: number;
  /** Common fields only: the result types do not share one state. */
  readonly mixed: number;
}

/** A field never published reads hidden with both flags off (same rule as the server's diff). */
export const UNSET: FieldConfig = { state: 'hidden', core: false, ai: false };

export function fromOptions(o: FieldOptions | null): FieldConfig {
  return o ? { state: o.visibility, core: o.isCore, ai: o.isAiInput } : UNSET;
}

/** Whole option set for a draft edit: flags only travel with `assessed` (S-14, 400 NOT_ASSESSED otherwise). */
export function toEdit(resultTypeKey: string, fieldKey: string, cfg: FieldConfig): FieldConfigEdit {
  const e = effective(cfg);
  return { resultTypeKey, fieldKey, visibility: e.state, isCore: e.core, isAiInput: e.ai };
}

/** Only assessed fields can be core / use AI. */
export function isActive(state: FieldState): boolean {
  return state === 'assessed';
}

/** What actually applies: Core and AI are off unless the field is assessed. */
export function effective(cfg: FieldConfig): FieldConfig {
  const active = isActive(cfg.state);
  return { state: cfg.state, core: active && cfg.core, ai: active && cfg.ai };
}

export function sameConfig(a: FieldConfig, b: FieldConfig): boolean {
  return a.state === b.state && a.core === b.core && a.ai === b.ai;
}

/** Every field of a result type, in catalog order. */
export function fieldsOf(type: FieldConfigResultType): readonly FieldConfigField[] {
  return type.sections.flatMap((s) => s.fields);
}

/**
 * Reporting sends the ToC fields inside "Contributors & partners". They go to their own "Theory of Change" section,
 * just before the section that holds the first of them, as Review shows them (server `buildAssessmentView`, OQ-7).
 * Only the grouping on screen: keys, draft and PATCH stay the same.
 */
export function withTocSection(type: FieldConfigResultType): FieldConfigResultType {
  const toc = type.sections.flatMap((s) => s.fields.filter((f) => isTocField(f.key)));
  if (toc.length === 0) return type;
  const owner = type.sections.find((s) => s.fields.some((f) => isTocField(f.key)))!.key;
  const sections: FieldConfigSection[] = [];
  for (const s of type.sections) {
    if (s.key === owner) sections.push({ key: TOC_SECTION_KEY, label: TOC_SECTION_LABEL, fields: toc });
    const rest = s.fields.filter((f) => !isTocField(f.key));
    if (rest.length > 0) sections.push(rest.length === s.fields.length ? s : { ...s, fields: rest });
  }
  return { ...type, sections };
}

/** Map key of one field of one result type (overrides and pending edits). */
export function editKey(resultTypeKey: string, fieldKey: string): string {
  return `${resultTypeKey}\u0000${fieldKey}`;
}

export function countFields(configs: readonly FieldConfig[]): FieldCounts {
  const c = { total: 0, assessed: 0, core: 0, ai: 0, hidden: 0, view: 0, mixed: 0 };
  for (const cfg of configs) {
    const e = effective(cfg);
    c.total++;
    if (e.state === 'assessed') c.assessed++;
    if (e.state === 'hidden') c.hidden++;
    if (e.state === 'view_only') c.view++;
    if (e.core) c.core++;
    if (e.ai) c.ai++;
  }
  return c;
}

const STATE_LABEL: Readonly<Record<FieldState, string>> = Object.fromEntries(
  FIELD_STATES.map((s) => [s.value, s.label]),
) as Record<FieldState, string>;

export function stateLabel(state: FieldState): string {
  return STATE_LABEL[state];
}

/** "View only, was Assessed" / "Assessed, was Hidden; Core on" / "Core turned on; AI helper turned off". */
export function describeChange(from: FieldConfig, to: FieldConfig): string {
  if (from.state !== to.state) {
    const flags = [to.core && 'Core on', to.ai && 'AI helper on'].filter(Boolean).join(', ');
    return `${STATE_LABEL[to.state]}, was ${STATE_LABEL[from.state]}${flags ? '; ' + flags : ''}`;
  }
  const parts: string[] = [];
  if (from.core !== to.core) parts.push(`Core turned ${to.core ? 'on' : 'off'}`);
  if (from.ai !== to.ai) parts.push(`AI helper turned ${to.ai ? 'on' : 'off'}`);
  return parts.join('; ');
}

/** One row of the matrix, ready to render. */
export interface FieldRowVm {
  readonly id: string;
  readonly name: string;
  /** Field documentation from Reporting; empty when it sends none. */
  readonly doc: string;
  readonly required: boolean;
  /** Not required, but Reporting has a rule that makes it required in some cases. */
  readonly conditional: boolean;
  /** Never classified yet (reads hidden). */
  readonly notSet: boolean;
  /** Draft values as shown (pending edits included). */
  readonly config: FieldConfig;
  /** Draft values that apply. */
  readonly effective: FieldConfig;
  readonly active: boolean;
  /** Differs from the published configuration (3px stripe). */
  readonly changed: boolean;
  readonly dim: boolean;
  /** Required in the reporting tool but hidden / view only in QA. */
  readonly requiredHidden: boolean;
  /** Common fields only: the result types this row reaches ("All 9 result types", "8 of 9 result types"). */
  readonly reach?: string;
  /** Common fields only: the result types do not agree on this field; each one's own setting. */
  readonly varies?: readonly FieldTypeValueVm[];
  /** Common fields only: the In QA state differs between result types (nothing is selected). */
  readonly mixedState?: boolean;
  /** Common fields only (F-069): result types with their own setting, kept when the common one changes. */
  readonly exceptions?: number;
  /** Shared fields of a result type (F-069): its value differs from the common setting. */
  readonly exception?: boolean;
  /** Shared fields of a result type (F-069): the common setting ("Assessed, Core"), when there is one. */
  readonly commonLabel?: string;
}

/** What one result type has for a common field ("Policy change: Assessed, Core"). */
export interface FieldTypeValueVm {
  readonly type: string;
  readonly value: string;
}

export function rowVm(f: FieldConfigField, cfg: FieldConfig, notSet: boolean): FieldRowVm {
  const eff = effective(cfg);
  const required = f.requirement === 'required';
  return {
    id: f.key,
    name: fieldLabel(f.key, f.label),
    doc: f.description ?? '',
    required,
    conditional: f.requirement === 'conditional',
    // A conditional field already reads "Conditional" under its name: "Not set yet" under it too only adds noise (F-023).
    notSet: notSet && f.requirement !== 'conditional',
    config: cfg,
    effective: eff,
    active: isActive(cfg.state),
    changed: !sameConfig(eff, effective(fromOptions(f.published))),
    dim: cfg.state === 'hidden',
    requiredHidden: required && cfg.state !== 'assessed',
  };
}

export interface FieldSectionVm {
  readonly id: string;
  readonly name: string;
  readonly open: boolean;
  readonly total: number;
  readonly assessed: number;
  readonly rows: readonly FieldRowVm[];
  /** "Shared fields" of a result type (F-069): its rows that differ from the common setting. */
  readonly exceptions?: number;
}

export interface FieldChangeVm {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  /** "Common fields" group only: the result types this one change applies to (its Undo reverts all of them). */
  readonly typeKeys?: readonly string[];
}

/** Unpublished changes of one result type (a group in the review pop-up). */
export interface FieldChangeGroupVm {
  readonly typeKey: string;
  readonly type: string;
  readonly changes: readonly FieldChangeVm[];
}

/** Picker value of "Common fields" (F-004), and key of its group in the publish review. Never a catalog key. */
export const COMMON_FIELDS = ':common';

// ── Common fields (F-004) ────────────────────────────────────────────────────────────────────────
// Configured once for every result type. There is no "common" in the server: a common field is one
// most result types have (same field key), and a change to it is one draft edit per type that has it.

/** One result type that has a common field, with its own copy of it. */
export interface CommonFieldType {
  readonly typeKey: string;
  readonly type: string;
  readonly field: FieldConfigField;
}

export interface CommonField {
  readonly key: string;
  /** Catalog data of the field (label, documentation, requirement), from the first type that has it. */
  readonly field: FieldConfigField;
  readonly types: readonly CommonFieldType[];
}

export interface CommonSection {
  readonly key: string;
  readonly label: string;
  readonly fields: readonly CommonField[];
}

/**
 * The fields more than half of the result types have, under the section they sit in, in catalog
 * order. Fields of one type (or of a small family, like the innovation ones) stay per type.
 * Nothing is common with a single result type.
 */
export function commonSections(types: readonly FieldConfigResultType[]): readonly CommonSection[] {
  const sections = new Map<string, { key: string; label: string; fields: Map<string, { key: string; field: FieldConfigField; types: CommonFieldType[] }> }>();
  const sectionOf = new Map<string, string>();
  for (const t of types) {
    for (const s of t.sections) {
      for (const f of s.fields) {
        // A field belongs to the section where it is first seen.
        const home = sectionOf.get(f.key) ?? s.key;
        sectionOf.set(f.key, home);
        let section = sections.get(home);
        if (!section) sections.set(home, (section = { key: s.key, label: s.label, fields: new Map() }));
        let common = section.fields.get(f.key);
        if (!common) section.fields.set(f.key, (common = { key: f.key, field: f, types: [] }));
        if (!common.types.some((x) => x.typeKey === t.key)) common.types.push({ typeKey: t.key, type: t.label, field: f });
      }
    }
  }
  return [...sections.values()]
    .map((s) => ({ key: s.key, label: s.label, fields: [...s.fields.values()].filter((f) => f.types.length > 1 && f.types.length * 2 > types.length) }))
    .filter((s) => s.fields.length > 0);
}

/**
 * The setting most of these configurations share (F-069), by at least two and with no tie; null when none stands out.
 * `tieBreak` (the published configurations): on a tie, the leader that is also the published one wins.
 *
 * There is no "common" in the server, so the view reads it from the result types once, when the draft opens, and then
 * moves it only with the changes made in Common fields (`FieldsStore.commonSettings`). Never from the draft as it is
 * edited: two exceptions alike would turn it over (the third type would read as the exception) and a tie would drop it.
 */
export function commonBaseline(configs: readonly FieldConfig[], tieBreak: readonly FieldConfig[] = []): FieldConfig | null {
  const tally: { cfg: FieldConfig; n: number }[] = [];
  for (const cfg of configs.map(effective)) {
    const same = tally.find((t) => sameConfig(t.cfg, cfg));
    if (same) same.n++;
    else tally.push({ cfg, n: 1 });
  }
  const top = Math.max(0, ...tally.map((t) => t.n));
  if (top < 2) return null;
  const leaders = tally.filter((t) => t.n === top);
  if (leaders.length === 1) return leaders[0].cfg;
  const published = tieBreak.length > 0 ? commonBaseline(tieBreak) : null;
  return (published && leaders.find((t) => sameConfig(t.cfg, published))?.cfg) ?? null;
}

/**
 * Whether one result type's setting of a common field is an exception: it differs from the common setting. A field
 * the type never classified (`unset`, reads hidden) is not one: it follows the common setting and a change in Common
 * fields classifies it.
 */
export function isException(cfg: FieldConfig, baseline: FieldConfig | null, unset = false): boolean {
  return !!baseline && !unset && !sameConfig(effective(cfg), baseline);
}

/** A common field across its result types: what they agree on, and whether they agree. */
export interface CommonValue {
  /** null: the result types do not share one In QA state. */
  readonly state: FieldState | null;
  /** On in every result type. */
  readonly core: boolean;
  readonly ai: boolean;
  /** State, Core or AI differ between result types. */
  readonly varies: boolean;
}

/**
 * `baseline`: the field's common setting (F-069); `unset[i]`: `configs[i]` was never classified. The row shows what
 * the types that follow the common setting agree on: its exceptions are listed apart. Without a common setting, what
 * every type agrees on.
 */
export function commonValue(configs: readonly FieldConfig[], baseline: FieldConfig | null = null, unset: readonly boolean[] = []): CommonValue {
  const all = configs.map(effective);
  const first = all[0] ?? UNSET;
  const follow = all.filter((c, i) => !isException(c, baseline, unset[i]));
  const lead = follow[0] ?? UNSET;
  return {
    state: follow.length > 0 && follow.every((c) => c.state === lead.state) ? lead.state : null,
    core: follow.length > 0 && follow.every((c) => c.core),
    ai: follow.length > 0 && follow.every((c) => c.ai),
    varies: all.some((c) => !sameConfig(c, first)),
  };
}

export function countCommon(values: readonly CommonValue[]): FieldCounts {
  const c = { total: 0, assessed: 0, core: 0, ai: 0, hidden: 0, view: 0, mixed: 0 };
  for (const v of values) {
    c.total++;
    if (v.state === 'assessed') c.assessed++;
    if (v.state === 'hidden') c.hidden++;
    if (v.state === 'view_only') c.view++;
    if (v.varies) c.mixed++;
    if (v.core) c.core++;
    if (v.ai) c.ai++;
  }
  return c;
}

/** "All 9 result types" / "8 of 9 result types". */
export function reachLabel(reached: number, total: number): string {
  return reached === total ? `All ${total} result types` : `${reached} of ${total} result types`;
}

export function typeValue(cfg: FieldConfig): string {
  const e = effective(cfg);
  return [STATE_LABEL[e.state], e.core && 'Core', e.ai && 'AI'].filter(Boolean).join(', ');
}

/**
 * One row of the Common fields matrix. `configs` follow `common.types` (draft as shown, pending
 * edits included). Core and AI can only be set once every result type is Assessed.
 */
export function commonRowVm(
  common: CommonField,
  configs: readonly FieldConfig[],
  notSet: boolean,
  totalTypes: number,
  baseline: FieldConfig | null = null,
  unset: readonly boolean[] = [],
): FieldRowVm {
  const f = common.field;
  const value = commonValue(configs, baseline, unset);
  const required = f.requirement === 'required';
  const shown: FieldConfig = { state: value.state ?? 'hidden', core: value.core, ai: value.ai };
  return {
    id: f.key,
    name: fieldLabel(f.key, f.label),
    doc: f.description ?? '',
    required,
    conditional: f.requirement === 'conditional',
    notSet: notSet && f.requirement !== 'conditional',
    config: shown,
    effective: shown,
    active: value.state === 'assessed',
    changed: common.types.some((t, i) => !sameConfig(effective(configs[i]), effective(fromOptions(t.field.published)))),
    dim: value.state === 'hidden',
    // While the types disagree the row already says so; the warning is for a field no type assesses.
    requiredHidden: required && value.state !== null && value.state !== 'assessed',
    reach: reachLabel(common.types.length, totalTypes),
    varies: value.varies ? common.types.map((t, i) => ({ type: t.type, value: typeValue(configs[i]) })) : undefined,
    mixedState: value.state === null,
    exceptions: value.varies && baseline ? configs.filter((c, i) => isException(c, baseline, unset[i])).length : undefined,
  };
}

/**
 * Publish bar and review: a common field changed the same way in several result types is ONE change, listed first
 * under "Common fields" with the result types it applies to. Own fields stay under their result type, and so do the
 * types of a common field whose change differs from the one most of them share, and the types that are an exception
 * to its common setting (`isTypeException`, F-069). Only how changes are counted and
 * listed: the server still gets and publishes one item per result type. "218 unpublished changes" (QA Lead, 1-dic-2026).
 */
export function groupChanges(
  perType: readonly FieldChangeGroupVm[],
  common: readonly CommonField[],
  isTypeException: (typeKey: string, fieldKey: string) => boolean = () => false,
): FieldChangeGroupVm[] {
  const grouped = new Set<string>();
  const rows: FieldChangeVm[] = [];
  for (const f of common) {
    const byDescription = new Map<string, { change: FieldChangeVm; typeKeys: string[] }>();
    for (const g of perType) {
      const change = g.changes.find((c) => c.id === f.key);
      // An exception is that type's own change, even when another type made the same one (F-069): its Undo is its own.
      if (!change || isTypeException(g.typeKey, f.key)) continue;
      const same = byDescription.get(change.description) ?? { change, typeKeys: [] };
      same.typeKeys.push(g.typeKey);
      byDescription.set(change.description, same);
    }
    // The change most of its result types share (first one on a tie); a change in a single type stays an exception.
    let shared: { change: FieldChangeVm; typeKeys: string[] } | null = null;
    for (const same of byDescription.values()) if (!shared || same.typeKeys.length > shared.typeKeys.length) shared = same;
    if (!shared || shared.typeKeys.length < 2) continue;
    for (const typeKey of shared.typeKeys) grouped.add(editKey(typeKey, f.key));
    rows.push({ id: f.key, name: shared.change.name, description: `${shared.change.description} · ${shared.typeKeys.length} result types`, typeKeys: shared.typeKeys });
  }
  const types = perType
    .map((g) => ({ ...g, changes: g.changes.filter((c) => !grouped.has(editKey(g.typeKey, c.id))) }))
    .filter((g) => g.changes.length > 0);
  return rows.length > 0 ? [{ typeKey: COMMON_FIELDS, type: 'Common fields', changes: rows }, ...types] : types;
}
