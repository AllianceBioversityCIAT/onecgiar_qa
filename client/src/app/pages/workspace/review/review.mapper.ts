// @akili-spec assessment/step-1-assessment
import {
  AssessmentComment,
  AssessmentField,
  AssessmentSection,
  AssessmentView,
  CommentClarification,
  CommentThread,
  FieldLabels,
  AssessmentReadOnlyReason,
  CommentState,
  Decision,
  DecisionKind,
  LeadScope,
  ProgramResponseKind,
  TOC_SECTION_KEY,
  ThreadItem,
} from '../../../core/api/assessment.models';
import { ActingRole, reviewerLabel, reviewersLabel } from '../../../core/api/acting-role';
import { evidenceEntry, isEvidence } from '../../../core/domain/evidence-entry';
import { COMPLEMENTARY_KEY, complementaryEntries, complementaryEvidenceEntries } from '../../../core/domain/complementary-innovations';
import { EVIDENCE_KEY, EvidenceLists, PACKAGE_CORE_EVIDENCE_KEYS, ROW_EVIDENCE_KEY, hasRowEvidence, levelEvidence, rowEvidence, useNumbersEvidence } from '../../../core/domain/field-evidence';
import { TagEvidenceItem, evidenceTags, tagEvidence } from '../../../core/domain/tag-evidence';
import {
  ReviewerMode,
  fieldMark,
  fieldState,
  hasOpenComment,
  isAssessed,
  isCarried,
  isCase,
  isEscalated,
  isGreen,
  isHighlighted,
  isNotImplemented,
  highlightOf,
  leadRulingOf,
  PLANNED_RESULT_KEY,
  isHiddenByPlannedResult,
  isHiddenWhenEmpty,
  plannedBranch,
  inScope,
  isJudge,
  isPendingItem,
  isStanding,
  isTpbKind,
  leadSentStraightToPpu,
  openComments,
} from '../../../core/domain/field-state';
import { fieldLabel } from '../../../core/domain/field-label';
import { mergeLabels } from '../../../core/domain/merge-labels';
import { TOC_LEVELS_LIST, TOC_STATEMENT_KEY, tocStatementLabel } from '../../../core/domain/toc-statement-label';
import { formatDay, romeInstantLabel, todayInRome } from '../../../core/domain/rome-date';
import { STATUS_LABELS, qaStatusPill } from '../results/qa-status';
import type { CommentsDrawerMode, CommentsDrawerVm } from './review-comments-drawer';
import {
  CardStatusVm,
  CaseTagVm,
  DecisionNoteVm,
  FieldActions,
  EntryPartVm,
  EvidenceLinkRowVm,
  EvidenceRowVm,
  FieldVm,
  ResponseTone,
  ResultHeaderVm,
  StateChip,
  TocCardVm,
  TocGroupVm,
  ThreadItemVm,
  TocLinkVm,
} from './review-model';
import { displayLevelOf, hasLevelSubfields, levelNumberOf, subfieldLevelOf } from './level-number';
import type { FieldComment } from './review.mock';

/*
 * API assessment view → the Review page's existing view models (design § 8). Pure: no injection, no clock.
 * AI is not connected in this step: every card gets `ai: null` (`cardStatus`, the single place a card's
 * extras are set). P2-3918 adds its AI entry there.
 */

/** "Other fields": snapshot keys the catalog does not have, read only (FR-8). */
export const OTHER_SECTION_KEY = 'other';

/** Who reads the page (the field state's reader, `core/domain/field-state.ts`). */
export type { ReviewerMode } from '../../../core/domain/field-state';

const MODE_OF_ROLE: Readonly<Record<ActingRole, ReviewerMode>> = { ASSESSOR: 'assessor', LEAD_ASSESSOR: 'lead', TPB: 'tpb', PPU: 'ppu' };

/**
 * The reader of a view. The server names it in `header.reviewerRole` (front contract § 9.1, DD-T11): the role whose
 * step the result is at among the caller's roles, so a Lead + TPB reads an escalated result as the TPB. `null` = no
 * role (an Admin without Act as, or an acting role outside the round): the view is read only, and the thread alone
 * shapes it. Absent (an older server) or unknown: the old inference below.
 *
 * Old inference: the Admin's acting role says it; else the thread tells it: only a PPU's items carry `tpbDecision`,
 * only a TPB's or a PPU's carry `round` / `leadDecision` (the escalation read). A Lead's view carries neither: then
 * `holdsLead` (the caller's Lead assignment) decides.
 */
export function reviewerModeOf(view: AssessmentView, acting: ActingRole | null, holdsLead: boolean): ReviewerMode {
  const role = view.header.reviewerRole;
  if (role === null) return threadMode(view, false);
  if (role !== undefined && Object.hasOwn(MODE_OF_ROLE, role)) return MODE_OF_ROLE[role];
  if (acting) return MODE_OF_ROLE[acting] ?? 'assessor';
  return threadMode(view, holdsLead);
}

/** The thread's shape: a PPU's items, a TPB's items, else the Lead's when `holdsLead`. Round 1 is the assessor's. */
function threadMode(view: AssessmentView, holdsLead: boolean): ReviewerMode {
  if (view.round !== 2) return 'assessor';
  const items = [...view.sections.flatMap((s) => s.fields), ...view.other].flatMap((f) => f.thread ?? []);
  if (items.some((t) => t.tpbDecision !== undefined || t.choices.includes('ppu_done') || t.decision?.decision === 'ppu_done')) return 'ppu';
  if (items.some((t) => t.round !== undefined || t.leadDecision !== undefined || t.choices.some(isTpbKind) || (t.decision && isTpbKind(t.decision.decision))))
    return 'tpb';
  return holdsLead ? 'lead' : 'assessor';
}

/** One comment of a thread, by nickname only (FR-11). */
export interface ReviewCommentVm extends FieldComment {
  readonly id: number;
  readonly authorId: number;
  readonly open: boolean;
  readonly canWithdraw: boolean;
  readonly canDelete: boolean;
}

/** Who reads the thread: the caller's user id, and whether their step still lets them take a comment back. */
export interface ThreadReader {
  readonly me: number | null;
  readonly canWithdraw: boolean;
  /** False once the server said the programs step is closed: the clarification form is not offered (P2-3911). */
  readonly canClarify?: boolean;
  /** Another reviewer's open comment may be deleted (`deleteOpen`): the Lead in round 2, the Lead of the type in round 1. */
  readonly canDelete?: boolean;
}

const NO_READER: ThreadReader = { me: null, canWithdraw: false };

/**
 * A comment can be taken back while the caller writes on the assessment, and also after it ended (the server allows
 * it while step 1 or 2 is open, FR-13). Any other read-only reason (admin, step closed, no step) offers nothing.
 */
export function withdrawOpen(view: Pick<AssessmentView, 'writable' | 'readOnlyReason'> & Pick<Partial<AssessmentView>, 'round' | 'movedToStepTwo'>): boolean {
  // Moved to step 2 early: the server refuses the round-1 withdraw (409 ASSESSMENT_STEP_CLOSED), for an acting Admin too
  // (move-ahead-early-step-two, front contract § 6).
  if (view.movedToStepTwo && view.round !== 2) return false;
  // Round 2: after the Lead's end the server refuses it (an escalated comment is no longer open; contract § 4.5).
  return view.writable || (view.readOnlyReason === 'finished' && view.round !== 2);
}

/**
 * Round 2 (Lead): another reviewer's comment can be deleted while the Lead writes on the review (contract § 4.4).
 * `lead`: the caller reads as the Lead (a TPB also writes on a round-2 view, and the server refuses its delete). The
 * server also refuses the Lead's own comment and one the program answered; the comment-level rule is the mapper's.
 *
 * Round 1 (F-036, step-1 contract 6.3b): the Lead works step 1 as an Assessor (`reviewerRole` ASSESSOR), so `lead` is
 * false there; only the server knows whether the caller leads the result type, and says it in
 * `header.canDeleteComments`. Absent (an older server) = no delete. Round 2 keeps its own rule.
 */
export function deleteOpen(
  view: Pick<AssessmentView, 'writable'> & Pick<Partial<AssessmentView>, 'round'> & { readonly header?: Pick<AssessmentView['header'], 'canDeleteComments'> },
  lead: boolean,
): boolean {
  if (!view.writable) return false;
  return view.round === 2 ? lead : view.header?.canDeleteComments === true;
}

export interface TocVm {
  readonly groups: readonly TocGroupVm[];
  /** Contribution cards. */
  readonly count: number;
  readonly programs: number;
  /** Assessed ToC fields handled: green, or (round 1, F-009) carrying a comment that still stands. */
  readonly reviewed: number;
  /** Of those, the ones that are green ("N approved"; the rest of `reviewed` carry a comment or an escalation). */
  readonly approved: number;
  /** Assessed ToC fields with a live `escalate` (the Lead's round 2: they stay grey, so they are not in `reviewed`). */
  readonly escalated: number;
  /** QA-02 (a): Assessed ToC fields the Lead highlighted, by an escalate or a not-implemented (the section's "N escalated / not implemented"). */
  readonly highlighted: number;
  /** ToC fields the configuration marks as Assessed (0 = the whole section is shown for context only). */
  readonly assessed: number;
  /**
   * F-064, round 2: the previous entries with no match now (their statement, or Output/Outcome), listed once at the end
   * of the section as "Removed in Reporting Tool:". Empty = nothing removed, or nothing to compare with.
   */
  readonly removed: readonly string[];
}

export interface ReviewSectionVm {
  readonly key: string;
  readonly name: string;
  readonly isToc: boolean;
  /** Field cards (empty for the ToC section, which uses `toc`). */
  readonly fields: readonly FieldVm[];
  readonly toc: TocVm | null;
  /** Assessed fields of the section still neither green nor commented. */
  readonly open: number;
}

/** F-067: a field the reader still has to review, as "Next to validate" and the announcements name it. */
export interface PendingFieldVm {
  readonly key: string;
  readonly label: string;
  readonly sectionKey: string;
}

export interface ReviewVm {
  readonly header: ResultHeaderVm;
  readonly sections: readonly ReviewSectionVm[];
  readonly writable: boolean;
  /** Why the page is read only, for the banner (FR-23); `null` when the caller can write. */
  readonly banner: string | null;
  /** Assessed fields that are green or commented / all Assessed fields. */
  readonly resolved: number;
  readonly total: number;
  /** Assessed fields with at least one open comment. */
  readonly commented: number;
  /** Counted fields that are green (`isGreen`): the number every "N approved" text shows (Santi, 15-Dec). `resolved` still drives K to go and Finish. */
  readonly approved: number;
  /**
   * Handled in another way than green: a comment (round 1), or the Lead's highlight (round 2: `escalated` plus
   * `notImplemented`).
   */
  readonly otherHandled: number;
  /**
   * What `otherHandled` is called: "with comments"; for the Lead's round 2 "escalated", or (QA-02 a) "not implemented"
   * when no field is escalated, "highlighted" when the result has both kinds.
   */
  readonly otherLabel: 'with comments' | 'escalated' | 'not implemented' | 'highlighted';
  /** Round 2, Lead: core fields the Lead escalated (the confirm text says how many go to the TPB). Null anywhere else. */
  readonly escalated: number | null;
  /**
   * Round 2, Lead (QA-02 a): core fields marked not implemented and not escalated (they go to the PPU). A field with
   * both kinds counts in `escalated` only, so the two never count a field twice. Null anywhere else.
   */
  readonly notImplemented: number | null;
  /** Assessed fields that are green. */
  readonly validated: number;
  /** Who reads the page: the round-1 assessor, the Lead, the TPB or the PPU. */
  readonly mode: ReviewerMode;
  /** Finish is offered: writable and the assessment still pending (FR-15). Never for the PPU (no Finish, P2-3917). */
  readonly canFinish: boolean;
  /** Green writes and comments are offered (Check all, the comment form): never for the TPB nor the PPU. */
  readonly canValidate: boolean;
  /** The page counts what is still open for the caller (the footer's "N fields need your attention"). */
  readonly tracksOpen: boolean;
  /**
   * Status the result takes if it is finished now, mirroring the server's `endOnFinish`: empty while Finish would
   * be refused (`finishBlockedBy`); returned while a core field is grey (and commented), and in step 1 also while
   * any comment still stands (`returnsOnAnyComment`); Quality Assessed otherwise. Round 2 (Lead): Pending for
   * TPB review while a core field is effectively grey (Pending PPU when the only highlights are not-implemented
   * decisions, QA-02 a), Quality Assessed otherwise (`finishOutcome`).
   */
  readonly finishTo: string;
  /**
   * P2-4138: labels of the fields the server refuses Finish for, in page order, so the page names them instead of an
   * outcome. Round 1 with step 1 open or unknown: every shown Assessed field that is grey with no comment that still
   * stands, core or not (409 `ASSESSMENT_FIELDS_UNREVIEWED`, changes/round-one-finish-all-fields); step 1 closed
   * (`allAssessedAsked`): the core ones only, as before; round 2 / TPB: per reader (`FieldReader.scope`).
   */
  readonly finishBlockedBy: readonly string[];
  /** The same fields as `finishBlockedBy`, with their keys (the footer links to each). */
  readonly finishBlockedFields: readonly { readonly key: string; readonly label: string }[];
  /**
   * FR-4: one line per round-1 sign-off, "Finished by A on 9 Dec 2026 · changed later by B". Empty when nobody signed
   * off (the notice is hidden) and in round 2.
   */
  readonly signoffs: readonly string[];
  /**
   * F-067: the fields the footer still counts as open (`total - resolved`: the same `counted` and `handled` of
   * `fieldState`), in the order the page shows their cards. Only for a reader who validates (`canValidate`): empty on a
   * read-only page and for the TPB and the PPU, so nothing is marked there.
   */
  readonly pendingFields: readonly PendingFieldVm[];
  /**
   * F-055: the read-only banner of an ended round-1 result repeats the sign-off lines (`signoffsTellTheEnd`), so the
   * banner lists them under its lock instead of its own sentence, and the page draws no second notice.
   */
  readonly signoffsInBanner: boolean;
}

