import { RoleName } from '../../../core/auth/auth.models';
import { roleCovers } from '../../../core/access/role-definitions';
import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { rxResource, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { map } from 'rxjs';
import { AssessmentApi } from '../../../core/api/assessment-api';
import { QaStatus } from '../../../core/api/assessment.models';
import { CyclesApi } from '../../../core/api/cycles-api';
import { StepAudience, StepState } from '../../../core/api/cycles.models';
import { AuthSession } from '../../../core/auth/auth-session';
import { toApiError } from '../../../core/http/api-envelope';
import { OvAssessorLoad } from './ov-assessor-load';
import { NextItemsVm, OvNextItems } from './ov-next-items';
import { OvRanked, RankedVm } from './ov-ranked';
import { OVERVIEW_SAMPLE_BLOCKS, OvSample } from './ov-sample';
import { OvSplit, SplitVm } from './ov-split';
import { OvLink, OvYourWork, YourWorkVm } from './ov-your-work';
import {
  LEAD_BY_PROGRAM,
  LEAD_TOP_FIELDS,
  ME_ASSESSOR,
  MY_COMMENT_OUTCOMES,
  MY_TOP_FIELDS,
  OVERVIEW_ROLES,
  OverviewRole,
  PPU_NEXT_SHOWN,
  PPU_QUEUE,
  QueueItem,
  TPB_NEXT,
} from './overview-roles.mock';
import { CycleHeroVm, OvCycleHero, RoundStepVm, RoundVm } from './ov-cycle-hero';
import { OvPace, PaceVm } from './ov-pace';
import { PROGRAMS, RESULTS, qaStage } from '../results/results.mock';
import { QaButtonImports, QaLoadingImports, QaMultiSelect, QaScopeCardImports, QaSelectImports, QaSelectOption, QaStateCard } from '../../../ui';
import { OvStages, StageStatus, TimelineStagesVm } from './ov-stages';
import { OvTimelineDates, TimelineDatesVm, timelineDatesVm } from './ov-timeline-dates';
import { LaneStepState, OvTimelineLanes, TimelineLaneVm } from './ov-timeline-lanes';
import { OvTypeProgress, TypeProgressVm } from './ov-type-progress';
import { fmt, parseDate, shortDate, timelineInfo } from './overview-calc';
import {
  AUDIENCE_CRITERIA,
  AUDIENCE_SHORT,
  OvData,
  OvRow,
  OvTimeline,
  ROLE_AUDIENCE,
  inRoleRound,
  isPendingFor,
  ReviewRole,
  currentStep,
  laneNote,
  laneWarn,
  daysLeftText,
  daysUntil,
  heroCounts,
  inQa,
  loadAdmin,
  loadRole,
  shortDay,
  stepProgress,
  typeRows,
  whenText,
} from './overview-live';
import { ASSESSOR_LOAD, PACE, PHASE_NAMES, TIMELINES, Timeline } from './overview.mock';

/**
 * What the QA admin calls each kind of timeline (María Julia, 2026-10-27; Juanpa, 2026-10-28): the official
 * timeline is the "Main batch" and sub-timelines are "Complementary batches". Display only.
 */
const kindLabel = (t: OvTimeline) => (t.kind === 'official' ? 'Main batch' : 'Complementary batch');

/** Sort key: the open step's closing moment, else the next opening, so live timelines closing soonest come first. */
const closesKey = (t: OvTimeline) => currentStep(t)?.closesAt ?? t.steps.find((s) => s.state === 'upcoming')?.opensAt ?? '9999';

const LANE_STATE: Readonly<Record<StepState, LaneStepState>> = { closed: 'done', in_progress: 'active', upcoming: 'future' };

/** Hero step number (1 Assessors … 5 PPU) → its audience, to keep only the steps the timelines in view use. */
const AUDIENCE_OF_STEP: Readonly<Record<number, StepAudience>> = { 1: 'assessors', 2: 'programs', 3: 'lead_assessors', 4: 'tpb', 5: 'ppu' };

const REVIEW_ROLE: Readonly<Partial<Record<OverviewRole, ReviewRole>>> = { assessor: 'ASSESSOR', lead: 'LEAD_ASSESSOR', tpb: 'TPB', ppu: 'PPU' };

/** "Your work" wording per role; each row counts results in those statuses, and its link filters Results by all of them. */
const ROLE_COPY: Readonly<
  Record<ReviewRole, { one: string; many: string; done: string; action: string; rows: readonly { label: string; statuses: readonly QaStatus[] }[] }>
> = {
  ASSESSOR: {
    one: 'result to assess', many: 'results to assess', done: 'assessed', action: 'Continue reviewing',
    rows: [
      { label: 'Pending', statuses: ['pending'] },
      { label: 'Assessed', statuses: ['assessed'] },
      { label: 'With the program', statuses: ['returned_to_program', 'clarification_requested'] },
      { label: 'Quality assessed', statuses: ['quality_assessed'] },
    ],
  },
  LEAD_ASSESSOR: {
    one: 'result to review', many: 'results to review', done: 'reviewed', action: 'Review the next one',
    rows: [
      { label: 'Pending your review', statuses: ['pending'] },
      { label: 'Escalated to TPB', statuses: ['pending_tpb_review'] },
      { label: 'Quality assessed', statuses: ['quality_assessed'] },
    ],
  },
  TPB: {
    one: 'result to decide', many: 'results to decide', done: 'decided', action: 'Decide the next one',
    rows: [
      { label: 'To decide', statuses: ['pending_tpb_review'] },
      { label: 'Sent to PPU', statuses: ['pending_ppu'] },
      { label: 'Quality assessed', statuses: ['quality_assessed'] },
    ],
  },
  PPU: {
    one: 'result to close', many: 'results to close', done: 'closed', action: 'Close the next one',
    rows: [
      { label: 'Pending PPU', statuses: ['pending_ppu'] },
      { label: 'Unresolved', statuses: ['unresolved'] },
      { label: 'Quality assessed', statuses: ['quality_assessed'] },
    ],
  },
};

/** Chips under the filters, in this order. */
type FilterKey = 'program' | 'type';
const FILTER_LABELS: Readonly<Record<FilterKey, string>> = { program: 'Science program', type: 'Result type' };

/** A comma-separated query param as a list (?program=12,15): each value once. */
const listParam = (value: string | null): readonly string[] => [...new Set((value ?? '').split(',').map((v) => v.trim()).filter(Boolean))];

/** A filter list as asked, until the data is loaded; then only the values the data has. */
const keepKnown = (want: readonly string[], ready: boolean, ids: readonly string[]): readonly string[] =>
  ready ? want.filter((v) => ids.includes(v)) : want;

const uniqueBy = <T>(list: readonly T[], key: (x: T) => string): T[] => [...new Map(list.map((x) => [key(x), x])).values()];

// ---------- Prototype figures for the "Sample" blocks (pace and assessor load: no endpoint has them yet) ----------
const SAMPLE_LIVE: readonly Timeline[] = TIMELINES.filter((b) => b.status === 'Live');
const inAssessorsStep = (b: Timeline) => timelineInfo(b).when === 'closes' && timelineInfo(b).phase.name === PHASE_NAMES[0];
/** The prototype assessor's share of the assessors' step, for "Your pace". */
const ME_SHARE = (() => {
  const names = new Set(SAMPLE_LIVE.filter(inAssessorsStep).map((b) => b.name));
  const all = RESULTS.filter((r) => qaStage(r) && names.has(r.batch));
  return all.length ? all.filter((r) => r.assessor === ME_ASSESSOR).length / all.length : 0;
})();

/** Pace series of the prototype's open steps; `onlyAssessorsStep` keeps the assessors' step alone. */
function samplePace(assessorShare: number, onlyAssessorsStep: boolean): PaceVm[] {
  return PACE.flatMap((s) => {
    const b = SAMPLE_LIVE.find((t) => t.id === s.timelineId);
    if (!b) return [];
    const info = timelineInfo(b);
    const start = parseDate(info.phase.start);
    const end = parseDate(info.phase.end);
    if (info.when !== 'closes' || !start || !end || info.state.kind !== 'active') return [];
    const byAssessor = info.phase.name === PHASE_NAMES[0];
    if (onlyAssessorsStep && !byAssessor) return [];
    const f = byAssessor ? assessorShare : 1;
    const target = Math.round(info.state.of * f);
    if (target <= 0) return [];
    return [{
      id: b.id,
      label: `${b.name} · Step ${info.step}`,
      target,
      done: s.done.map((v) => Math.round(v * f)),
      span: Math.round((end.getTime() - start.getTime()) / 864e5),
      startLabel: shortDate(info.phase.start),
      endLabel: shortDate(info.phase.end),
      byAssessor,
    }];
  })
    // Behind: the last week's pace would not get through the step before it closes.
    .map((p) => {
      const today = p.done.length - 1;
      const back = Math.min(7, today);
      const perDay = back ? (p.done[today] - p.done[today - back]) / back : 0;
      const daysLeft = Math.max(0, p.span - today);
      return { p, behind: p.done[today] + perDay * daysLeft < p.target, daysLeft };
    })
    .sort((a, b) => Number(b.behind) - Number(a.behind) || a.daysLeft - b.daysLeft)
    .map(({ p }) => p);
}

/** Overview of each assigned role; a PROGRAM user has no Overview of their own here. */
const ROLE_OF: Readonly<Record<RoleName, OverviewRole | null>> = {
  ADMIN: 'admin',
  ASSESSOR: 'assessor',
  LEAD_ASSESSOR: 'lead',
  TPB: 'tpb',
  PPU: 'ppu',
  PROGRAM: null,
};

/**
 * Overview of the QA Platform. The QA admin (María Julia) gets the dashboard where each block answers one of her
 * questions; the assessor, lead assessor, TPB and PPU get "Your work" and a few figures of their own.
 */
@Component({
  selector: 'qa-overview-view',
  imports: [
    QaButtonImports,
    QaScopeCardImports,
    QaSelectImports,
    QaMultiSelect,
    OvCycleHero,
    OvTimelineLanes,
    OvTimelineDates,
    OvStages,
    OvPace,
    OvTypeProgress,
    OvAssessorLoad,
    OvYourWork,
    OvSplit,
    OvRanked,
    OvNextItems,
    OvSample,
    QaLoadingImports,
    QaStateCard,
  ],
  templateUrl: './overview-view.html',
  host: { class: 'block' },
})
export class OverviewView {
  private readonly session = inject(AuthSession);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  /** The blocks with no endpoint yet (prototype figures, "Sample" tag): hidden unless the token turns them on. */
  protected readonly showSamples = inject(OVERVIEW_SAMPLE_BLOCKS);

  /** Page title: greets the signed-in user by first name, or plainly when the profile has none. */
  protected readonly greeting = computed(() => {
    const name = this.session.user()?.firstName?.trim();
    return name ? `Welcome back, ${name}` : 'Welcome back';
  });

  // ---------- Role (Juanpa, 2026-11-11) ----------
  private readonly routeRole = toSignal(this.route.queryParamMap.pipe(map((p) => p.get('as'))), { initialValue: null });
  /**
   * Who the Overview is for. The QA admin keeps the full dashboard; the assessor, lead assessor, TPB and PPU see
   * "Your work" and a few figures of their own. Design preview: picked with "Viewing as" (?as=assessor|lead|tpb|ppu).
   * TODO(api): take it from the signed-in user's assignments; keep the menu only for people with several roles.
   */
  /**
   * The Overviews the signed-in user may see: one per role they hold (23-nov demo: an assessor must not see the
   * admin's figures). Several roles → "Viewing as" picks among them; one role → no menu. F-036: a Lead assessor also
   * works step 1, so the Lead grant gives the Assessor Overview too (first, while it is the step they work first).
   */
  protected readonly roleOptions = computed<readonly QaSelectOption[]>(() => {
    const roles = Object.keys(ROLE_OF) as RoleName[];
    const held = new Set(
      (this.session.user()?.assignments ?? []).flatMap((a) => roles.filter((r) => roleCovers(a.role, r)).map((r) => ROLE_OF[r])),
    );
    const own = OVERVIEW_ROLES.filter((r) => held.has(r.value));
    return own.length ? own : OVERVIEW_ROLES.filter((r) => r.value === 'assessor');
  });
  /** The user's own first role (admin first), unless the URL picks another role they hold (?as=…). */
  protected readonly role = computed<OverviewRole>(() => {
    const own = this.roleOptions();
    return (own.find((r) => r.value === this.routeRole()) ?? own[0]).value as OverviewRole;
  });

  protected setRole(value: string | null): void {
    this.programs.set([]);
    this.types.set([]);
    this.timeline.set('all');
    this.syncUrl(value && value !== this.roleOptions()[0]?.value ? value : null);
  }

  /** The admin follows the whole of QA; every other role, what needs them. */
  protected readonly subtitle = computed(() =>
    this.role() === 'admin' ? 'Here’s how QA is going today.' : 'Here’s what needs you today.',
  );

  // ---------- Real data (30-nov-2026): the active cycle's timelines and their worklist rows ----------
  private readonly cyclesApi = inject(CyclesApi);
  private readonly assessmentApi = inject(AssessmentApi);

  /** The reviewing role of the Overview on screen, as the API names it (null for the admin). */
  private readonly reviewRole = computed<ReviewRole | null>(() => REVIEW_ROLE[this.role()] ?? null);

  protected readonly data = rxResource({
    params: () => ({ role: this.reviewRole() }),
    stream: ({ params }) => (params.role ? loadRole(this.assessmentApi, params.role) : loadAdmin(this.cyclesApi, this.assessmentApi)),
  });
  private readonly loaded = computed<OvData>(() => (this.data.hasValue() ? this.data.value() : { timelines: [], rows: [] }));
  /** First load still running: the real blocks show their skeleton. */
  protected readonly loading = computed(() => this.data.isLoading() && !this.data.hasValue());
  protected readonly loadError = computed(() => (this.data.error() ? toApiError(this.data.error()).message : null));
  protected reload(): void {
    this.data.reload();
  }

  // ---------- Timelines ----------
  /** Timelines that are not finished: main batch first, then live by closing date, then the rest. */
  protected readonly timelines = computed(() =>
    [...this.loaded().timelines].sort(
      (x, y) =>
        Number(x.kind !== 'official') - Number(y.kind !== 'official') ||
        Number(x.status !== 'live') - Number(y.status !== 'live') ||
        closesKey(x).localeCompare(closesKey(y)),
    ),
  );
  /** Live timelines, the ones with results in QA. */
  private readonly live = computed(() => this.timelines().filter((t) => t.status === 'live'));
  private readonly rowsOf = (id: number, rows: readonly OvRow[]) => rows.filter((r) => r.timelineId === id);

  // ---------- Filters: they set what every block counts (agreed with María Julia and Ángel, 2026-10-27) ----------
  /**
   * The filters live in the URL (?timeline=&program=&type=, replaceUrl), next to "Viewing as" (?as=): the view is
   * created again on every visit, so Back from Results comes back filtered as it was left (UX-06). Read once here.
   */
  private readonly urlFilters = (() => {
    const p = this.route.snapshot.queryParamMap;
    return { timeline: p.get('timeline') || 'all', programs: listParam(p.get('program')), types: listParam(p.get('type')) };
  })();
  /** The data has loaded: from then on a filter value the data does not have (old link, finished timeline) is dropped. */
  private readonly ready = computed(() => this.data.hasValue());

  /** "Viewing All timelines ⌄": all live timelines together, or one of them (its id). */
  protected readonly timeline = linkedSignal<{ ready: boolean; ids: readonly string[] }, string>({
    source: () => ({ ready: this.ready(), ids: this.live().map((t) => String(t.id)) }),
    computation: ({ ready, ids }, prev) => {
      const want = prev?.value ?? this.urlFilters.timeline;
      return !ready || want === 'all' || ids.includes(want) ? want : 'all';
    },
  });
  protected readonly programs = linkedSignal<{ ready: boolean; ids: readonly string[] }, readonly string[]>({
    source: () => ({ ready: this.ready(), ids: this.programRefs().map((p) => String(p.id)) }),
    computation: ({ ready, ids }, prev) => keepKnown(prev?.value ?? this.urlFilters.programs, ready, ids),
  });
  protected readonly types = linkedSignal<{ ready: boolean; ids: readonly string[] }, readonly string[]>({
    source: () => ({ ready: this.ready(), ids: this.typeRefs().map((t) => t.key) }),
    computation: ({ ready, ids }, prev) => keepKnown(prev?.value ?? this.urlFilters.types, ready, ids),
  });

  protected setTimeline(value: string | null): void {
    this.timeline.set(value ?? 'all');
    this.syncUrl();
  }

  protected setPrograms(value: readonly string[]): void {
    this.programs.set(value);
    this.syncUrl();
  }

  protected setTypes(value: readonly string[]): void {
    this.types.set(value);
    this.syncUrl();
  }

  /** Writes the filters to the URL without a history entry; `as` ("Viewing as") travels with them, never lost. */
  private syncUrl(as: string | null = this.routeRole()): void {
    const timeline = this.timeline();
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        as,
        timeline: timeline === 'all' ? null : timeline,
        program: this.programs().join(',') || null,
        type: this.types().join(',') || null,
      },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  protected readonly timelineOptions = computed<readonly QaSelectOption[]>(() => [
    { value: 'all', label: 'All timelines', count: fmt(inQa(this.loaded().rows).length) },
    ...this.live().map((t) => ({
      value: String(t.id),
      label: t.name,
      group: t.kind === 'official' ? 'Main batch' : 'Complementary batches',
      tag: t.kind === 'official' ? 'Main' : undefined,
      count: fmt(inQa(this.rowsOf(t.id, this.loaded().rows)).length),
    })),
  ]);
  /** Under the timeline in the context card. */
  protected readonly scopeMeta = computed(() => {
    if (this.loading()) return null;
    const t = this.picked();
    if (!t) return `All ${this.live().length} live ${this.live().length === 1 ? 'timeline' : 'timelines'} of the active cycle`;
    return `${kindLabel(t)} · Live`;
  });
  /** Big number at the right of the context card: the results of the chosen timeline(s). */
  protected readonly scopeCount = computed(() => {
    const count = this.timelineOptions().find((o) => o.value === this.timeline())?.count;
    return count === undefined ? null : String(count);
  });

  /** Programs and result types present in the results loaded (values: CLARISA id, type key). */
  private readonly programRefs = computed(() => uniqueBy(this.loaded().rows.map((r) => r.program), (p) => String(p.id)).sort((a, b) => a.code.localeCompare(b.code)));
  private readonly typeRefs = computed(() => uniqueBy(this.loaded().rows.map((r) => r.type), (t) => t.key).sort((a, b) => a.label.localeCompare(b.label)));
  protected readonly programOptions = computed(() => this.programRefs().map((p) => ({ value: String(p.id), label: `${p.code} ${p.name}` })));
  protected readonly typeOptions = computed(() => this.typeRefs().map((t) => ({ value: t.key, label: t.label })));

  protected readonly applied = computed(() => {
    const codes = new Map(this.programRefs().map((p) => [String(p.id), p.code]));
    const labels = new Map(this.typeRefs().map((t) => [t.key, t.label]));
    const values: Record<FilterKey, readonly string[]> = {
      program: this.programs().map((v) => codes.get(v) ?? v),
      type: this.types().map((v) => labels.get(v) ?? v),
    };
    return (Object.keys(FILTER_LABELS) as FilterKey[])
      .filter((k) => values[k].length > 0)
      .map((k) => ({ key: k, label: FILTER_LABELS[k], values: values[k].join(', ') }));
  });

  protected clearFilter(key: FilterKey): void {
    if (key === 'program') this.programs.set([]);
    else this.types.set([]);
    this.syncUrl();
  }

  protected clearAll(): void {
    this.programs.set([]);
    this.types.set([]);
    this.syncUrl();
  }

  /** The timeline picked in "Viewing", or null for all of them. */
  private readonly picked = computed(() => this.live().find((t) => String(t.id) === this.timeline()) ?? null);

  /** Results that pass the program and type filters (in any timeline). */
  private readonly matching = computed(() => {
    const programs = this.programs();
    const types = this.types();
    return this.loaded().rows.filter(
      (r) => (!programs.length || programs.includes(String(r.program.id))) && (!types.length || types.includes(r.type.key)),
    );
  });

  /** The same, narrowed to the timeline picked. */
  private readonly inView = computed(() => {
    const one = this.picked();
    return one ? this.matching().filter((r) => r.timelineId === one.id) : this.matching();
  });

  /** A timeline with no results yet whose scope can hold the programs and types picked. */
  private covers(t: OvTimeline): boolean {
    const programs = this.programs();
    const types = this.types();
    return (
      (!programs.length || t.allPrograms || t.programIds.some((id) => programs.includes(String(id)))) &&
      (!types.length || t.allResultTypes || t.resultTypeKeys.some((k) => types.includes(k)))
    );
  }

  /**
   * Timelines the blocks show: the one picked (or all), and only those with results that pass the filters, so the
   * Timelines block and the counts below always add up. A timeline with no results yet is kept when its scope fits.
   */
  private readonly shown = computed(() => {
    const all = this.loaded().rows;
    return this.timelines().filter(
      (t) =>
        (this.timeline() === 'all' || String(t.id) === this.timeline()) &&
        (this.rowsOf(t.id, all).length ? this.rowsOf(t.id, this.matching()).length > 0 : this.covers(t)),
    );
  });

  /** The filters as Results query params, so a count clicked opens Results with the same filters. */
  protected readonly query = computed(() => {
    const one = this.picked() ?? (this.live().length === 1 ? this.live()[0] : null);
    return {
      timeline: one ? String(one.id) : null,
      program: this.programs().join(',') || null,
      type: this.types().join(',') || null,
    };
  });

  /** "All programs" · "SP02, SP05" · "SP02 · Knowledge product": who a timeline covers. */
  private scopeText(t: OvTimeline): string {
    const codes = new Map(this.programRefs().map((p) => [p.id, p.code]));
    const labels = new Map(this.typeRefs().map((x) => [x.key, x.label]));
    const programs = t.allPrograms
      ? 'All programs'
      : t.programIds.length <= 4
        ? t.programIds.map((id) => codes.get(id) ?? `#${id}`).join(', ')
        : `${t.programIds.length} programs`;
    if (t.allResultTypes) return programs;
    const types = t.resultTypeKeys.length <= 2 ? t.resultTypeKeys.map((k) => labels.get(k) ?? k).join(', ') : `${t.resultTypeKeys.length} result types`;
    return `${programs} · ${types}`;
  }

  // ---------- Hero: the whole cycle at a glance ----------
  protected readonly hero = computed<CycleHeroVm>(() => {
    const one = this.picked();
    const c = heroCounts(this.inView());
    const used = new Set((one ? [one] : this.shown()).flatMap((t) => t.steps.map((s) => s.audience)));
    const live = this.shown().filter((t) => t.status === 'live').length;
    const now = one && currentStep(one);
    const round = (id: RoundVm['id'], title: string, who: string, steps: readonly RoundStepVm[]): RoundVm => {
      // A step the timelines in view do not use is left out, unless it holds results (F-056: a round-2 pending in a
      // timeline with no Lead step), so Round 1 + Round 2 + Quality assessed always add up to the total.
      const kept = steps.filter((s) => used.has(AUDIENCE_OF_STEP[s.n]) || s.stages.some((x) => x.n > 0));
      return { id, title, who, total: fmt(kept.reduce((a, s) => a + s.stages.reduce((b, x) => b + x.n, 0), 0)), steps: kept };
    };
    const stage = (key: string, label: string, n: number, color: string, status: string | null) => ({ key, label, n, count: fmt(n), color, status });
    return {
      detail: one
        ? now
          ? `, Step ${one.steps.indexOf(now) + 1} of ${one.steps.length} · closes ${shortDay(now.closesAt)}`
          : `, ${whenText(one).toLowerCase()}`
        : `, from ${live} live ${live === 1 ? 'timeline' : 'timelines'}`,
      query: this.query(),
      total: fmt(c.total),
      rounds: [
        round('r1', 'Round 1', 'Assessors and science programs', [
          {
            n: 1,
            name: AUDIENCE_SHORT.assessors,
            stages: [
              // F-056: Results has no round filter, so while a round-2 pending exists `?status=pending` would list both
              // rounds and not match this round-1 count: the row is then not a link.
              stage('pending', 'Pending', c.pending, 'bg-(--surface-6)', c.leadPending ? null : 'pending'),
              stage('assessed', 'Assessed', c.assessed, 'bg-(--chart-1)', 'assessed'),
              // FR-9: only the Admin's worklist carries it; hidden at 0 so the other roles never see the stage.
              ...(c.notFinished ? [stage('not-finished', 'Not finished in round 1', c.notFinished, 'bg-(--st-editing-fg)', 'not_finished')] : []),
            ],
          },
          {
            n: 2,
            name: AUDIENCE_SHORT.programs,
            stages: [
              stage('returned', 'With the program', c.withProgram, 'bg-(--chart-1)', 'returned_to_program'),
              // R1-10: programs can no longer ask (14 Dec); hidden at 0 so only stored clarifications still show.
              ...(c.clarification ? [stage('clarification', 'Clarification requested', c.clarification, 'bg-(--chart-2)', 'clarification_requested')] : []),
            ],
          },
        ]),
        round('r2', 'Round 2', 'Lead assessors, third-party brokers and PPU', [
          // F-056: a round-2 pending waits for the lead assessor. Shown when the timelines use the Lead step (at 0 too)
          // or when it holds results; not a link, since Results cannot filter `pending` by round.
          { n: 3, name: AUDIENCE_SHORT.lead_assessors, stages: [stage('lead-pending', 'Pending lead assessor review', c.leadPending, 'bg-(--surface-6)', null)] },
          { n: 4, name: AUDIENCE_SHORT.tpb, stages: [stage('tpb-pending', 'Pending third-party review', c.tpbPending, 'bg-(--chart-1)', 'pending_tpb_review')] },
          {
            n: 5,
            name: AUDIENCE_SHORT.ppu,
            stages: [
              stage('ppu-pending', 'Pending PPU', c.ppuPending, 'bg-(--chart-2)', 'pending_ppu'),
              stage('unresolved', 'Unresolved', c.unresolved, 'bg-(--st-editing-fg)', 'unresolved'),
            ],
          },
        ]),
      ],
      final: { count: fmt(c.qa), pct: c.total ? Math.round((c.qa / c.total) * 100) : 0 },
    };
  });

  // ---------- Timelines list ----------
  /** The timelines the filters show, with the counts of the results that pass the filters. */
  protected readonly lanes = computed<TimelineLaneVm[]>(() =>
    this.shown().map((t) => {
      const rows = this.rowsOf(t.id, this.matching());
      const now = currentStep(t);
      const p = stepProgress(t, rows);
      return {
        id: String(t.id),
        name: t.name,
        meta: [kindLabel(t), this.scopeText(t), t.status === 'live' ? `${fmt(inQa(rows).length)} results` : t.status === 'scheduled' ? 'Not loaded yet' : 'Waiting for load'],
        scheduled: t.status === 'scheduled',
        steps: t.steps.map((s) => ({ state: LANE_STATE[s.state], label: s.audience ? AUDIENCE_SHORT[s.audience] : s.name, title: s.name })),
        step: now ? t.steps.indexOf(now) + 1 : null,
        whenText: whenText(t),
        progress: p && { done: fmt(p.done), of: fmt(p.of), pct: p.pct },
        note: laneNote(t),
        warn: laneWarn(t),
      };
    }),
  );

  /** F-096: the read-only "Timeline" card: the same timelines as the lanes, with every step and its dates. */
  protected readonly timelineDates = computed<TimelineDatesVm[]>(() => timelineDatesVm(this.shown()));

  // ---------- Stages of one timeline (pop-up) ----------
  /** Timeline whose stages pop-up is open (kept while it animates out). */
  private readonly stagesId = signal<string | null>(null);
  protected readonly stagesOpen = signal(false);

  protected readonly stagesData = computed<TimelineStagesVm | null>(() => {
    const t = this.timelines().find((x) => String(x.id) === this.stagesId());
    if (!t) return null;
    const rows = this.rowsOf(t.id, this.loaded().rows);
    const p = stepProgress(t, rows);
    return {
      name: t.name,
      meta: `${kindLabel(t)}, ${fmt(inQa(rows).length)} results`,
      rows: t.steps.map((s, i) => {
        const status: StageStatus = s.state === 'closed' ? 'Completed' : s.state === 'upcoming' ? 'Not started' : 'In progress';
        const mine = s.state === 'in_progress' && p;
        return {
          n: i + 1,
          name: s.name,
          criterion: s.audience ? AUDIENCE_CRITERIA[s.audience] : '',
          dates: `${shortDay(s.opensAt)} – ${shortDay(s.closesAt)}`,
          status,
          progress: mine ? { pct: p.pct, done: fmt(p.done), of: fmt(p.of), left: fmt(p.of - p.done) } : null,
          summary: '',
        };
      }),
    };
  });

  // ---------- Sample blocks: no endpoint answers them yet, so they keep the prototype's figures (tag "Sample") ----------
  /** "Assessor ⌄" in Assessment pace, for the assessors' step only. */
  protected readonly paceAssessor = signal('');
  protected readonly assessorOptions: readonly QaSelectOption[] = [
    { value: '', label: 'All assessors' },
    ...ASSESSOR_LOAD.map((a) => ({ value: a.name, label: a.name })),
  ];
  /** Share of the assessors' work done by the assessor picked (1 for all). TODO(api): daily history per assessor. */
  private readonly assessorShare = computed(() => {
    const a = ASSESSOR_LOAD.find((x) => x.name === this.paceAssessor());
    const all = ASSESSOR_LOAD.reduce((n, x) => n + x.done + x.left, 0);
    return a && all ? (a.done + a.left) / all : 1;
  });

  /** One entry per open step with history: behind pace first, soonest close first. TODO(api): daily history. */
  protected readonly pace = computed<PaceVm[]>(() => samplePace(this.assessorShare(), false));

  /** Sample: every timeline in the prototype's assessors' step. TODO(api): open assignments per assessor. */
  protected readonly assessorLoad = ASSESSOR_LOAD;
  protected readonly loadScope = `Timelines in the assessors' step: ${SAMPLE_LIVE.filter(inAssessorsStep).map((b) => b.name).join(', ')}`;

  // ---------- Overview by role: what needs each reviewing role (real worklist, 30-nov-2026) ----------
  /**
   * The step a role works in: the open one if any timeline has it open ("Closes 23 Jul (4 days left)"), else the next
   * one to open ("Opens 29 Jul").
   */
  private roleStep(role: ReviewRole): { readonly step: string; readonly when: string; readonly urgent: boolean } {
    const short = AUDIENCE_SHORT[ROLE_AUDIENCE[role]];
    const steps = this.timelines().flatMap((t) => t.steps.map((s) => ({ t, s })));
    const open = steps.filter((x) => x.s.state === 'in_progress').sort((x, y) => x.s.closesAt.localeCompare(y.s.closesAt));
    if (open.length) {
      const { t, s } = open[0];
      const days = daysUntil(s.closesAt);
      const where = open.length === 1 ? t.name : `${open.length} timelines`;
      const first = open.length === 1 ? 'Closes' : `${t.name} closes`;
      return { step: `${short} · ${where}`, when: `${first} ${shortDay(s.closesAt)} (${daysLeftText(days)})`, urgent: days <= 3 };
    }
    const next = steps.filter((x) => x.s.state === 'upcoming').sort((x, y) => x.s.opensAt.localeCompare(y.s.opensAt))[0];
    return next
      ? { step: `${short} · ${next.t.name}`, when: `Opens ${shortDay(next.s.opensAt)}`, urgent: false }
      : { step: short, when: this.timelines().length ? 'No open timeline uses this step' : 'You are not assigned to a live timeline', urgent: false };
  }

  protected readonly yourWork = computed<YourWorkVm | null>(() => {
    const role = this.reviewRole();
    if (!role || this.loading()) return null;
    // F-056: a Lead's worklist lists both rounds (F-036); each role counts only the rows of its own round.
    const all = inQa(this.loaded().rows);
    const rows = all.filter((r) => inRoleRound(role, r));
    // Statuses the other round holds too: Results has no round filter, so a link would list more than the row counts.
    const elsewhere = new Set(all.filter((r) => !inRoleRound(role, r)).map((r) => r.status));
    const todo = rows.filter((r) => isPendingFor(role, r));
    const done = rows.length - todo.length;
    const copy = ROLE_COPY[role];
    // One timeline: Results opens on it. Several: Results opens on its default timeline.
    const single = this.timelines().length === 1 ? String(this.timelines()[0].id) : null;
    const results = (status: string | null): OvLink => ({ path: ['/results'], query: { timeline: single, status } });
    const count = (statuses: readonly QaStatus[]) => rows.filter((r) => statuses.includes(r.status)).length;
    const next = todo.find((r) => r.open) ?? todo[0];
    return {
      count: fmt(todo.length),
      noun: todo.length === 1 ? copy.one : copy.many,
      ...this.roleStep(role),
      progress: rows.length ? { done, of: rows.length, label: copy.done } : null,
      // The row counts every status it names, so its link filters by all of them (?status=a,b; UX-28). No link while
      // the other round holds one of them (F-056): the count would not match what Results lists.
      rows: copy.rows.map((r) => ({
        label: r.label,
        count: fmt(count(r.statuses)),
        link: r.statuses.some((s) => elsewhere.has(s)) ? null : results(r.statuses.join(',')),
      })),
      action: next
        ? { label: copy.action, link: { path: ['/results', String(next.code)], query: { timeline: String(next.timelineId), round: next.round ? String(next.round) : null } } }
        : { label: 'Open your results', link: results(null) },
    };
  });

  /** Assessor: their own pace in the assessors' step. Sample: TODO(api) their daily history. */
  protected readonly myPace = computed<PaceVm[]>(() => samplePace(ME_SHARE, true));
  /** Their results by type, from their own worklist, in their role's round (F-056: a Lead's lists both, F-036). */
  protected readonly myTypes = computed<TypeProgressVm[]>(() => {
    const role = this.reviewRole();
    return typeRows(role ? this.loaded().rows.filter((r) => inRoleRound(role, r)) : this.loaded().rows);
  });
  protected readonly myQuery = computed(() => ({ timeline: this.timelines().length === 1 ? String(this.timelines()[0].id) : null }));

  // ---------- Progress by result type (admin, real) ----------
  protected readonly typeProgress = computed<TypeProgressVm[]>(() => typeRows(this.inView()));

  protected readonly myComments: SplitVm = {
    title: 'What happened to your comments',
    subtitle: 'How the science programs answered the comments you left in this cycle.',
    segments: [
      { label: 'Accepted by the program', n: MY_COMMENT_OUTCOMES.accepted, cls: 'bg-(--primary)' },
      { label: 'Rejected by the program', n: MY_COMMENT_OUTCOMES.rejected, cls: 'bg-(--st-editing-fg)' },
      { label: 'No answer yet', n: MY_COMMENT_OUTCOMES.waiting, cls: 'bg-(--surface-4)' },
    ],
  };

  protected readonly myFields: RankedVm = {
    title: 'Most discussed fields',
    subtitle: 'Fields where you left the most comments in this cycle.',
    rows: MY_TOP_FIELDS.map((f) => ({ label: f.label, n: f.n })),
  };

  protected readonly leadPrograms: RankedVm = {
    title: 'Rejections by program',
    subtitle: 'Comments each science program rejected. Start where there are more.',
    rows: LEAD_BY_PROGRAM.map((p) => ({ code: p.code, label: PROGRAMS[p.code] ?? '', n: p.n })),
  };
  protected readonly leadFields: RankedVm = {
    title: 'Most discussed fields',
    subtitle: 'Fields whose comments get rejected most. The guidance for them may need to be clearer.',
    rows: LEAD_TOP_FIELDS.map((f) => ({ label: f.label, n: f.n })),
  };

  /**
   * F-086 (QA-31): the TPB's progress from the worklist it already reads, no new endpoint (Santi, 2026-12-16). One row per
   * escalated result, never per comment: siding with the assessor on any field sends the whole result to the PPU
   * (`pending_ppu`), siding with the program on every field ends it `quality_assessed`
   * (server `qa-status.ts`). Same statuses and words as the TPB's "Your work" rows, so both blocks agree. Null until the
   * data is in, and when the TPB has no escalated result yet.
   */
  protected readonly tpbDecisions = computed<SplitVm | null>(() => {
    if (this.reviewRole() !== 'TPB' || this.loading() || this.loadError()) return null;
    const rows = inQa(this.loaded().rows).filter((r) => inRoleRound('TPB', r));
    const count = (statuses: readonly QaStatus[]) => rows.filter((r) => statuses.includes(r.status)).length;
    const segments = [
      { label: 'To decide', n: count(['pending_tpb_review']), cls: 'bg-(--text-4)' },
      { label: 'Sent to PPU', n: count(['pending_ppu']), cls: 'bg-(--st-editing-fg)' },
      { label: 'Quality assessed', n: count(['quality_assessed']), cls: 'bg-(--primary)' },
    ];
    if (segments.every((s) => s.n === 0)) return null;
    return {
      title: 'Your decisions',
      subtitle: 'Your escalated results by what you decided. Siding with the assessor on any field sends the result to the PPU.',
      segments,
    };
  });
  protected readonly tpbNext: NextItemsVm = {
    title: 'Next to decide',
    subtitle: 'Escalated fields, oldest first. Each one opens with your buttons.',
    noteLabel: 'Lead assessor’s instruction',
    items: TPB_NEXT,
    role: 'tpb',
  };
  /** PPU: changes closed with "Mark when done" in this preview. TODO(api): the PPU's "done" in the review data. */
  private readonly ppuDone = signal<ReadonlySet<string>>(new Set());
  private readonly ppuOpen = computed(() => PPU_QUEUE.filter((i) => !this.ppuDone().has(i.code + i.field)));
  /** Screen readers hear each change closed from the list. */
  protected readonly ppuAnnounce = signal('');

  protected readonly ppuNext = computed<NextItemsVm>(() => ({
    title: 'Next changes to apply',
    subtitle: 'The ones the program already updated in the Reporting Tool come first: check them and mark them as done.',
    noteLabel: 'Third-party broker’s note',
    items: this.ppuOpen().slice(0, PPU_NEXT_SHOWN),
    role: 'ppu',
  }));

  /** PPU: close a change the program already updated, from the Overview list. */
  protected markDone(item: QueueItem): void {
    this.ppuDone.update((s) => new Set(s).add(item.code + item.field));
    this.ppuAnnounce.set(`${item.code} ${item.field} marked as done.`);
  }

  // ---------- Actions ----------
  /** A row in "Progress by timeline": open its stages pop-up. */
  protected openStages(id: string): void {
    this.stagesId.set(id);
    this.stagesOpen.set(true);
  }
}