/** Santi, 15-Dec: the Lead's round 2 reads what the program answered, so it gets its own text (round 1 keeps the assessor's). */
const LEAD_ROUND_TWO_INSTRUCTIONS =
  'Review what the program answered: agree with it, or escalate it with a comment.';
const LOCKED_NOTE = 'Your comments are not visible to the program yet.';
const LEAD_ROUND_TWO_LOCKED_NOTE = 'Your comments and decisions go to the Third-Party Broker, not to the program.';
const ASSESSOR_INSTRUCTIONS =
  'Review each field against the assessor guidance. Approve it, or leave a comment explaining what needs to change.';
const READ_ONLY_INSTRUCTIONS =
  'This assessment is read only for you. You can read every field and its comments.';
/** P2-3916: the TPB decides the escalated comments only. */
const TPB_INSTRUCTIONS =
  'Decide each comment the Lead escalated: side with the program or with the assessor, and say why. Finish when every one is decided.';
/** P2-3917: the PPU closes the cases; there is no Finish. */
const PPU_INSTRUCTIONS =
  'Close each case the TPB sided with the assessor: mark it as done once it is solved. The last one closes the result as Quality Assessed.';
/** QA-02 (a): the result carries a not-implemented case, so the cases are of two kinds. */
const PPU_INSTRUCTIONS_BOTH =
  'Close each case (the TPB sided with the assessor, or the Lead marked it as not implemented): mark it as done once it is solved. The last one closes the result as Quality Assessed.';
/** The thread block's heading, by reader. */
const THREAD_TITLES: Readonly<Record<ReviewerMode, string>> = {
  assessor: 'Round 1 comments',
  lead: 'Round 1 comments',
  tpb: 'Escalated comments',
  ppu: 'Cases',
};

/** The caller may write, but the page offers no write (`writes` off in `toReviewVm`). */
const READING_INSTRUCTIONS =
  'Read each field against the assessor guidance. You can open the comments of a field.';

/** An auto-validated result is not assessed: Reporting released it as QAed at the load. */
const AUTO_VALIDATED_BANNER = 'Auto-validated: this result is not assessed.';
const AUTO_VALIDATED_INSTRUCTIONS =
  'This result was auto-validated, so there is nothing to assess. You can read every field.';

/** Subfield keys of the ToC lists and their catalog labels (`reporting-qa-catalog-2026.json`). */
const SUBFIELD_LABELS: Readonly<Record<string, string>> = {
  level: 'Level',
  toc_result: 'Output/Outcome',
  aow: 'Area of Work',
  hlo_statement: 'High Level Output Statement',
  kpi: 'KPI statement',
  indicator_typology: 'Indicator typology',
  unit_of_measurement: 'Unit of measurement',
  target: 'Target',
  contribution_to_target: 'Contribution to indicator target',
  program: 'Science Program',
  from_toc: 'Identified in the ToC',
  planned_result: 'Can this result be mapped to a ToC KPI?',
  toc_entries: 'ToC contributions',
};

/**
 * Subfields Reporting sends that the review page never shows. "Indicator typology" is not part of what QA
 * checks against the indicator (QA Lead, P2-4253), so it stays out of the ToC cards and of any entry text.
 */
const HIDDEN_SUBFIELDS: ReadonlySet<string> = new Set(['indicator_typology']);

/** Subfields whose value is an option id of a control list (labelled when the snapshot has the labels). */
const SUBFIELD_LISTS: Readonly<Record<string, string>> = {
  level: 'toc_levels',
  toc_result: 'toc_results',
  kpi: 'toc_results_indicators',
  // Area of Work (P2-4253): the work package id; Reporting labels it "ACRONYM — Name" for the phase year.
  aow: 'toc_work_packages',
  program: 'initiatives',
};

type Json = unknown;

/** "12 Nov 2026" of an instant, as the calendar day in Rome (the QA clock), never the UTC day. */
const romeDay = (iso: string): string => {
  const at = new Date(iso);
  return isNaN(at.getTime()) ? formatDay(iso.slice(0, 10)) : formatDay(todayInRome(at));
};

/**
 * "12 Nov 2026, 11:15 CET" of an instant: the Rome day and time, the label the page already uses for instants
 * (`romeInstantLabel`). The day alone when the text is not an instant with its offset.
 */
const romeStamp = (iso: string): string => romeInstantLabel(iso) ?? romeDay(iso);

const isObject = (v: Json): v is Readonly<Record<string, Json>> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isEmpty = (v: Json): boolean =>
  v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0);
/**
 * A list entry with nothing in it. Reporting keeps one entry with every subfield null when the result is not mapped
 * to the ToC (seen on TEST, 17-nov): it is no contribution, and it must not paint an empty card.
 */
const isBlankEntry = (v: Json): boolean =>
  isObject(v) &&
  Object.values(v).every((x) => isEmpty(x) || (Array.isArray(x) && x.every(isBlankEntry)));
const humanize = (key: string): string =>
  SUBFIELD_LABELS[key] ?? key.charAt(0).toUpperCase() + key.slice(1).replaceAll('_', ' ');

/**
 * The label of a subfield of one entry. The ToC statement is named after the entry's own level by the shared rule
 * (`tocStatementLabel`, the same title the program view shows): "2030 Outcome Statement", a neutral "Statement"
 * for a level with no name; with no level at all the catalog text stays.
 */
function subfieldLabel(
  key: string,
  entry: Readonly<Record<string, Json>>,
  labels: FieldLabels | null,
  lists: Readonly<Record<string, string>> = SUBFIELD_LISTS,
): string {
  if (key === TOC_STATEMENT_KEY) {
    const title = tocStatementLabel(entry['level'], labels?.[lists['level'] ?? TOC_LEVELS_LIST]);
    if (title) return title;
  }
  return humanize(key);
}

/** The label of an option id: from one list, or from any list the field carries; the id when there is none. */
function labelOf(id: Json, labels: FieldLabels | null, list?: string): string {
  const key = String(id);
  const lists = labels ? (list ? [labels[list]] : Object.values(labels)) : [];
  for (const options of lists) {
    const label = options?.[key];
    if (typeof label === 'string') return label;
  }
  return key;
}

function scalarText(
  v: Json,
  labels: FieldLabels | null,
  list: string | undefined,
  select: boolean,
): string {
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (isEmpty(v)) return '—';
  if (select && (typeof v === 'number' || typeof v === 'string')) return labelOf(v, labels, list);
  if (typeof v === 'string') return romeInstantLabel(v) ?? v;
  return typeof v === 'object' ? JSON.stringify(v) : String(v);
}

/**
 * Subfields that repeat `value` for the directory (Lead contact person: `{ value, directory_user }`, both the same
 * name, seen in the 23-nov demo as "Value: … · Directory user: …"). An entry made of `value` and these reads as its value.
 */
const ECHOES_VALUE = new Set(['directory_user']);
const valueOnly = (entry: Readonly<Record<string, Json>>): Json | undefined =>
  Object.hasOwn(entry, 'value') && !isEmpty(entry['value']) && Object.keys(entry).every((k) => k === 'value' || ECHOES_VALUE.has(k) || isEmpty(entry[k]))
    ? entry['value']
    : undefined;

/**
 * One entry of a list field: "Level: Outcome · Target: 4". A subfield is labelled when `lists` names its control
 * list: the ToC ones always, the others from the field's `subfieldLists` (e.g. "Actor type: Farmers", not "1").
 */
function entryText(
  raw: Json,
  labels: FieldLabels | null,
  lists: Readonly<Record<string, string>> = SUBFIELD_LISTS,
): string {
  if (!isObject(raw)) return scalarText(raw, labels, undefined, !!labels);
  const entry = evidenceEntry(raw);
  const single = valueOnly(entry);
  if (single !== undefined) return scalarText(single, labels, lists['value'], Object.hasOwn(lists, 'value'));
  return Object.entries(entry)
    .filter(([k, v]) => !HIDDEN_SUBFIELDS.has(k) && !isEmpty(v))
    .map(([k, v]) => `${subfieldLabel(k, entry, labels, lists)}: ${entrySubfieldText(k, v, labels, lists)}`)
    .join(' · ');
}

/** The text of one subfield of a list entry: a nested list entry by entry, else its value (labelled when `lists` names its list). */
function entrySubfieldText(k: string, v: Json, labels: FieldLabels | null, lists: Readonly<Record<string, string>>): string {
  return Array.isArray(v) ? v.map((x) => entryText(x, labels, lists)).join('; ') : scalarText(v, labels, lists[k], Object.hasOwn(lists, k));
}

/** The control lists that label a field's subfields, and the field's own list (`own`, see F-031 below). */
function listsOf(field: Pick<AssessmentField, 'labels' | 'subfieldLists'>): { own: string | undefined; lists: Readonly<Record<string, string>> } {
  const named = field.subfieldLists
    ? { ...SUBFIELD_LISTS, ...field.subfieldLists }
    : SUBFIELD_LISTS;
  // F-031: the field's own list, read as the one list of `labels` no subfield names (Reporting puts the own id of a
  // select with subfields in `value`: "Length of training" `{ value: 3, degree: null }`). It labels `value` and a plain
  // id, so the id never shows raw and a subfield list holding the same id never wins.
  const own = ownList(field.labels, named);
  return { own, lists: own && !Object.hasOwn(named, 'value') ? { ...named, value: own } : named };
}

/** The text of a field value, with labels when the snapshot has them and the ids otherwise (FR-8, FR-20). */
export function formatValue(
  field: Pick<AssessmentField, 'value' | 'labels' | 'notApplicable' | 'subfieldLists'>,
): string {
  if (field.notApplicable) return 'Not applicable';
  const { value, labels } = field;
  const { own, lists } = listsOf(field);
  if (isEmpty(value)) return '—';
  if (Array.isArray(value)) {
    const items = value.filter((v) => !isBlankEntry(v));
    if (!items.length) return '—';
    return items.every((v) => !isObject(v))
      ? items.map((v) => scalarText(v, labels, own, !!labels)).join(', ')
      : items.map((v) => entryText(v, labels, lists)).join('\n');
  }
  if (isObject(value)) return entryText(value, labels, lists);
  return scalarText(value, labels, own, !!labels);
}

/**
 * F-064: the text of what the previous load held for an updated round-2 field, for the card's Before / Now block. Same
 * formatter as the field's value, with the previous labels merged over the current ones (an id only the current labels
 * name still gets its name). `null` with no `previous`, on a field that is not updated, or when the text equals the
 * current one (Before X / Now X struck through would read as a change that is not there).
 */
function beforeOf(f: AssessmentField): string | null {
  const p = f.previous;
  if (!f.updated || !p) return null;
  const text = formatValue({ ...f, value: p.value, labels: mergeLabels(f.labels, p.labels), notApplicable: p.notApplicable });
  return text === formatValue(f) ? null : text;
}

/** The one list of `labels` that no subfield names (the field's own), or undefined when there is none or several. */
function ownList(labels: FieldLabels | null, named: Readonly<Record<string, string>>): string | undefined {
  if (!labels) return undefined;
  const claimed = new Set(Object.values(named));
  const own = Object.keys(labels).filter((list) => !claimed.has(list));
  return own.length === 1 ? own[0] : undefined;
}

const isAutoValidated = (view: Pick<AssessmentView, 'header'>): boolean =>
  view.header.status === 'auto_validated';

/** A removed result (LRL-R-6) opens read only, with its comments: no write control, whatever `writable` says. */
export const isRemoved = (view: Pick<AssessmentView, 'header'>): boolean =>
  view.header.status === 'removed' || view.header.status === 'removed_not_submitted';
/**
 * A field of a result nobody assesses, as context: its value, with no mark, no Core tag, no count and no button.
 * The API still sends it as Assessed and grey (seen on TEST, 17-nov: 9039 and 9816 read "7 pending").
 */
const asContext = (f: AssessmentField): AssessmentField => ({ ...f, mode: 'view', validated: false });

/**
 * Round 2 (Lead): only an `actionable` field takes a check, a comment or a decision; any other field is context, drawn
 * like a field the configuration does not assess (round-2 contract § 1, § 3). The server already folds the Lead's scope
 * into `actionable` (an Assessed core field with scope `core`, every Assessed field with scope `all`, FR-11), so this
 * site follows it and never re-tests `core` (P-16). Round 1, or `actionable` absent: the field as sent. `thread`,
 * `decidable` and `choices` are not read here.
 */
const leadContext = (f: AssessmentField): AssessmentField =>
  f.actionable === false ? { ...f, mode: 'view' } : f;

/** F-033's own rule: empty and not required for this result, whatever changed since round 1. */
const emptyAndOptional = (f: AssessmentField): boolean =>
  isHiddenWhenEmpty(f) && (f.notApplicable || formatValue(f) === '—');
/**
 * F-033 (QA Lead, 2-dic: "as before"): an empty field Reporting does not require for this result (`required: false`
 * from the server's catalog read, `required_when` included) is not shown. Never hidden: a field with a value, a
 * required one, one the server does not say about (`required` absent: `other`, an older server), a core Assessed field
 * (Finish needs it reachable), one with any comment or round-1 thread, one Reporting changed (`changedInReporting`:
 * reopen-step-one FR-6, the tag and its current value must be seen), and one with a Before to show in round 2
 * (F-064). The ToC section is not filtered by this rule (OQ-7): only by the answer of its Yes/No (`isHiddenByPlannedResult`).
 */
const quietlyEmpty = (f: AssessmentField): boolean =>
  // F-064: a field that changed in round 2 and is empty now stays only with a real Before (Before X / Now —). `updated`
  // alone is not enough: with no `previous` (older server, failed read) or a raw change that reads the same (null -> [])
  // the card would be an empty "Updated" with nothing to compare.
  emptyAndOptional(f) && beforeOf(f) === null;
/**
 * Step 1 with a comment that still stands, on any field (core or not, "Other fields" too): the result never
 * ends by itself and Finish returns it to the program (FR-14, FR-15; OQ-2, 2026-11-18). The server decides
 * (`endAfterValidation` / `endOnFinish` with `hasCommentsInRoundOne`); this is what the page announces before.
 */
export function returnsOnAnyComment(view: AssessmentView): boolean {
  if (view.header.step?.position !== 1) return false;
  return [...view.sections.flatMap((s) => s.fields), ...view.other].some(hasOpenComment);
}

const CARRIED_LABEL = 'Green in round 1, unchanged';
const UPDATED_LABEL = 'Updated';
/** FR-12: the tag of a field nobody reviewed in round 1, on the Lead's card. */
export const NOT_REVIEWED_LABEL = 'Not reviewed in round 1';

/**
 * The green/grey mark (FR-9, FR-23: icon and accessible name, never color alone) and the comment count. Round 2 adds,
 * with existing chip styles only, the carried-green hint and "Updated" (changed since round 1).
 * TODO(design): both round-2 chips borrow the `agreed` / `changes` looks until Juanpa designs them.
 */
function chips(f: AssessmentField): StateChip[] {
  const updated: StateChip[] = f.updated ? [{ kind: 'changes', label: UPDATED_LABEL, count: 0 }] : [];
  // P2-3917: the Reporting value moved after the Lead and the TPB judged it. reopen-step-one FR-6: in round 1, the program
  // changed the field before Reporting locked the result again; there the tag can sit on any field, View only included
  // (no mark: it is returned alone below). TODO(design): Juanpa — borrows "changes".
  if (f.changedInReporting) updated.push({ kind: 'changes', label: `Changed in Reporting Tool on ${romeDay(f.changedInReporting.detectedAt)}`, count: 0 });
  // FR-12: nobody reviewed the field in round 1. The server sends it on an actionable field only.
  if (f.notReviewedInRoundOne) updated.unshift({ kind: 'gap', label: NOT_REVIEWED_LABEL, count: 0 });
  const mark = fieldMark(f);
  if (!mark) return updated;
  // F-029 (QA Lead, 2-dic; F-009: a comment counts as the field handled): a commented field carries the Comment
  // mark only, never "Validated" / "Not validated" (nor the carried-green hint) beside it. The buttons stay.
  const states: StateChip[] =
    mark === 'commented'
      ? []
      : [
          mark === 'validated' ? { kind: 'ok', label: 'Approved', count: 0 } : { kind: 'not', label: 'Not approved', count: 0 },
          ...(isCarried(f) ? [{ kind: 'agreed' as const, label: CARRIED_LABEL, count: 0 }] : []),
        ];
  states.push(...updated);
  if (mark === 'commented') states.push({ kind: 'com', label: 'Commented', count: openComments(f).length });
  return states;
}

/** Assessor buttons. Read only: only "View comments", and only when there are some (FR-2). */
function actions(f: AssessmentField, writable: boolean): FieldActions | null {
  if (!isAssessed(f)) return null;
  const count = openComments(f).length;
  const base: FieldActions = {
    approve: false,
    undo: null,
    highlight: null,
    decide: false,
    editNote: false,
    markDone: false,
    secondary: count > 0,
    secondaryLabel: 'View comments',
    count,
  };
  if (!writable) return count > 0 ? base : null;
  return {
    ...base,
    // Round 2: a highlighted field (escalated, or not implemented: QA-02 a) cannot turn green (409
    // ASSESSMENT_FIELD_ESCALATED for both); the Lead clears that decision first.
    approve: !isGreen(f) && !isHighlighted(f),
    undo: isGreen(f) ? 'approval' : null,
    secondary: true,
    secondaryLabel: count > 0 ? 'View comments' : 'Add comment',
  };
}

function cardStatus(f: AssessmentField, writable: boolean, id: string = f.key): CardStatusVm {
  return {
    id,
    states: chips(f),
    answeredDate: '',
    highlighted: false,
    instruction: '',
    ppuNote: '',
    // FR-7 (DD-5): the raw current value goes through the same formatter and labels as the field's main value;
    // the snapshot's Not applicable flag is not the current value's. Round 1 (reopen-step-one FR-6) reads the same
    // member; with `{ detectedAt }` alone (Reporting down) there is no line, only the tag.
    nowInReporting:
      f.changedInReporting && 'value' in f.changedInReporting
        ? formatValue({
            ...f,
            notApplicable: false,
            value: f.changedInReporting.value,
            labels: mergeLabels(f.labels, f.changedInReporting.labels),
          })
        : '',
    // AI is not connected in step 1 (DD-13); P2-3918 sets this entry.
    ai: null,
    actions: actions(f, writable),
  };
}

// ---------- Round 2: the round-1 thread and the Lead's decisions (round-2 contract § 3.1, § 4.1) ----------

/**
 * What the page lets the Lead do on the threads. `decide`: the page offers writes at all (the controls then follow
 * each item's `decidable` / `choices` alone, never `writable`: contract § 3.1). `othersGreen`: every other core field
 * is effectively green, so an agree here may end the review.
 */
export interface LeadContext {
  /** Who decides on this page (the TPB and the PPU read the escalation, P2-3916 / P2-3917). Absent = the Lead. */
  readonly mode?: 'lead' | 'tpb' | 'ppu';
  readonly decide: boolean;
  readonly othersGreen: boolean;
  /** The page offers the delete of another reviewer's comment (`deleteOpen` and writes on). */
  readonly remove?: boolean;
  /** The caller's user id: one's own comment is withdrawn, never deleted. */
  readonly me?: number | null;
  /** The reader is the Lead of a round-2 view (not the TPB, the PPU, an assessor or round 1): QA-02 (c) warns it. */
  readonly roundTwoLead?: boolean;
}
const NO_LEAD: LeadContext = { decide: false, othersGreen: false };

const DECISION_LABELS: Readonly<Record<DecisionKind, { readonly offer: string; readonly taken: string }>> = {
  agree_program: { offer: 'Agree with the program', taken: 'Agreed with the program' },
  escalate: { offer: 'Escalate to TPB', taken: 'Escalated to TPB' },
  // QA-02 (a): the words of the front contract § 2 (the export says the same).
  not_implemented: { offer: 'Not implemented', taken: 'Not implemented (to PPU)' },
  tpb_agree_program: { offer: 'Agree with the program', taken: 'Agreed with the program' },
  tpb_agree_assessor: { offer: 'Agree with the assessor', taken: 'Agreed with the assessor' },
  ppu_done: { offer: 'Mark as done', taken: 'Done' },
};
/** A kind the page knows (a newer server may send another: it is not drawn rather than guessed). */
const known = (kind: DecisionKind): boolean => Object.hasOwn(DECISION_LABELS, kind);
/** The Lead's ruling as a TPB or a PPU reads it. */
const LEAD_RULINGS: Readonly<Partial<Record<DecisionKind, string>>> = {
  escalate: 'Escalated to TPB by the Lead',
  not_implemented: 'Not implemented (to PPU), by the Lead',
  agree_program: 'The Lead agreed with the program',
};
/** The TPB's decision as a PPU reads it. */
const TPB_RULINGS: Readonly<Partial<Record<DecisionKind, string>>> = {
  tpb_agree_assessor: 'TPB sided with the assessor',
  tpb_agree_program: 'TPB sided with the program',
};
function decisionNote(d: Decision | undefined, labels: Readonly<Partial<Record<DecisionKind, string>>>): DecisionNoteVm | null {
  if (!d) return null;
  return { label: labels[d.decision] ?? d.decision, text: d.body ?? '', date: romeDay(d.decidedAt) };
}

/** The program's response as the drawer names it. */
const RESPONSE_LABELS: Readonly<Record<ProgramResponseKind, string>> = {
  accept: 'Accepted',
  accept_with_comment: 'Accepted with comment',
  disagree: 'Disagreed',
  request_clarification: 'Requested clarification',
};
/** How the program's answer reads (lead-review-mg-feedback item 2): MG's manuals box Disagreed red, Accepted green. */
const RESPONSE_TONES: Readonly<Record<ProgramResponseKind, ResponseTone>> = {
  accept: 'agreed',
  accept_with_comment: 'agreed',
  disagree: 'disagreed',
  request_clarification: 'neutral',
};
/** The program accepted the comment (with or without a text). */
const isAccept = (kind: ProgramResponseKind): boolean => RESPONSE_TONES[kind] === 'agreed';
/**
 * Item 2 / QA-02 (c): the program accepted the comment, yet the field reads as in round 1. Only on the server's own
 * `updated: false`: absent (an older server) says nothing about a change, so nothing is claimed.
 */
const acceptedButSame = (f: Pick<AssessmentField, 'updated'>, t: ThreadItem): boolean =>
  !!t.response && isAccept(t.response.kind) && f.updated === false;
// @akili-spec bugfix/round-two-type-change-updated
/** A value in a canonical form: object keys sorted at every depth, `undefined` read as `null` (a key the server leaves out). */
const canonical = (v: unknown): unknown => {
  if (v === undefined || v === null) return null;
  if (Array.isArray(v)) return v.map(canonical);
  if (typeof v === 'object') {
    return Object.fromEntries(
      Object.keys(v)
        .sort()
        .map((k) => [k, canonical((v as Record<string, unknown>)[k])]),
    );
  }
  return v;
};
// @akili-spec bugfix/round-two-type-change-updated
/** FR-4: the raw value of a comment's copy equals the field's value now (compared raw, never through the display text). */
const sameValue = (a: unknown, b: unknown): boolean => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
/**
 * QA-02 (c) (MG, 14-dic-2026): the Lead of round 2 sees a warning on a CORE field one of whose round-1 comments the
 * program accepted while the field did not change. `thread` = the field's thread as `toThreadVm` built it.
 */
const acceptedUnchangedOf = (f: AssessmentField, lead: LeadContext, thread: readonly ThreadItemVm[]): boolean =>
  lead.roundTwoLead === true && isAssessed(f) && f.core && thread.some((t) => t.unchanged);

/**
 * QA-02 (a): a not-implemented comment as a TPB or a PPU reads it: its state, or the Lead's ruling with no TPB decision
 * after it (front contract § 3: tell the kinds apart by `leadDecision.decision` and the presence of `tpbDecision`).
 */
const isNotImplementedItem = (t: ThreadItem): boolean =>
  t.state === 'not_implemented' || (t.leadDecision?.decision === 'not_implemented' && !t.tpbDecision);

/** QA-02 (a): the not-implemented case of the item is still open: marked by the Lead, not Done by the PPU. */
const isOpenNotImplemented = (t: ThreadItem): boolean =>
  t.state !== 'done' && t.decision?.decision !== 'ppu_done' && (t.state === 'not_implemented' || leadRulingOf(t) === 'not_implemented');

/**
 * QA-02 (a): the card's alert icon. An Assessed field, not green, with a not-implemented case still open; read from
 * the thread whoever the reader is (the Lead's live decision, the TPB's context item, the PPU's case).
 */
const notImplementedOf = (f: AssessmentField): boolean => isAssessed(f) && !isGreen(f) && (f.thread ?? []).some(isOpenNotImplemented);

const CASE_TAG_NOT_IMPLEMENTED = 'Not implemented';
/** QA-02 (a): the tag of a thread item for the TPB (a not-implemented comment is context) and the PPU (the kind of case). */
function caseTagOf(t: ThreadItem, mode: ReviewerMode): CaseTagVm | null {
  if (mode === 'tpb') {
    return isNotImplementedItem(t) ? { kind: 'not_implemented', label: CASE_TAG_NOT_IMPLEMENTED, hint: 'For the PPU. Nothing to decide here.' } : null;
  }
  if (mode !== 'ppu' || !isCase(t, mode)) return null;
  if (isNotImplementedItem(t)) return { kind: 'not_implemented', label: CASE_TAG_NOT_IMPLEMENTED, hint: 'Sent by the Lead. The TPB did not review it.' };
  return t.state === 'tpb_sided_assessor' || t.tpbDecision?.decision === 'tpb_agree_assessor'
    ? { kind: 'tpb_sided_assessor', label: 'TPB sided with the assessor', hint: '' }
    : null;
}

/** The thread heading of a field: the TPB / PPU headings only where the field has a case, else the neutral one. */
function threadTitleOf(f: AssessmentField, mode: ReviewerMode): string {
  if (isJudge(mode) && !(f.thread ?? []).some((t) => isCase(t, mode))) return 'Comments';
  return THREAD_TITLES[mode];
}

/**
 * Escalation stays core-only whatever the Lead's scope (design § 7.7, amended 2026-12-09): the TPB and the PPU are
 * core-only and would receive nothing they can decide, and the server refuses it (409 `ASSESSMENT_FIELD_NOT_CORE`). So
 * the Lead is never offered "Escalate to TPB" on a non-core field, whatever `choices` says.
 */
const offered = (f: Pick<AssessmentField, 'core'>, mode: ReviewerMode, kind: DecisionKind): boolean =>
  !(mode === 'lead' && kind === 'escalate' && !f.core);

/** Round-1 states a Lead decides (contract § 3.1). */
const TO_DECIDE: ReadonlySet<CommentState> = new Set<CommentState>(['disagreed', 'open', 'clarification_requested']);
/**
 * A comment that keeps its field grey: escalated or marked not implemented (QA-02 a), or still waiting for a decision
 * (contract § 4.1, § 4.2).
 */
const holdsGrey = (t: ThreadItem): boolean =>
  t.decision?.decision === 'escalate' || t.decision?.decision === 'not_implemented' || (!t.decision && TO_DECIDE.has(t.state));

/** The round-1 thread of an actionable core field, as the card shows it. Empty anywhere else. */
function toThreadVm(f: AssessmentField, lead: LeadContext): ThreadItemVm[] {
  if (!isAssessed(f) || !f.thread?.length) return [];
  const mode = lead.mode ?? 'lead';
  const now = formatValue(f);
  // The Lead's own escalated comment keeps the field grey too (contract § 3.2).
  const ownEscalate = f.comments.some((c) => c.decision?.decision === 'escalate');
  return f.thread.map((t, i, all) => {
    const then = formatValue({ value: t.valueCopy.value, labels: t.valueCopy.labels ?? f.labels, notApplicable: false, subfieldLists: f.subfieldLists });
    const choices = lead.decide && t.decidable ? t.choices.filter((kind) => known(kind) && offered(f, mode, kind)).map((kind) => ({ kind, label: DECISION_LABELS[kind].offer })) : [];
    return {
      commentId: t.commentId,
      who: reviewerLabel(t.author),
      date: romeDay(t.createdAt),
      text: t.body,
      valueThen: then === now ? null : t.valueTruncated ? `${then}…` : then,
      response: t.response
        ? { who: t.response.respondedBy.name, label: RESPONSE_LABELS[t.response.kind], tone: RESPONSE_TONES[t.response.kind], date: romeDay(t.response.respondedAt), text: t.response.body ?? '' }
        : null,
      // Item 2: the program said it accepted, yet the field is the same as in round 1 (the Lead's call to escalate).
      // FR-4: a changed value (a type change) is not "not changed" whatever `updated` says; a cut copy cannot prove it.
      // @akili-spec bugfix/round-two-type-change-updated
      unchanged: mode === 'lead' && acceptedButSame(f, t) && (t.valueTruncated || sameValue(t.valueCopy.value, f.value)),
      clarifications: t.clarifications.map((c) => ({
        question: c.question,
        askedOn: romeDay(c.requestedAt),
        answer: c.answer?.body ?? null,
        answeredOn: c.answer ? romeDay(c.answer.answeredAt) : '',
      })),
      decision: t.decision && known(t.decision.decision)
        ? { kind: t.decision.decision, label: DECISION_LABELS[t.decision.decision].taken, text: t.decision.body ?? '', date: romeDay(t.decision.decidedAt) }
        : null,
      choices,
      // Counters (to decide / open). The Lead: `isPendingItem` (an accepted comment's escalate is optional; F-068's
      // Approve all reads the same rule). The TPB / PPU: their cases only, and `decisionRequired` is not theirs (the
      // server builds every role's thread in one function; a Lead-only required list could send `false` on an escalated
      // item), so they keep `decidable` (lead-review item 1).
      pending: isJudge(mode) ? t.decidable && !t.decision && isCase(t, mode) : isPendingItem(t),
      // The TPB and the PPU read the Lead's own escalated comment as a round-2 item.
      own: mode !== 'lead' && t.round === 2,
      mode,
      lead: mode === 'lead' ? null : decisionNote(t.leadDecision, LEAD_RULINGS),
      tpb: mode === 'ppu' ? decisionNote(t.tpbDecision, TPB_RULINGS) : null,
      caseTag: caseTagOf(t, mode),
      noteOptional: mode === 'ppu',
      // Contract § 4.4: not one the program answered, never one's own.
      canDelete: mode === 'lead' && lead.remove === true && !t.response && t.author.id !== (lead.me ?? null),
      // Announced only, the server decides: agree greens the field once nothing else on it holds it grey.
      agreeEnds:
        mode === 'lead' &&
        lead.othersGreen &&
        !ownEscalate &&
        choices.some((c) => c.kind === 'agree_program') &&
        all.every((o, j) => j === i || !holdsGrey(o)),
    };
  });
}

/**
 * The Lead's own live round-2 comments of an actionable field (contract § 3.2): the comments that carry the own-comment
 * keys (`decidable` present), withdrawn ones left out. Only "Escalate to TPB" (exactly `choices`); no program response.
 */
function toOwnVm(f: AssessmentField, lead: LeadContext): ThreadItemVm[] {
  if (!isAssessed(f)) return [];
  return f.comments
    .filter((c) => c.decidable !== undefined && c.state !== 'withdrawn')
    .map((c) => ({
      commentId: c.id,
      who: reviewerLabel(c.author),
      date: romeDay(c.createdAt),
      text: c.body,
      valueThen: null,
      response: null,
      unchanged: false,
      clarifications: [],
      decision: c.decision
        ? { kind: c.decision.decision, label: DECISION_LABELS[c.decision.decision].taken, text: c.decision.body ?? '', date: romeDay(c.decision.decidedAt) }
        : null,
      choices: lead.decide && c.decidable ? (c.choices ?? []).filter((kind) => offered(f, 'lead', kind)).map((kind) => ({ kind, label: DECISION_LABELS[kind].offer })) : [],
      pending: false,
      agreeEnds: false,
      own: true,
      mode: 'lead' as const,
      lead: null,
      tpb: null,
      caseTag: null,
      noteOptional: false,
      canDelete: false,
    }));
}

type FieldsOfView = Pick<AssessmentView, 'sections' | 'other'>;
const fieldsOfView = (view: FieldsOfView): readonly AssessmentField[] => [...view.sections.flatMap((s) => s.fields), ...view.other];

/** The list a field of the view holds, as sent: null when the view has no such field, it does not apply or it is not a list. */
function heldList(fields: readonly AssessmentField[], key: string): readonly unknown[] | null {
  const found = fields.find((f) => f.key === key);
  return found && !found.notApplicable && Array.isArray(found.value) ? found.value : null;
}

/**
 * F-028: the list a field holds, for another field to say what it has there (the evidences of the Evidence section,
 * a step 3 evidence list of an Innovation Package). Null = nothing can be said: absent, not applicable, not a list, or
 * empty and not required. F-033's own rule, not `quietlyEmpty`: whether the key changed since round 1 (F-064) says
 * nothing about what Reporting holds now.
 */
function readableList(fields: readonly AssessmentField[], key: string): readonly unknown[] | null {
  const found = fields.find((f) => f.key === key);
  return found && !emptyAndOptional(found) ? heldList(fields, key) : null;
}

/**
 * The evidences an Innovation Package keeps for its Impact Area tags. It has no Evidence section: Reporting flags them
 * on the step 3 evidence (core innovation and every enabler, either level) and warns the program when an area scored
 * Principal has none there. `complete` = the three sources are in the view; when one is missing (hidden by the
 * configuration, a snapshot older than the lists) the flagged evidence may sit there, so a missing one is not claimed.
 * Null = the view has none of them (not a package, or nothing to read).
 */
function packageTagEvidence(fields: readonly AssessmentField[]): { readonly items: readonly unknown[]; readonly complete: boolean } | null {
  const core = PACKAGE_CORE_EVIDENCE_KEYS.map((key) => heldList(fields, key));
  const enablers = heldList(fields, COMPLEMENTARY_KEY);
  const sources = [...core, enablers];
  if (sources.every((list) => list === null)) return null;
  return { items: [...core.flatMap((list) => list ?? []), ...complementaryEvidenceEntries(enablers)], complete: sources.every((list) => list !== null) };
}

/** Where the fields of one result read their evidence: the Evidence section, or for an Innovation Package its step 3 lists. */
function evidenceContextOf(view: FieldsOfView): EvidenceContext {
  const fields = fieldsOfView(view);
  const lists: EvidenceLists = (key) => readableList(fields, key);
  const own = lists(EVIDENCE_KEY);
  if (own !== null) return { tags: own, tagsComplete: true, lists };
  const pack = packageTagEvidence(fields);
  return { tags: pack?.items ?? null, tagsComplete: pack?.complete ?? true, lists };
}

/**
 * The evidence of a readiness / use level, for the card to list under it (`levelEvidence`). Null (nothing on the card)
 * also for a level with no value and for a level 0 with no evidence: Reporting asks for none there (its rule is "a
 * readiness level other than 0 has an evidence flagged for it"), so "none flagged" would read as a gap that is not one.
 */
function levelEvidenceOf(f: AssessmentField, lists: EvidenceLists, level: number | null): readonly TagEvidenceItem[] | null {
  if (f.notApplicable || isEmpty(f.value)) return null;
  const items = levelEvidence(f.key, lists);
  return items && !items.length && level === 0 ? null : items;
}

/**
 * The evidence of an Innovation Use result's user numbers, for the card to list under each number field
 * (`useNumbersEvidence`). Null when the field holds no numbers (not applicable, empty, only blank rows), as a level
 * with no value has no block.
 */
function useNumbersEvidenceOf(f: AssessmentField, lists: EvidenceLists): readonly TagEvidenceItem[] | null {
  const noNumbers = isEmpty(f.value) || (Array.isArray(f.value) && f.value.every(isBlankEntry));
  return f.notApplicable || noNumbers ? null : useNumbersEvidence(f.key, lists);
}

/**
 * A list whose rows carry their own evidence link (the current use of the core innovation of an Innovation Package:
 * actors, organizations, measures), row by row: the same text as the flat value without the link, and the link beside
 * it. Null when the field has no such rows (the flat text stays).
 */
function linkRowsOf(f: AssessmentField): readonly EvidenceLinkRowVm[] | null {
  if (f.notApplicable || !Array.isArray(f.value)) return null;
  const items = (f.value as Json[]).filter((v) => !isBlankEntry(v));
  if (!items.length || !items.every(isObject) || !hasRowEvidence(items)) return null;
  const { lists } = listsOf(f);
  return items.map((raw) => {
    const entry = raw as Readonly<Record<string, Json>>;
    const rest = Object.fromEntries(Object.entries(entry).filter(([k]) => k !== ROW_EVIDENCE_KEY));
    return { text: isBlankEntry(rest) ? '' : entryText(rest, f.labels, lists), evidence: rowEvidence(entry) };
  });
}

/** F-028: an evidence field read as one row per evidence, text beside the names it is tagged for. */
function evidenceRowsOf(f: AssessmentField): readonly EvidenceRowVm[] | null {
  if (f.notApplicable || !Array.isArray(f.value)) return null;
  const items = (f.value as Json[]).filter((v) => !isBlankEntry(v));
  if (!items.length || !items.every((v) => isObject(v) && isEvidence(v))) return null;
  const lists = f.subfieldLists ? { ...SUBFIELD_LISTS, ...f.subfieldLists } : SUBFIELD_LISTS;
  return items.map((v) => ({ text: entryText(v, f.labels, lists), tags: evidenceTags(v as Readonly<Record<string, unknown>>) }));
}

/**
 * F-052: a list field whose entries hold levels (IP complementary innovations), entry by entry, each subfield as the flat
 * text reads it plus its level number. The `<level>_number` subfield is not repeated when its level shows that number.
 * Null when the field takes no levels or holds no entry (the flat text stays).
 */
function levelEntriesOf(f: AssessmentField): readonly (readonly EntryPartVm[])[] | null {
  if (f.notApplicable || !hasLevelSubfields(f.key) || !Array.isArray(f.value)) return null;
  const items = (f.value as Json[]).filter((v) => !isBlankEntry(v));
  if (!items.length || !items.every(isObject)) return null;
  const { lists } = listsOf(f);
  return items.map((raw) => {
    const entry = raw as Readonly<Record<string, Json>>;
    const shown = Object.entries(entry).filter(([k, v]) => !HIDDEN_SUBFIELDS.has(k) && !isEmpty(v));
    const parts = shown.map(([k, v]) => ({ key: k, label: humanize(k), level: subfieldLevelOf(f.key, k, entry, f.labels, lists[k]), text: entrySubfieldText(k, v, f.labels, lists) }));
    const told = new Set(parts.filter((p) => p.level !== null && levelNumberOf(entry[`${p.key}_number`]) === p.level).map((p) => `${p.key}_number`));
    return parts.filter((p) => !told.has(p.key)).map(({ label, level, text }) => ({ label, level, text }));
  });
}

/** F-052: every value of the view by key (sections and "Other fields"), for a level to find its `_number` beside it. */
function valuesOf(view: FieldsOfView): Readonly<Record<string, unknown>> {
  return Object.fromEntries(fieldsOfView(view).map((f) => [f.key, f.value]));
}

/** What the fields of one result read their evidence from (built once per view, `evidenceContextOf`). */
export interface EvidenceContext {
  /** The evidences a Principal Impact Area tag picks its own from; null = the result has none to read. */
  readonly tags: readonly unknown[] | null;
  /** False when part of those evidences is not in the view: a tag with none is then not said to miss it. */
  readonly tagsComplete: boolean;
  /** The list a field holds, by key (a level reads its evidence there). */
  readonly lists: EvidenceLists;
}
const NO_EVIDENCE: EvidenceContext = { tags: null, tagsComplete: true, lists: () => null };

/**
 * `evidence` = where the fields of the result read their evidence (null = nowhere: no block on any card), for the
 * Impact Area tags and the levels to list theirs. `values` = the view's values by key (F-052: a level reads the
 * `_number` beside it).
 */
export function toFieldVm(
  f: AssessmentField,
  writable: boolean,
  lead: LeadContext = NO_LEAD,
  evidence: EvidenceContext | null = null,
  values: Readonly<Record<string, unknown>> = {},
): FieldVm {
  const leadThread = toThreadVm(f, lead);
  const ev = evidence ?? NO_EVIDENCE;
  const levelNumber = displayLevelOf(f, values);
  const tags = tagEvidence(f.key, f.value, ev.tags, f.labels?.['tag_levels']);
  return {
    ...cardStatus(f, writable),
    label: fieldLabel(f.key, f.label),
    // Reporting's help text of the field (catalog `description`); absent = no tooltip.
    tip: f.description ?? '',
    isCore: isAssessed(f) && f.core,
    isHidden: false,
    isView: !isAssessed(f),
    value: formatValue(f),
    before: beforeOf(f),
    scale: null,
    levelNumber,
    levelEntries: levelEntriesOf(f),
    iaGroupStart: false,
    tagEvidence: tags && !tags.items.length && !ev.tagsComplete ? null : tags,
    levelEvidence: levelEvidenceOf(f, ev.lists, levelNumber),
    useNumbersEvidence: useNumbersEvidenceOf(f, ev.lists),
    linkRows: linkRowsOf(f),
    evidenceRows: f.key === EVIDENCE_KEY ? evidenceRowsOf(f) : null,
    complementary: f.key === COMPLEMENTARY_KEY && !f.notApplicable ? complementaryEntries(f.value, f.labels, f.entryElements) : null,
    carried: isCarried(f),
    updated: f.updated === true,
    leadThread,
    leadOwn: toOwnVm(f, lead),
    // Open while a comment waits, or one the program accepted but did not change (item 2: the Lead must see it to escalate).
    threadOpen: leadThread.some((t) => t.pending || t.unchanged),
    threadTitle: threadTitleOf(f, lead.mode ?? 'lead'),
    acceptedUnchanged: acceptedUnchangedOf(f, lead, leadThread),
    notImplemented: notImplementedOf(f),
  };
}

// ---------- Theory of Change ----------

/** A ToC card's status: the field's own, plus (F-064) the whole-value Before of an answer card. */
type TocStatus = CardStatusVm & Pick<TocCardVm, 'before'>;

const blankCard = (status: TocStatus): TocCardVm => ({
  ...status,
  eyebrow: '',
  levelChip: '',
  links: [],
  contrib: null,
  target: null,
});

const asNumber = (v: Json): number | null =>
  typeof v === 'number' ? v : typeof v === 'string' && v.trim() && !isNaN(+v) ? +v : null;

type TocEntry = Readonly<Record<string, Json>>;

/**
 * F-064: what a contribution card compares against. `null` = nothing to compare (round 1, not updated, no `previous`):
 * the card as it always was. `'new'` = the previous load had no matching entry. Otherwise the paired previous entry,
 * read with the previous labels merged over the current ones.
 */
type PrevEntry = { readonly entry: TocEntry; readonly labels: FieldLabels | null } | 'new' | null;

const NUMBER_SUBFIELDS: ReadonlySet<string> = new Set(['target', 'contribution_to_target']);

/** The text of one ToC subfield, as its link shows it ('—' when empty). */
const subfieldText = (k: string, v: Json, labels: FieldLabels | null): string =>
  isEmpty(v)
    ? '—'
    : Array.isArray(v)
      ? v.map((x) => entryText(x, labels)).join('; ')
      : scalarText(v, labels, SUBFIELD_LISTS[k], k in SUBFIELD_LISTS);

const numberText = (v: Json): string => {
  const n = asNumber(v);
  return n === null ? '—' : String(n);
};

/**
 * One ToC contribution: level chip, the chain of links, contribution and target (every element shown, FR-9). With a
 * paired previous entry (F-064), each subfield that reads differently gets its old text as `before`, the two numbers
 * as `targetBefore` / `contribBefore`; a subfield empty now but filled before still shows, as "—" with its Before.
 */
function contributionCard(
  entry: TocEntry,
  n: number,
  labels: FieldLabels | null,
  status: TocStatus,
  prev: PrevEntry = null,
): TocCardVm {
  const old = prev !== null && prev !== 'new' ? prev : null;
  const keys = [...Object.keys(entry), ...(old ? Object.keys(old.entry).filter((k) => !Object.hasOwn(entry, k)) : [])].filter(
    (k) => !NUMBER_SUBFIELDS.has(k) && !HIDDEN_SUBFIELDS.has(k),
  );
  const links: TocLinkVm[] = keys.flatMap((k) => {
    const value = subfieldText(k, entry[k], labels);
    const before = old ? subfieldText(k, old.entry[k], old.labels) : value;
    if (isEmpty(entry[k]) && before === value) return [];
    return [{ label: subfieldLabel(k, entry, labels), code: '', value, ...(before !== value ? { before } : {}) }];
  });
  const numberBefore = (k: string): string | undefined => {
    if (!old) return undefined;
    const was = numberText(old.entry[k]);
    return was === numberText(entry[k]) ? undefined : was;
  };
  const targetBefore = numberBefore('target');
  const contribBefore = numberBefore('contribution_to_target');
  return {
    ...blankCard({ ...status, before: null }),
    eyebrow: `Contribution ${n}`,
    levelChip: isEmpty(entry['level'])
      ? ''
      : labelOf(entry['level'], labels, SUBFIELD_LISTS['level']),
    links,
    contrib: asNumber(entry['contribution_to_target']),
    target: asNumber(entry['target']),
    ...(targetBefore !== undefined ? { targetBefore } : {}),
    ...(contribBefore !== undefined ? { contribBefore } : {}),
    ...(prev === 'new' ? { isNew: true } : {}),
  };
}

/** A ToC field shown as one card (a yes/no answer, a narrative, an empty list). */
function answerCard(f: AssessmentField, status: TocStatus): TocCardVm {
  return {
    ...blankCard(status),
    eyebrow: f.label,
    levelChip: f.core && isAssessed(f) ? 'Core' : '',
    links: [{ label: 'Answer', code: '', value: formatValue(f) }],
    tip: f.description ?? '',
  };
}

/** The entries of a ToC list value: objects only, blank ones out (Reporting's all-null placeholder). */
const tocEntries = (value: Json, notApplicable: boolean): readonly TocEntry[] =>
  !notApplicable && Array.isArray(value) ? value.filter(isObject).filter((e) => !isBlankEntry(e)) : [];

/**
 * F-064 pairing rule. The entries carry no id, so a current entry is matched to a previous one by what identifies a
 * contribution in Reporting, most specific first: `ids(e)[0]` (ToC result + KPI), then `ids(e)[1]` (ToC result alone,
 * so a KPI change still pairs and shows its Before), each previous entry used once, first match in the previous order.
 * Entries that have no identity at all (no ToC result) pair by position among the identity-less ones. A current entry
 * left unmatched is new; a previous one left unmatched was removed. Result: for each current entry, the index of its
 * previous entry or null.
 */
function pairEntries(now: readonly TocEntry[], was: readonly TocEntry[], ids: (e: TocEntry) => readonly string[]): (number | null)[] {
  const out: (number | null)[] = now.map(() => null);
  const used = new Set<number>();
  for (let tier = 0; tier < 2; tier++)
    now.forEach((e, i) => {
      const id = ids(e)[tier];
      if (out[i] !== null || id === undefined) return;
      const j = was.findIndex((w, wi) => !used.has(wi) && ids(w)[tier] === id);
      if (j >= 0) {
        out[i] = j;
        used.add(j);
      }
    });
  const bare = was.map((_, wi) => wi).filter((wi) => !used.has(wi) && !ids(was[wi]).length);
  now.forEach((e, i) => {
    if (out[i] !== null || ids(e).length || !bare.length) return;
    out[i] = bare.shift()!;
    used.add(out[i]!);
  });
  return out;
}

const tocIds = (e: TocEntry): readonly string[] =>
  isEmpty(e['toc_result']) ? [] : [`${String(e['toc_result'])}|${isEmpty(e['kpi']) ? '' : String(e['kpi'])}`, String(e['toc_result'])];
const programIds = (e: TocEntry): readonly string[] => (isEmpty(e['program']) ? [] : [String(e['program'])]);

/** What a removed entry reads as in "Removed in Reporting Tool:": its statement, else its Output/Outcome, else all of it. */
const removedText = (e: TocEntry, labels: FieldLabels | null): string =>
  !isEmpty(e['hlo_statement'])
    ? subfieldText('hlo_statement', e['hlo_statement'], labels)
    : !isEmpty(e['toc_result'])
      ? subfieldText('toc_result', e['toc_result'], labels)
      : entryText(e, labels);

/** The paired previous entries of `now` (`null` = nothing to compare) and the previous ones left over. */
function compare(
  now: readonly TocEntry[],
  was: readonly TocEntry[] | null,
  labels: FieldLabels | null,
  ids: (e: TocEntry) => readonly string[],
): { readonly prev: readonly PrevEntry[]; readonly gone: readonly TocEntry[] } {
  if (!was) return { prev: now.map(() => null), gone: [] };
  const pairs = pairEntries(now, was, ids);
  return {
    prev: pairs.map((j) => (j === null ? 'new' : { entry: was[j], labels })),
    gone: was.filter((_, wi) => !pairs.includes(wi)),
  };
}

const withoutNested = (e: TocEntry): TocEntry => {
  const { toc_entries: _, ...rest } = e;
  return rest;
};

/**
 * F-064: the "Removed in Reporting Tool:" lines of the previous entries left unmatched. A removed program lists each of
 * its contributions under its name (its name alone when it had none).
 */
function removedOf(key: string, gone: readonly TocEntry[], labels: FieldLabels | null): string[] {
  if (key !== 'contributors.science_programs') return gone.map((e) => removedText(e, labels));
  return gone.flatMap((program) => {
    const name = isEmpty(program['program']) ? 'Program' : labelOf(program['program'], labels, SUBFIELD_LISTS['program']);
    const nested = tocEntries(program['toc_entries'], false);
    return nested.length ? nested.map((e) => `${name} · ${removedText(e, labels)}`) : [name];
  });
}

/**
 * The Theory of Change section (FR-9, OQ-7): complete, whatever the configuration. `toc.entries` gives one card per
 * contribution, `contributors.science_programs` one group per contributing program. A field's mark and buttons sit
 * on its first card (`id` = the field key); its other cards read `key#n`.
 */
export function toTocVm(
  fields: readonly AssessmentField[],
  writable: boolean,
  lead?: (f: AssessmentField) => LeadContext,
  reviewed: (f: AssessmentField) => boolean = isGreen,
  approved: (f: AssessmentField) => boolean = isGreen,
): TocVm {
  const main: TocCardVm[] = [];
  const programGroups: TocGroupVm[] = [];
  const removed: string[] = [];
  let count = 0;
  for (const f of fields) {
    // Round 2 (Lead): the field's round-1 thread and own comments go on its first card, as on a field card.
    const context = lead?.(f) ?? NO_LEAD;
    const leadThread = toThreadVm(f, context);
    const thread = { leadThread, leadOwn: toOwnVm(f, context), threadOpen: leadThread.some((t) => t.pending || t.unchanged), threadTitle: threadTitleOf(f, context.mode ?? 'lead'), acceptedUnchanged: acceptedUnchangedOf(f, context, leadThread), notImplemented: notImplementedOf(f) };
    const status = (i: number): TocStatus =>
      i === 0
        ? { ...cardStatus(f, writable), ...thread, before: null }
        : { ...cardStatus(f, false, `${f.key}#${i}`), states: [], nowInReporting: '', actions: null, before: null };
    const entries = tocEntries(f.value, f.notApplicable);
    // F-064: what an updated round-2 field held before, entry by entry (null = nothing to compare with). The labels of
    // the previous load win over the current ones, as on a field card's Before.
    const p = f.updated ? f.previous : undefined;
    const was = p ? tocEntries(p.value, p.notApplicable) : null;
    const wasLabels = p ? mergeLabels(f.labels, p.labels) : null;
    if (!entries.length) {
      // Every contribution gone: the empty card plus "Removed in Reporting Tool:". A plain answer (Yes/No, a
      // narrative) keeps the field card's whole-value Before / Now: one value, nothing to pair.
      if (was?.length) {
        removed.push(...removedOf(f.key, was, wasLabels));
        main.push(answerCard(f, status(0)));
      } else main.push(answerCard(f, { ...status(0), before: beforeOf(f) }));
      continue;
    }
    if (f.key === 'contributors.science_programs') {
      let card = 0;
      const programs = compare(entries, was, wasLabels, programIds);
      removed.push(...removedOf(f.key, programs.gone, wasLabels));
      entries.forEach((entry, pi) => {
        const nested = tocEntries(entry['toc_entries'], false);
        const rest = withoutNested(entry);
        const wasProgram = programs.prev[pi];
        // A new program: every one of its contributions is new. A paired one: its own subfields and its contributions
        // compare with the previous program's.
        const wasRest: PrevEntry = wasProgram === null || wasProgram === 'new' ? wasProgram : { entry: withoutNested(wasProgram.entry), labels: wasProgram.labels };
        const wasNested = wasProgram === null ? null : wasProgram === 'new' ? [] : tocEntries(wasProgram.entry['toc_entries'], false);
        const pairs = compare(nested, wasNested, wasLabels, tocIds);
        const name = isEmpty(entry['program'])
          ? `Program ${pi + 1}`
          : labelOf(entry['program'], f.labels, SUBFIELD_LISTS['program']);
        if (wasProgram !== null && wasProgram !== 'new') removed.push(...pairs.gone.map((e) => `${name} · ${removedText(e, wasLabels)}`));
        const items = nested.length
          ? nested.map((e, i) => contributionCard(e, i + 1, f.labels, status(card++), pairs.prev[i]))
          : [{ ...contributionCard(rest, 1, f.labels, status(card++), wasRest), eyebrow: f.label }];
        if (nested.length)
          items[0] = {
            ...items[0],
            links: [...contributionCard(rest, 0, f.labels, status(0), wasRest === 'new' ? null : wasRest).links, ...items[0].links],
          };
        count += nested.length;
        programGroups.push({
          code: `${pi + 1}`,
          name,
          countText: nested.length + (nested.length === 1 ? ' contribution' : ' contributions'),
          showHead: true,
          items,
        });
      });
      continue;
    }
    const pairs = compare(entries, was, wasLabels, tocIds);
    removed.push(...removedOf(f.key, pairs.gone, wasLabels));
    entries.forEach((entry, i) => main.push(contributionCard(entry, i + 1, f.labels, status(i), pairs.prev[i])));
    count += entries.length;
  }
  const groups: TocGroupVm[] = [
    ...(main.length ? [{ code: '', name: '', countText: '', showHead: false, items: main }] : []),
    ...programGroups,
  ];
  return {
    groups,
    count,
    programs: Math.max(programGroups.length, count > 0 ? 1 : 0),
    reviewed: fields.filter((f) => isAssessed(f) && reviewed(f)).length,
    approved: fields.filter((f) => isAssessed(f) && approved(f)).length,
    escalated: fields.filter((f) => isAssessed(f) && isEscalated(f)).length,
    highlighted: fields.filter((f) => isAssessed(f) && isHighlighted(f)).length,
    assessed: fields.filter(isAssessed).length,
    removed,
  };
}

// ---------- Page ----------

/**
 * QA-02 (a), read from the server status (front contract § 3): an Admin acting as TPB opened a round-2 result that sits at
 * Pending PPU while the TPB's own assessment never ended. A TPB who finished leaves it `escalated`, so this is a result the
 * Lead sent straight to the PPU: the TPB step is not the one in progress and never will be. A real TPB gets a 404 there.
 * Once the PPU ends it (Quality Assessed, or Unresolved when step 5 closed) the status no longer tells it from a result the
 * Lead closed itself, so the Lead's rulings decide (`leadSentStraightToPpu`, Santi on 10217 after the PPU's Done).
 */
export function tpbNeverReviews(view: TpbNeverReviewsView): boolean {
  const role = view.header.reviewerRole ?? view.actingRole ?? null;
  if (view.round !== 2 || role !== 'TPB' || (view.assessment?.status ?? 'pending') !== 'pending') return false;
  if (view.header.status === 'pending_ppu') return true;
  return PPU_ENDED.has(view.header.status) && leadSentStraightToPpu([...(view.sections ?? []).flatMap((s) => s.fields), ...(view.other ?? [])]);
}

type TpbNeverReviewsView = Pick<AssessmentView, 'round' | 'assessment' | 'header'> & Pick<Partial<AssessmentView>, 'actingRole' | 'sections' | 'other'>;
/** Where a straight-to-PPU result ends after the PPU (qa-status.ts): Done on every case, or step 5 closed first. */
const PPU_ENDED: ReadonlySet<string> = new Set(['quality_assessed', 'unresolved']);

/** "Step 4 · name" of the step the view was built for; a result that never goes through the TPB names no TPB step. */
function stepLabel(view: TpbNeverReviewsView): string | null {
  if (tpbNeverReviews(view)) return 'Sent to PPU';
  return view.header.step ? `Step ${view.header.step.position} · ${view.header.step.name}` : null;
}

/**
 * The Admin reading round 1 (LRL-R-4): that round has no "Act as", so the banner sends the Admin to Round 2 instead
 * (Mariagiulia, 2026-12-18: "pick a role in Act as" on round 1 pointed at a control the page does not draw).
 */
export const EARLIER_ROUND_BANNER = 'Round 1 is read only: it shows the result as it was when round 1 ended. To review this result, open Round 2.';

/** The read-only banner (FR-23). `stepName` is the role's step of the timeline. */
export function readOnlyBanner(
  reason: AssessmentReadOnlyReason | null,
  view: Pick<AssessmentView, 'assessment' | 'header'> & Pick<Partial<AssessmentView>, 'actingRoles' | 'actingRole' | 'round' | 'sections' | 'other'>,
  mode: ReviewerMode = 'assessor',
): string | null {
  const step = stepLabel({ ...view, round: view.round ?? 1 }) ?? 'Your step';
  // QA-02 (a): no TPB step to name as open or closed, and no role to pick to act on it; the result skipped it.
  const skippedTpb =
    (reason === 'step_upcoming' || reason === 'step_closed' || reason === 'admin_read_only') && tpbNeverReviews({ ...view, round: view.round ?? 1 });
  if (skippedTpb) return 'This result went straight to the PPU, so the TPB does not review it. The assessment is read only.';
  switch (reason) {
    case null:
      return null;
    case 'admin_read_only':
      return view.actingRoles?.length
        ? 'View only. To act as a reviewer on this result, pick a role in "Act as".'
        : 'View only for admins: you are not assigned to assess this timeline.';
    case 'step_upcoming':
      return `${step} has not opened yet. You can read the assessment.`;
    case 'step_closed':
      return `${step} is closed. The assessment is read only.`;
    case 'no_step':
      return 'Your role has no step in this timeline. The assessment is read only.';
    case 'auto_validated':
      return 'Auto-validated: this result is not assessed.';
    case 'finished': {
      const a = view.assessment;
      const who = reviewersLabel(a?.assessedBy);
      // P2-3917: the last Done closed the result by itself.
      if (mode === 'ppu' && a?.status === 'quality_assessed')
        return `Every case is done: ${who} closed the result as Quality Assessed${a.finishedAt ? ' on ' + romeDay(a.finishedAt) : ''}.`;
      return `Finished by ${who}${a?.finishedAt ? ' on ' + romeDay(a.finishedAt) : ''}.`;
    }
    default:
      return 'The assessment is read only.';
  }
}

export function toHeaderVm(view: AssessmentView, canAct: boolean = view.writable, mode: ReviewerMode = 'assessor'): ResultHeaderVm {
  const h = view.header;
  const pill = qaStatusPill(h.status);
  const a = view.assessment;
  const ended = !!a && a.status !== 'pending';
  const assessor = reviewersLabel(a?.assessedBy);
  const programName = `${h.program.code} ${h.program.name}`.trim();
  const step = stepLabel(view);
  const locked = canAct && !ended && !isJudge(mode);
  const leadRoundTwo = mode === 'lead' && viewRound(view) === 2;
  return {
    code: String(h.resultCode),
    title: h.title ?? 'Untitled result',
    type: h.resultType.label,
    programCode: h.program.code,
    programName,
    timeline: h.timeline.name,
    step: step ?? 'No step',
    status: pill.label,
    statusClass: pill.cls,
    isAuto: h.status === 'auto_validated',
    assessor,
    // FR-5: round 1 lists every reviewer who wrote or signed, as they act; round 2 and the rest show the finisher at the end.
    showAssessedBy: ended || (view.round !== 2 && !!a?.assessedBy.length),
    instructions: isAutoValidated(view)
      ? AUTO_VALIDATED_INSTRUCTIONS
      : canAct && mode === 'tpb'
        ? TPB_INSTRUCTIONS
        : canAct && mode === 'ppu'
          ? fieldsOfView(view).some((f) => (f.thread ?? []).some((t) => isCase(t, 'ppu') && isNotImplementedItem(t)))
            ? PPU_INSTRUCTIONS_BOTH
            : PPU_INSTRUCTIONS
      : canAct
        ? leadRoundTwo
          ? LEAD_ROUND_TWO_INSTRUCTIONS
          : ASSESSOR_INSTRUCTIONS
        : view.writable
          ? READING_INSTRUCTIONS
          : READ_ONLY_INSTRUCTIONS,
    // Comments become visible to the program only when the assessment ends (FR-14, FR-15).
    locked,
    lockedNote: locked ? (leadRoundTwo ? LEAD_ROUND_TWO_LOCKED_NOTE : LOCKED_NOTE) : '',
    reportingUrl: h.reportingUrl ?? null,
    details: [
      { label: 'Science program', value: programName },
      { label: 'Timeline', value: h.timeline.name },
      { label: 'Step', value: step ?? '—' },
      { label: 'Assessed by', value: ended || (view.round !== 2 && !!a?.assessedBy.length) ? assessor : '—' },
    ],
  };
}

/**
 * The status Finish would give now. Round 1: returned while a core field is grey or any comment stands, which the
 * result shows as Assessed: a round-1 Finish happens in step 1, before the program sees the comments in step 2
 * (F-034; the server reads Returned to program once step 2 starts). Round 2
 * (contract § 4.3): Quality Assessed when no core field is effectively grey, else escalated, which the result shows
 * as Pending for TPB review (a grey core field with no escalate is refused by the server, not announced here). QA-02
 * (a): with not-implemented decisions and no live escalate the result goes straight to the PPU (Pending PPU).
 */
function finishOutcome(view: AssessmentView, assessed: readonly AssessmentField[]): string {
  // An `all`-scope Lead (FR-11) is refused while any other Assessed field is grey (it cannot be escalated, § 7.7): what
  // reaches here is blocked-free, so a grey field can only be a core one and this stays core-only on purpose.
  const grey = assessed.some((f) => f.core && !isGreen(f));
  if (view.round === 2) {
    if (!grey) return STATUS_LABELS.quality_assessed;
    const straightToPpu = assessed.some(isNotImplemented) && !assessed.some(isEscalated);
    return straightToPpu ? STATUS_LABELS.pending_ppu : STATUS_LABELS.pending_tpb_review;
  }
  return grey || returnsOnAnyComment(view) ? STATUS_LABELS.assessed : STATUS_LABELS.quality_assessed;
}

/**
 * TPB (P2-3916 § 5): Pending PPU once any item sides with the assessor, Quality Assessed when all side with the
 * program. QA-02 (a): a not-implemented comment on the result is the PPU's case whatever the TPB decides, so its field
 * stays grey and the TPB's end goes to the PPU too. `fields` = every Assessed field (such a field may carry no
 * escalated comment, so it is not among the ones the TPB counts).
 */
function tpbOutcome(fields: readonly AssessmentField[]): string {
  const toPpu = fields.some((f) => (f.thread ?? []).some((t) => t.decision?.decision === 'tpb_agree_assessor' || isOpenNotImplemented(t)));
  return toPpu ? STATUS_LABELS.pending_ppu : STATUS_LABELS.quality_assessed;
}

/**
 * `writes` off = the page shows what the API says but offers no write button (validate, comment, finish), even to
 * a caller who may write. The banner and `writable` still say what the API said.
 */
/**
 * `me`: the caller's user id. `leadCaller`: the caller reads this round-2 view as the Lead (the store tells it from the
 * Admin's acting role or the caller's Lead assignment); only then is a delete offered.
 */
export function toReviewVm(
  view: AssessmentView,
  writes = true,
  me: number | null = null,
  reader: ReviewerMode | boolean = false,
  /**
   * Round 1 with step 1 closed (or not known yet for an Admin acting): the server's Finish asks EVERY Assessed field
   * (`unreviewedKeys`, FR-6), not only the core ones, so the Yes/No does not hide any of them.
   */
  allAssessedAsked = false,
): ReviewVm {
  const mode: ReviewerMode = typeof reader === 'boolean' ? (reader ? 'lead' : 'assessor') : reader;
  const leadCaller = mode === 'lead';
  const writable = view.writable;
  // Nothing is assessed on an auto-validated result, whatever the caller may write elsewhere.
  const auto = isAutoValidated(view);
  const canAct = writable && writes && !auto && !isRemoved(view);
  const roundTwo = view.round === 2;
  // P-16 (FR-11, DD-8): the Lead's scope; the TPB and the PPU always read core only.
  const scope: LeadScope = roundTwo && mode === 'lead' ? (view.leadScope ?? 'core') : 'core';
  const fieldsOf = (fields: readonly AssessmentField[]): readonly AssessmentField[] =>
    auto ? fields.map(asContext) : roundTwo ? fields.map(leadContext) : fields;
  // F-033: the fields the page shows, before anything is counted (a hidden field never asks for attention).
  // Santi, 10-dic-2026: the ToC's one Yes/No decides which of its questions apply; empty or unknown shows everything.
  const planned = allAssessedAsked ? null : plannedBranch(view.sections.flatMap((s) => s.fields).find((f) => f.key === PLANNED_RESULT_KEY)?.value);
  const shownOf = (s: AssessmentSection): readonly AssessmentField[] =>
    // An `all`-scope Lead must reach every Assessed field (Finish waits for each), so none of them is hidden when empty.
    fieldsOf(s.fields).filter((f) =>
      s.key === TOC_SECTION_KEY
        ? !isHiddenByPlannedResult(f, planned) || (scope === 'all' && isAssessed(f))
        : // Step 1 closed: the server's Finish asks every Assessed field, so none of them is hidden when empty either.
          !quietlyEmpty(f) || ((scope === 'all' || allAssessedAsked) && isAssessed(f)),
    );
  const shownSections = view.sections
    .map((s) => ({ section: s, fields: shownOf(s) }))
    .filter(({ section, fields }) => fields.length > 0 || section.fields.length === 0);
  const assessed = shownSections.flatMap((s) => s.fields).filter(isAssessed);
  // The fields still grey in the reader's scope (core only, or every actionable one for an `all`-scope Lead).
  const greyCores = assessed.filter((f) => inScope(f, scope) && !isGreen(f)).map((f) => f.key);
  const remove = canAct && deleteOpen(view, leadCaller);
  const judge = isJudge(mode);
  // The TPB and the PPU write no check and no comment: the cards offer nothing, the threads take the decisions.
  const cardAct = canAct && !judge;
  // The one field-state rule (T1, `core/domain/field-state.ts`): handled, counted, blocking Finish, ToC reviewed.
  // changes/round-one-finish-all-fields (DD-3, P-5): the reader's `scope` is read only by `blocksFinish`. The server's
  // round-1 sign-off (step 1 open) asks every shown Assessed field and looks at no role, so the footer names them all:
  // the finish scope is `all` there. Step 1 closed (`allAssessedAsked`) and round 2 read what they read before. The
  // mapper's own `scope` above (show rules, `greyCores`, `othersGreen`) is untouched, so nothing is un-hidden.
  const finishScope: LeadScope = view.round !== 2 && !allAssessedAsked ? 'all' : scope;
  const fieldReader = { round: view.round, mode, scope: finishScope };
  const stateOf = (f: AssessmentField) => fieldState(f, fieldReader);
  const resolved = (f: AssessmentField) => stateOf(f).handled;
  const counted = assessed.filter((f) => stateOf(f).counted);
  const lead = (f: AssessmentField): LeadContext => ({
    mode: judge ? mode : 'lead',
    decide: writes && !auto && !isRemoved(view),
    othersGreen: !judge && greyCores.every((k) => k === f.key),
    remove,
    me,
    roundTwoLead: roundTwo && mode === 'lead',
  });
  const evidence = evidenceContextOf(view);
  const values = valuesOf(view);
  const sections: ReviewSectionVm[] = shownSections.map(({ section: s, fields }) => {
    const isToc = s.key === TOC_SECTION_KEY;
    return {
      key: s.key,
      name: s.label,
      isToc,
      fields: isToc ? [] : fields.map((f) => toFieldVm(f, cardAct, lead(f), evidence, values)),
      // F-009: in round 1 the ToC "N reviewed" counts a commented field too, like `open` and the footer.
      toc: isToc ? toTocVm(fields, cardAct, lead, (f) => stateOf(f).tocReviewed, (f) => stateOf(f).green) : null,
      open: fields.filter((f) => isAssessed(f) && !resolved(f)).length,
    };
  });
  if (view.other.length) {
    sections.push({
      key: OTHER_SECTION_KEY,
      name: 'Other fields',
      isToc: false,
      fields: view.other.map((f) => toFieldVm({ ...f, mode: 'view' }, false, NO_LEAD, null, values)),
      toc: null,
      open: 0,
    });
  }
  // Round 1, step 1 open or unknown: the server's sign-off refusal, `ASSESSMENT_FIELDS_UNREVIEWED`: a shown Assessed field
  // neither green nor commented (`finishScope` is `all`). Step 1 closed: the core ones only, as before.
  // Round 2 (contract § 4.3): `ASSESSMENT_CORE_UNDECIDED`, a grey core field with no escalate.
  // TPB (P2-3916 § 6): `ASSESSMENT_CORE_UNDECIDED`, an escalated item with no TPB decision. The PPU has no Finish.
  const blocked = assessed.filter((f) => stateOf(f).blocksFinish);
  const finishBlockedBy = blocked.map((f) => f.label);
  const pending = (view.assessment?.status ?? 'pending') === 'pending';
  const canValidate = cardAct && pending;
  // F-067: what the footer still counts as open (`total - resolved` below: the same `counted` and `resolved`), marked
  // on its card. Only for a reader who validates: read only, the TPB and the PPU, nothing is marked.
  const openFields = canValidate ? counted.filter((f) => !resolved(f)) : [];
  const marked = markPending(sections, new Set(openFields.map((f) => f.key)));
  const openLabels = new Map(openFields.map((f) => [f.key, fieldLabel(f.key, f.label)] as const));
  const signoffs = signoffLines(view);
  // The Lead's round 2: the core fields it highlighted, each in ONE bucket (`highlightOf`: an escalate wins).
  const leadRoundTwo = roundTwo && mode === 'lead';
  const escalated = assessed.filter((f) => f.core && highlightOf(f) === 'escalate').length;
  const notImplemented = assessed.filter((f) => f.core && highlightOf(f) === 'not_implemented').length;
  return {
    header: toHeaderVm(view, canAct, mode),
    sections: marked,
    writable,
    banner: auto ? AUTO_VALIDATED_BANNER : readOnlyBanner(view.readOnlyReason, view, mode),
    resolved: counted.filter(resolved).length,
    total: counted.length,
    approved: counted.filter((f) => stateOf(f).green).length,
    // Round 1: handled without being green (a comment). Lead round 2: the highlighted ones (escalated, or not
    // implemented: QA-02 a), the same counts the Finish confirmation says; never a subtraction, so a green field with
    // the Lead's own comment is not "escalated".
    otherHandled: leadRoundTwo ? escalated + notImplemented : counted.filter((f) => resolved(f) && !stateOf(f).green).length,
    otherLabel: !leadRoundTwo ? 'with comments' : notImplemented === 0 ? 'escalated' : escalated === 0 ? 'not implemented' : 'highlighted',
    commented: judge ? counted.length : assessed.filter((f) => stateOf(f).openComments > 0).length,
    validated: assessed.filter(isGreen).length,
    canFinish: canAct && pending && mode !== 'ppu',
    mode,
    canValidate,
    tracksOpen: canAct && pending,
    escalated: leadRoundTwo ? escalated : null,
    notImplemented: leadRoundTwo ? notImplemented : null,
    finishTo: mode === 'ppu' || finishBlockedBy.length ? '' : judge ? tpbOutcome(assessed) : finishOutcome(view, assessed),
    finishBlockedBy,
    finishBlockedFields: blocked.map((f) => ({ key: f.key, label: f.label })),
    signoffs,
    signoffsInBanner: !auto && signoffs.length > 0 && signoffsTellTheEnd(view, mode),
    // In the order of the cards on screen (the ToC draws its contributing programs last, whatever the field order).
    pendingFields: marked.flatMap((s) => cardsOf(s).filter((c) => c.pending).map((c) => ({ key: c.id, label: openLabels.get(c.id) ?? c.id, sectionKey: s.key }))),
  };
}

/** Every card of a section, in the order the page draws them (a ToC field's extra cards read `key#n`). */
const cardsOf = (s: ReviewSectionVm): readonly CardStatusVm[] => (s.toc ? s.toc.groups.flatMap((g) => g.items) : s.fields);

/** F-067: the cards of the fields in `keys` carry `pending` (a ToC field on its first card, whose id is the field key). */
function markPending(sections: readonly ReviewSectionVm[], keys: ReadonlySet<string>): readonly ReviewSectionVm[] {
  if (!keys.size) return sections;
  const mark = <T extends CardStatusVm>(card: T): T => (keys.has(card.id) ? { ...card, pending: true } : card);
  return sections.map((s) => ({
    ...s,
    fields: s.fields.map(mark),
    toc: s.toc && { ...s.toc, groups: s.toc.groups.map((g) => ({ ...g, items: g.items.map(mark) })) },
  }));
}

/**
 * F-067 "Next to validate": the pending field that follows the reviewer's place in page order; past the last one, the
 * first of the page. The place is the card of the last jump (`after`) while its section is the one on screen
 * (`sectionKey`), even once that field is no longer pending (it was just validated); otherwise the start of the section
 * on screen. Null when nothing is pending.
 */
export function nextPending(page: ReviewVm, after: string | null, sectionKey: string | null): PendingFieldVm | null {
  if (!page.pendingFields.length) return null;
  const byKey = new Map(page.pendingFields.map((p) => [p.key, p] as const));
  const order = page.sections.flatMap((s) => cardsOf(s).map((c) => ({ key: c.id, sectionKey: s.key })));
  const last = after === null ? -1 : order.findIndex((c) => c.key === after && c.sectionKey === sectionKey);
  const start = last >= 0 ? last + 1 : Math.max(0, order.findIndex((c) => c.sectionKey === sectionKey));
  for (let i = 0; i < order.length; i++) {
    const hit = byKey.get(order[(start + i) % order.length].key);
    if (hit) return hit;
  }
  return null;
}

/**
 * F-055: an ended round-1 result reads "Finished by <every reviewer> on <end day>." (the banner) and "Finished by
 * <signer> on <day>" (a sign-off line) about the same end. The banner's "who" is the header's "Assessed by" word for
 * word, so it only adds its day: when that day is a sign-off day (or there is no end day), the sign-off lines say
 * everything it says and more (who signed, "changed later by"). An end on another day (the step-1 close, an Admin's
 * end later) and the PPU's "Every case is done" keep their own sentence. So does an Admin's end on a sign-off day: the
 * server's Admin end (`endAsAdmin`) adds the Admin to `assessedBy` with no sign-off, and only the end sentence names
 * them. An Admin who only wrote (no sign-off) also keeps both notices: the safe side, nobody drops out of sight.
 */
function signoffsTellTheEnd(view: AssessmentView, mode: ReviewerMode): boolean {
  const a = view.assessment;
  if (view.readOnlyReason !== 'finished' || !a?.signoffs?.length) return false;
  if (mode === 'ppu' && a.status === 'quality_assessed') return false;
  const signers = a.signoffs;
  if (a.assessedBy.some((p) => p.admin && !signers.some((s) => s.id === p.id))) return false;
  const end = a.finishedAt;
  return end === null || a.signoffs.some((s) => romeDay(s.signedAt) === romeDay(end));
}

/** FR-4: "Finished by A on 9 Dec 2026 · changed later by B; C" per sign-off, oldest first. Round 1 only. */
export function signoffLines(view: Pick<AssessmentView, 'round' | 'assessment'>): readonly string[] {
  if (view.round === 2) return [];
  return (view.assessment?.signoffs ?? []).map((s) => {
    const later = s.changedLaterBy.length ? ` · changed later by ${s.changedLaterBy.map((p) => reviewerLabel(p)).join('; ')}` : '';
    return `Finished by ${reviewerLabel(s)} on ${romeDay(s.signedAt)}${later}`;
  });
}

/**
 * Why Finish is refused, in the words the page uses for the 409 `ASSESSMENT_CORE_UNCOMMENTED` (one or several core
 * field labels); empty when nothing blocks it.
 */
/**
 * Round 2 (Lead): why Finish is refused, in the words the page uses for the 409 `ASSESSMENT_CORE_UNDECIDED` (contract
 * § 4.3); empty when nothing blocks it.
 */
/** TPB (P2-3916 § 6): why Finish is refused (`ASSESSMENT_CORE_UNDECIDED`); empty when nothing blocks it. */
export function escalatedUndecidedMessage(names: readonly string[]): string {
  return names.length ? `Decide the escalated comments first on: ${names.join(', ')}.` : '';
}

/**
 * An `all`-scope Lead (FR-11): Finish waits for every Assessed field, and only a core field can be escalated (§ 7.7), so
 * the reason says "field", not "core field", and tells where escalation is possible.
 */
export function fieldsUndecidedMessage(names: readonly string[]): string {
  return names.length
    ? `Validate ${names.length === 1 ? 'this field' : 'these fields'} first (a core field can be escalated to the TPB instead): ${names.join(', ')}.`
    : '';
}

export function coreUndecidedMessage(names: readonly string[]): string {
  return names.length ? `Approve or escalate ${names.length === 1 ? 'this core field' : 'these core fields'} first: ${names.join(', ')}.` : '';
}

/** FR-10: the Admin's Finish after the close, refused while Assessed fields are still grey and uncommented. */
export function fieldsUnreviewedMessage(names: readonly string[]): string {
  return names.length
    ? `Review or comment on ${names.length === 1 ? 'this field' : 'these fields'}, or release the result as is: ${names.join(', ')}.`
    : '';
}

/**
 * Round 1 with step 1 open (changes/round-one-finish-all-fields, RFA-R-2): the sign-off needs every shown Assessed field
 * approved or commented, so the reason says "field", not "core field", and has no Admin-only "release as is".
 */
export function roundOneUnreviewedMessage(names: readonly string[]): string {
  return names.length ? `Approve or comment on ${names.length === 1 ? 'this field' : 'these fields'} first: ${names.join(', ')}.` : '';
}

export function coreUncommentedMessage(names: readonly string[]): string {
  return names.length ? `Approve or comment ${names.length === 1 ? 'this core field' : 'these core fields'} first: ${names.join(', ')}.` : '';
}

/** A round of the result as the finder names it: 1, or 2 for the later one. */
export type FinderRound = 1 | 2;

/** The round a view shows (absent = 1). */
export const viewRound = (view: Pick<AssessmentView, 'round'> | null | undefined): FinderRound => (view?.round === 2 ? 2 : 1);
const commentRound = (round: number | undefined): FinderRound => ((round ?? 1) >= 2 ? 2 : 1);

/** One comment of the result, as an item of the finder menu (F-051). */
export interface PreviousCommentStep {
  readonly key: string;
  readonly commentId: number;
  /** The round the comment was written in. */
  readonly round: FinderRound;
  readonly fieldLabel: string;
  readonly section: string;
  /** The author, or "You" for the reader's own. */
  readonly who: string;
  readonly mine: boolean;
  readonly date: string;
  /**
   * Where THIS page shows it: the comments drawer, or the Lead's round-1 block inside the card. `null`: only the other
   * round's page shows it, so choosing it changes round first.
   */
  readonly via: 'drawer' | 'thread' | null;
  /** The first ~80 characters of the comment. */
  readonly excerpt: string;
}

/** The finder's items of one round, in that round's page order. */
export interface CommentFinderGroup {
  readonly round: FinderRound;
  readonly items: readonly PreviousCommentStep[];
}

const EXCERPT_MAX = 80;
const excerptOf = (body: string): string => {
  const flat = body.replace(/\s+/g, ' ').trim();
  return flat.length > EXCERPT_MAX ? `${flat.slice(0, EXCERPT_MAX).trimEnd()}…` : flat;
};

/**
 * Every standing comment ONE page shows, in page order (sections, fields, oldest first inside a field), in its two
 * places: the round-1 `thread` a Lead / TPB / PPU reads INSIDE the card (`qa-review-lead-thread`, via `thread`), and
 * the field's `comments` the drawer draws (`openComments`, via `drawer`). A comment in both is listed once, as the
 * card's. A withdrawn one is left out by the one shared rule (`isStanding`).
 */
function pageComments(view: AssessmentView, me: number | null): PreviousCommentStep[] {
  const out: PreviousCommentStep[] = [];
  for (const section of view.sections) {
    for (const f of section.fields) {
      // The card shows its thread only on an assessed field (`toThreadVm`).
      const shown = isAssessed(f) ? (f.thread ?? []) : [];
      const inCard = new Set(shown.map((t) => t.commentId));
      const rows = [
        ...shown.filter(isStanding).map((t) => ({ id: t.commentId, via: 'thread' as const, round: commentRound(t.round), c: t })),
        ...openComments(f)
          .filter((c) => !inCard.has(c.id))
          .map((c) => ({ id: c.id, via: 'drawer' as const, round: commentRound(c.round), c })),
      ].sort((x, y) => Date.parse(x.c.createdAt) - Date.parse(y.c.createdAt) || x.id - y.id);
      for (const { id, via, round, c } of rows) {
        const mine = me !== null && c.author.id === me;
        out.push({ key: f.key, commentId: id, round, fieldLabel: fieldLabel(f.key, f.label), section: section.label, who: mine ? 'You' : reviewerLabel(c.author), mine, date: romeDay(c.createdAt), via, excerpt: excerptOf(c.body) });
      }
    }
  }
  return out;
}

/**
 * F-051 by round (Yeck with Ángel, 11-Dec-2026): every comment of the result, grouped by the round it was written in,
 * so the total is the Results column «Comments» (the worklist counts every non-withdrawn, non-deleted comment of the
 * row's chain, the reader's own and round 2 included). `current` is the page on screen; `other` the other round's view
 * when the page knows it (`null` = not known, not loaded or not available: only what this page holds is listed).
 * A comment both views carry is listed once, where this page shows it; one only the other view carries has `via: null`.
 * Each group follows the page order of its own round; empty rounds give no group.
 */
export function commentFinderGroups(current: AssessmentView, other: AssessmentView | null, me: number | null): readonly CommentFinderGroup[] {
  const here = pageComments(current, me);
  const onPage = new Map(here.map((s) => [s.commentId, s]));
  const there = other ? pageComments(other, me).map((s): PreviousCommentStep => onPage.get(s.commentId) ?? { ...s, via: null }) : [];
  const groups: CommentFinderGroup[] = [];
  for (const round of [1, 2] as const) {
    // The page of that round gives the order; what only the other page holds comes after it.
    const ordered = other && viewRound(other) === round && viewRound(current) !== round ? [...there, ...here] : [...here, ...there];
    const listed = new Set<number>();
    const items = ordered.filter((s) => s.round === round && !listed.has(s.commentId) && !!listed.add(s.commentId));
    if (items.length) groups.push({ round, items });
  }
  return groups;
}

/** How many comments the finder lists: the number on its button. */
export function commentFinderTotal(groups: readonly CommentFinderGroup[]): number {
  return groups.reduce((n, g) => n + g.items.length, 0);
}

/** A field by key, with the name of its section (the drawer's subtitle). */
export function findField(
  view: AssessmentView,
  key: string,
): { readonly field: AssessmentField; readonly section: string } | null {
  for (const s of view.sections) {
    const field = s.fields.find((f) => f.key === key);
    if (field) return { field, section: s.label };
  }
  return null;
}

/**
 * One comment of a field's thread (P2-3910 AC14): nickname, date and time in Rome, step, and the field value as the
 * author saw it. `field` lends its subfield lists so the copy reads like the field does.
 */
export function toCommentVm(
  c: AssessmentComment,
  reader: ThreadReader = NO_READER,
  field: Pick<AssessmentField, 'subfieldLists'> = {},
): ReviewCommentVm {
  return {
    id: c.id,
    authorId: c.author.id,
    open: c.state === 'open',
    canWithdraw: reader.canWithdraw && c.state === 'open' && reader.me !== null && c.author.id === reader.me,
    // Another reviewer's open comment: the Lead in round 2 (contract § 4.4), the Lead of the type in round 1 (F-036).
    canDelete: reader.canDelete === true && c.state === 'open' && reader.me !== null && c.author.id !== reader.me,
    who: reviewerLabel(c.author),
    role: 'Assessor',
    date: romeStamp(c.createdAt),
    text: c.body,
    step: `Step ${c.stepPosition}`,
    valueCopy: formatValue({
      value: c.valueCopy?.value ?? null,
      labels: c.valueCopy?.labels ?? null,
      notApplicable: false,
      subfieldLists: field.subfieldLists,
    }),
    valueTruncated: c.valueTruncated === true,
  };
}

/** The program's threads of a result, by comment id (`GET …/sp-responses`). */
export type CommentThreads = ReadonlyMap<number, CommentThread>;

const NO_THREADS: CommentThreads = new Map();

const REPLY_OF: Readonly<Record<ProgramResponseKind, NonNullable<FieldComment['reply']>>> = {
  accept: 'accepted',
  accept_with_comment: 'accepted_with_comment',
  disagree: 'disagreed',
  request_clarification: 'clarification',
};

/**
 * What follows a comment in its thread (P2-3911): each response of the program, oldest first, and under a
 * clarification request the author's answer to it. The program is named with its email (AC12).
 */
export function toThreadRows(c: AssessmentComment, thread: CommentThread | undefined): FieldComment[] {
  if (!thread) return [];
  return thread.history.flatMap((r): FieldComment[] => {
    const row: FieldComment = {
      who: r.respondedBy.name,
      email: r.respondedBy.email,
      role: 'Program',
      date: romeDay(r.respondedAt),
      text: r.body ?? '',
      reply: REPLY_OF[r.kind],
    };
    const answer = r.kind === 'request_clarification' ? thread.clarifications.find((x) => x.requestId === r.id)?.answer : null;
    return answer
      ? [row, { who: reviewerLabel(c.author), role: 'Assessor', date: romeDay(answer.answeredAt), text: answer.body, answer: true }]
      : [row];
  });
}

/**
 * The one rule of P2-3911 for "the caller owes an answer on this comment": the clarification request still
 * unanswered, or null. The server says which threads the caller can answer now (`answerable`: author, pending
 * request, programs step open). A server that does not send it falls back to what the page can tell: a comment the
 * caller wrote, left in `clarification_requested`. Used by the drawer's form and by the page's cue alike.
 */
function owedClarification(
  c: AssessmentComment,
  me: number | null,
  threads: CommentThreads,
): CommentClarification | null {
  if (me === null) return null;
  const thread = threads.get(c.id);
  if (!(thread?.answerable ?? (c.state === 'clarification_requested' && c.author.id === me))) return null;
  return [...(thread?.clarifications ?? [])].reverse().find((x) => x.answer === null) ?? null;
}

/** The clarification the caller has to answer on a field (its first comment that owes one). */
export function pendingClarification(
  f: AssessmentField,
  me: number | null,
  threads: CommentThreads,
): { readonly commentId: number; readonly question: string } | null {
  for (const c of openComments(f)) {
    const pending = owedClarification(c, me, threads);
    if (pending) return { commentId: c.id, question: pending.question };
  }
  return null;
}

/** A comment of the caller on which the program awaits an answer, and where it sits on the page. */
export interface PendingAnswer {
  readonly sectionKey: string;
  readonly fieldKey: string;
  readonly fieldLabel: string;
  readonly commentId: number;
}

/**
 * Every comment of the result the caller can answer now, in page order (sections, then fields, then comments).
 * Only the sections' fields: the drawer opens those (`findField`); "Other fields" carry no button.
 */
export function pendingAnswers(view: AssessmentView, me: number | null, threads: CommentThreads): readonly PendingAnswer[] {
  return view.sections.flatMap((s) =>
    s.fields.flatMap((f) =>
      openComments(f)
        .filter((c) => owedClarification(c, me, threads) !== null)
        .map((c) => ({ sectionKey: s.key, fieldKey: f.key, fieldLabel: f.label, commentId: c.id })),
    ),
  );
}

const ANSWER_LABEL = 'Answer clarification';
const READ_ONLY_CLARIFY_INSTRUCTIONS =
  'This assessment is read only for you, except for the clarification the program asked on your comment.';

/**
 * The page once the caller owes an answer (P2-3911): the card of each such field offers "Answer clarification"
 * (same click, same count), and the read-only note names the exception. With nothing owed, the page as it was.
 */
export function withPendingAnswers(page: ReviewVm, pending: readonly PendingAnswer[]): ReviewVm {
  if (!pending.length) return page;
  const keys = new Set(pending.map((p) => p.fieldKey));
  const relabel = <T extends CardStatusVm>(card: T): T =>
    card.actions?.secondary && keys.has(card.id) ? { ...card, actions: { ...card.actions, secondaryLabel: ANSWER_LABEL } } : card;
  return {
    ...page,
    // The clarification cue takes the read-only notice's place, so the sign-offs keep their own (F-055).
    signoffsInBanner: false,
    header:
      page.header.instructions === READ_ONLY_INSTRUCTIONS
        ? { ...page.header, instructions: READ_ONLY_CLARIFY_INSTRUCTIONS }
        : page.header,
    sections: page.sections.map((s) => ({
      ...s,
      fields: s.fields.map(relabel),
      toc: s.toc && { ...s.toc, groups: s.toc.groups.map((g) => ({ ...g, items: g.items.map(relabel) })) },
    })),
  };
}

/** The banner text that replaces the read-only one while the caller owes an answer; null when nothing is owed. */
export function pendingAnswersBanner(pending: readonly PendingAnswer[]): string | null {
  if (!pending.length) return null;
  return pending.length === 1
    ? `The program asked for a clarification on your comment in “${pending[0].fieldLabel}”. You can answer it while the program's step is open.`
    : `The program asked for a clarification on ${pending.length} of your comments. You can answer them while the program's step is open.`;
}

/**
 * The comments drawer of one field. `me` is the caller's user id: they may withdraw their own open comments (T-20)
 * and answer a clarification the program requested on one of them, whatever `mode` says (P2-3911).
 */
export function toDrawerVm(
  found: { readonly field: AssessmentField; readonly section: string },
  mode: CommentsDrawerMode,
  reader: ThreadReader = NO_READER,
  threads: CommentThreads = NO_THREADS,
): CommentsDrawerVm {
  const comments = openComments(found.field).flatMap((c) => [toCommentVm(c, reader, found.field), ...toThreadRows(c, threads.get(c.id))]);
  const clarify = reader.canClarify === false ? null : pendingClarification(found.field, reader.me, threads);
  return {
    label: found.field.label,
    section: found.section,
    value: formatValue(found.field),
    highlighted: false,
    comments,
    mode: clarify ? 'clarify' : mode,
    instruction: '',
    ppuNote: '',
    withdrawIndex: -1,
    clarify,
  };
}
