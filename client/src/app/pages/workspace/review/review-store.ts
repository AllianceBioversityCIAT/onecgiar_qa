// @akili-spec assessment/step-1-assessment
import { Injectable, OnDestroy, computed, inject, linkedSignal, signal } from '@angular/core';
import { Observable, firstValueFrom } from 'rxjs';
import { ActingRole, ActingRoleState } from '../../../core/api/acting-role';
import { AssessmentApi } from '../../../core/api/assessment-api';
import {
  ASSESSMENT_ERROR,
  AssessmentComment,
  StepState,
  AssessmentField,
  AssessmentStatus,
  AssessmentView,
  Decision,
  DecisionKind,
  DecisionResult,
  CommentThread,
  LeadDecision,
  QuickComment,
  QuickCommentRole,
  ValidationSummary,
  ValidationsBody,
} from '../../../core/api/assessment.models';
import { AccessControl } from '../../../core/access/access-control';
import { holdsLead } from '../../../core/access/holds-lead';
import { awaitsLeadDecision, hasOpenComment, highlightOf, inScope, isAssessed, isGreen, isHighlighted, leadSentStraightToPpu } from '../../../core/domain/field-state';
import { formatDay, splitMoment } from '../../../core/domain/rome-date';
import { AuthSession } from '../../../core/auth/auth-session';
import { ApiError, toApiError } from '../../../core/http/api-envelope';
import { Toasts } from '../../../core/http/toasts';
import { reloadAfterReplay } from '../../../core/http/write-events';
import { EARLIER_ROUND_BANNER, ReviewerMode, isRemoved, reviewerModeOf, toReviewVm, tpbNeverReviews } from './review.mapper';
import type { RoundSummaries } from './review-round-switch';

export type ReviewLoadState = 'loading' | 'ready' | 'error';

export interface ReviewError {
  readonly code: string;
  /** Catalog text, safe to show as is. */
  readonly message: string;
  /** False when reading again cannot help (the result does not exist or is out of scope): the page offers no retry. */
  readonly retryable?: boolean;
}

/**
 * The comment form and its thread live in a drawer, and a toast sits behind it: what the server said goes back to the
 * caller, which shows it inside the drawer.
 */
export type CommentOutcome = { readonly ok: true; readonly comment: AssessmentComment } | { readonly ok: false; readonly message: string };
export type WithdrawOutcome = { readonly ok: true } | { readonly ok: false; readonly message: string };
/** `message` is '' when the page was out of date: it was read again and the reason said in a toast. */
export type AnswerOutcome = { readonly ok: true } | { readonly ok: false; readonly message: string };

/**
 * `coreKeys`: the fields the server named in its 409, whatever the code (a name kept from the core-only days): the core
 * fields still neither green nor commented (`ASSESSMENT_CORE_UNCOMMENTED`, which no round-1 Finish sends any more), the
 * Assessed fields nobody reviewed (`ASSESSMENT_FIELDS_UNREVIEWED`: the round-1 sign-off and the Admin's Finish after the
 * close) or the core fields without a decision (`ASSESSMENT_CORE_UNDECIDED`, round 2).
 * `message` is '' when the page was out of date: it was read again and the reason said in a toast.
 */
export type FinishOutcome =
  | { readonly ok: true }
  | { readonly ok: false; readonly message: string; readonly code?: string; readonly coreKeys?: readonly string[] };
/** Round 2 (Lead): a decision or its clear. A refusal's `message` is also in `decisionErrors`, next to the control. */
export type QuickCommentOutcome = { readonly ok: true } | { readonly ok: false; readonly message: string };
export type DecisionOutcome = { readonly ok: true } | { readonly ok: false; readonly message: string };
/** The Lead's decision write on its way: which comment, and whether it decides or clears. */
export interface DecidingState {
  readonly commentId: number;
  readonly action: 'decide' | 'clear';
}

const NOT_FOUND: ReviewError = {
  code: ASSESSMENT_ERROR.NOT_FOUND,
  message: 'This result does not exist or is not in your scope.',
  retryable: false,
};
const NO_TIMELINE: ReviewError = {
  code: ASSESSMENT_ERROR.TIMELINES_NOT_FOUND,
  message: 'You are not assigned to any timeline yet, so there is no assessment to open.',
};

/** Step 1 (round 1): only assessors write, so the quick comments are the assessors' list. */
const WRITER_ROLE: QuickCommentRole = 'ASSESSOR';
/** Round 2: the Lead's list (FR-12). */
const LEAD_ROLE: QuickCommentRole = 'LEAD_ASSESSOR';

/** Busy key of Check all / Uncheck all (never a field key: those are `section.name`). */
export const ALL_FIELDS = '*';

/**
 * Refusals that say the page is out of date (someone ended the assessment, the step closed, the comment changed):
 * the page reads the assessment again before saying the message, so it never keeps a state the server dropped.
 */
const OUT_OF_DATE: ReadonlySet<string> = new Set([
  ASSESSMENT_ERROR.FINISHED,
  ASSESSMENT_ERROR.STEP_CLOSED,
  ASSESSMENT_ERROR.READ_ONLY,
  ASSESSMENT_ERROR.NOT_FOUND,
  ASSESSMENT_ERROR.NO_FIELD_CONFIG,
  ASSESSMENT_ERROR.COMMENT_NOT_OPEN,
  ASSESSMENT_ERROR.NOT_COMMENT_AUTHOR,
  ASSESSMENT_ERROR.CLARIFICATION_NOT_PENDING,
]);

/** Longest decision comment the API takes, counted by character (round-2 contract § 4). */
const MAX_DECISION = 2000;
const DECISION_EMPTY = 'Write a comment before saving the decision.';
/**
 * The decisions whose comment may be left empty: a PPU's Done and a Lead's agree (an escalate, a not-implemented and
 * the TPB's need one).
 */
export const commentOptional = (decision: DecisionKind): boolean => decision === 'ppu_done' || decision === 'agree_program';

/**
 * Round 2 (Lead): what a refused decision says next to its control, by `error.code` (never the server's text, except
 * as the last resort for a code not listed here). `true` in `reread` = the comment's choices or state may have changed:
 * the view is read again so the controls match what the server holds.
 */
const DECISION_REFUSALS: Readonly<Record<string, { readonly message: string; readonly reread: boolean }>> = {
  [ASSESSMENT_ERROR.FIELD_ESCALATED]: {
    message:
      'Another comment on this field is escalated to TPB, so you cannot agree with the program here. Escalate this one or clear that escalation first.',
    reread: true,
  },
  [ASSESSMENT_ERROR.DECISION_INVALID]: { message: 'This comment cannot take that decision now. The page now shows what it can take.', reread: true },
  [ASSESSMENT_ERROR.FINISHED]: { message: 'This review has already finished. The page now shows its final state.', reread: true },
  [ASSESSMENT_ERROR.STEP_CLOSED]: { message: 'The Lead assessors step is closed, so decisions can no longer change.', reread: true },
  [ASSESSMENT_ERROR.READ_ONLY]: { message: 'You can only read this review.', reread: true },
};

/**
 * QA-02 (a): the server refuses beside a highlight with ONE code, `ASSESSMENT_FIELD_ESCALATED`, whether the field is
 * escalated or marked not implemented. Where the view shows the field as not implemented (and not escalated) the page
 * says that instead of "escalated to TPB"; anywhere else (an escalate, or a highlight the page does not know yet) the
 * words stay the escalate's.
 */
const NOT_IMPLEMENTED_AGREE_REFUSED =
  'Another comment on this field is marked as not implemented, so you cannot agree with the program here. Escalate this one or clear that decision first.';
const NOT_IMPLEMENTED_FIELD_REFUSED = 'This field is marked as not implemented, so it cannot be approved.';

/** TPB / PPU wording where the Lead's would be wrong (P2-3916 § 6, P2-3917 § 6); any other code reads as for the Lead. */
const JUDGE_REFUSALS: Readonly<Record<'tpb' | 'ppu', Readonly<Record<string, { readonly message: string; readonly reread: boolean }>>>> = {
  tpb: {
    [ASSESSMENT_ERROR.STEP_CLOSED]: { message: 'The TPB step is closed, so decisions can no longer change.', reread: true },
    [ASSESSMENT_ERROR.NOT_FOUND]: { message: 'This comment is no longer on this result. The page now shows it as it is.', reread: true },
  },
  ppu: {
    [ASSESSMENT_ERROR.FINISHED]: { message: 'This result is already closed. The page now shows its final state.', reread: true },
    [ASSESSMENT_ERROR.DECISION_INVALID]: { message: 'This comment is not an open case any more. The page now shows it as it is.', reread: true },
    [ASSESSMENT_ERROR.NOT_FOUND]: { message: 'This comment is no longer on this result. The page now shows it as it is.', reread: true },
  },
};

/** What a refused delete says next to its control, by `error.code` (round-2 contract § 4.4, § 7). The view is read again. */
const DELETE_REFUSALS: Readonly<Record<string, string>> = {
  [ASSESSMENT_ERROR.COMMENT_NOT_DELETABLE]:
    'This comment can no longer be deleted: the program already answered it, or it was withdrawn or deleted. The page now shows it as it is.',
  [ASSESSMENT_ERROR.FINISHED]: 'This review has already finished. The page now shows its final state.',
  [ASSESSMENT_ERROR.STEP_CLOSED]: 'The Lead assessors step is closed, so comments can no longer be deleted.',
  [ASSESSMENT_ERROR.READ_ONLY]: 'You can only read this review.',
  [ASSESSMENT_ERROR.NOT_FOUND]: 'This comment is no longer on this result. The page now shows it as it is.',
};
/** F-036: the Lead deletes in round 1 while the assessors step (step 1) is open. */
const ROUND_ONE_DELETE_STEP_CLOSED = 'The assessors step is closed, so comments can no longer be deleted.';

/** Why a green write on one field was refused in round 2, by code: shown next to the field, not in a toast. */
const FIELD_REFUSALS: Readonly<Record<string, string>> = {
  [ASSESSMENT_ERROR.CORE_COMMENT_UNDECIDED]: 'Decide the round-1 comments on this field first: agree with the program or escalate them.',
  [ASSESSMENT_ERROR.FIELD_ESCALATED]: 'This field is escalated to TPB, so it cannot be approved.',
};

/** FR-2: the toast of a round-1 sign-off: the result stays editable until step 1 closes, so it never sounds final. */
const SIGNED_OFF = 'Your review is marked as done. You can keep editing this result until step 1 closes.';
/** FR-10: the toast after "Release as is". */
export const RELEASED_AS_IS = 'Released as is: the result is now Quality Assessed.';
export const NOT_UNFINISHED_ANYMORE = 'This result is no longer "Not finished in round 1". The page now shows it as it is.';

/** Where step 1 stands for a round-1 page (`ReviewStore.stepOne`): its state, and the day it closes ('' = unknown). */
export interface StepOneInfo {
  readonly state: StepState;
  readonly closesOn: string;
}

/** The page is outdated (someone else saved meanwhile, live presence T-5): Approve all re-reads instead of sending. */
const RESULT_CHANGED = 'This result changed. Look at the fields again, then try again.';
/**
 * Round 2: Approve all (internally "check all") found nothing to send (every core field is green or escalated). The
 * page also says it on the button, which then offers no click (F-068).
 */
export const NOTHING_TO_CHECK = 'Every core field is already approved or escalated to TPB.';
/** QA-02 (a): the same, when what is left is marked not implemented (alone, or beside escalated fields). */
export const NOTHING_TO_CHECK_NOT_IMPLEMENTED = 'Every core field is already approved or marked as not implemented.';
export const NOTHING_TO_CHECK_BOTH = 'Every core field is already approved, escalated to TPB or marked as not implemented.';
/**
 * Round 2: Approve all found nothing to send because what is left waits for the Lead's decision on a round-1 comment
 * (the server refuses those whole, `ASSESSMENT_CORE_COMMENT_UNDECIDED`). Said on the button and in a toast (F-068).
 */
export const DECIDE_FIRST = 'Decide the round-1 comments first: agree with the program or escalate them.';

/** What the toast says when a write ended the assessment, by the status it ended with. */
const ENDED_MESSAGES: Readonly<Record<Exclude<AssessmentStatus, 'pending'>, string>> = {
  quality_assessed: 'Assessment finished: Quality Assessed.',
  returned: 'Assessment finished: returned to the program.',
  escalated: 'Assessment finished: Pending for TPB review.',
};

interface Target {
  readonly timelineId: number;
  readonly resultCode: number;
}

/**
 * State of the Review page (provided by the view). Reads the assessment of one result on one timeline
 * (`/results/:code?timeline=:id`). With no timeline in the URL it opens the caller's default timeline.
 *
 * Writes (T-20): every answer repaints from what the server holds, so the page also shows what another assessor
 * of the same result did (FR-17). Each action refuses a second tap while its first call is on its way.
 */
@Injectable()
export class ReviewStore implements OnDestroy {
  private readonly api = inject(AssessmentApi);
  private readonly acting = inject(ActingRoleState);
  private readonly toasts = inject(Toasts);
  private readonly session = inject(AuthSession);

  readonly state = signal<ReviewLoadState>('loading');
  readonly error = signal<ReviewError | null>(null);
  readonly view = signal<AssessmentView | null>(null);
  readonly timelineId = signal<number | null>(null);
  /**
   * Another reviewer changed this result after the page read it (set by the presence beat, round 1 only). Check all / Uncheck all
   * read the result again instead of writing while it is true; a single green/grey tap leaves it as is.
   */
  // @akili-spec changes/review-live-presence
  readonly outdated = signal(false);
  /** The result is being read again on the user's request (the Refresh button). */
  readonly refreshing = signal(false);
  readonly resultCode = signal<number | null>(null);
  /** The page's view models, rebuilt from the API answer only (never by hand). */
  readonly vm = computed(() => {
    const view = this.view();
    if (!view) return null;
    // The server asks every Assessed field on Finish once step 1 is closed (an Admin acting as Assessor). Unknown step: an
    // acting Admin is taken for that case, like `signoffMode`.
    const one = this.stepOne();
    const closed = view.round !== 2 && (one ? one.state === 'closed' : this.actingRoles().length > 0);
    const built = toReviewVm(view, !this.readOnly(), this.me(), this.mode(), closed);
    // DD-6: an acting Admin's round-1 Finish waits while the step read is on its way (it always ends: `stepReadPending`).
    const vm = this.stepReadPending() && built.canFinish ? { ...built, canFinish: false } : built;
    // Round 1 has no "Act as": the Admin's "pick a role" banner would point at nothing there, and a round 1 the API
    // calls writable would show no notice at all. An Admin with no role keeps "you are not assigned" (Round 2 is no
    // better for it).
    const pickRole = view.readOnlyReason === 'admin_read_only' && !!view.actingRoles?.length;
    return this.viewingEarlier() && (pickRole || vm.banner === null) ? { ...vm, banner: EARLIER_ROUND_BANNER } : vm;
  });

  /**
   * FR-10: "Release as is" is offered to an Admin on a result that is "Not finished in round 1" (never on the earlier
   * round it reads read only, nor once the round-1 membership ended: the view then says so).
   */
  readonly canRelease = computed(() => {
    const view = this.view();
    return this.isAdmin() && !!view && view.round !== 2 && view.header.status === 'not_finished' && !this.readOnly();
  });

  /** An Admin reads the earlier round (`?round=1`): the page shows it read only, whatever the API says (LRL-R-4). */
  readonly viewingEarlier = signal(false);
  /** The result has an earlier round (`hasEarlierRound` of the latest view); kept while round 1 is on screen. */
  private readonly hasEarlier = signal(false);
  readonly switchingRound = signal(false);
  /** The Round 1 / Round 2 switch is offered to an Admin only, on a result that has an earlier round. */
  readonly canSwitchRound = computed(() => canSwitchRound(this.isAdmin(), this.hasEarlier()));
  /**
   * The round on screen, read from the view the page shows (absent = 1): the switch draws this one as picked, so its
   * label and the content can never disagree (qatest 10-dic: a round-1 page drew "Round 2" as picked).
   */
  readonly shownRound = computed<1 | 2>(() => (this.view()?.round === 2 ? 2 : 1));
  /**
   * How each round stands for the Round tabs: the assessment of every round view the page read for this result (the
   * latest on load, round 1 once the Admin opened it), the newest read of a round winning. Another result starts over.
   * Only views that landed count, so a failed switch adds nothing.
   */
  readonly roundSummaries = computed<RoundSummaries>(() => this.roundsRead().rounds);
  /**
   * QA-02 (a): the round-2 view the page last read ended `escalated` on not-implemented decisions and no escalate, so
   * the result went straight to the PPU: the Round 2 tab must not say "Escalated to TPB" (front contract § 4). Kept
   * while round 1 is on screen, like the summaries.
   */
  readonly roundTwoStraightToPpu = computed(() => this.roundsRead().straightToPpu);
  private readonly roundsRead = linkedSignal<
    AssessmentView | null,
    { readonly result: string; readonly rounds: RoundSummaries; readonly straightToPpu: boolean }
  >({
    source: this.view,
    computation: (view, before) => {
      if (!view) return { result: '', rounds: {}, straightToPpu: false };
      const result = `${view.header.timeline.id}:${view.header.resultCode}`;
      const same = before?.value.result === result;
      const kept = same ? before.value.rounds : {};
      // The server's status wins: an Admin reads the Lead's own round-2 comments without their decision, so an own
      // escalate is invisible to `leadSentStraightToPpu`; a result at Pending for TPB review never went straight.
      const straightToPpu =
        view.round === 2
          ? tpbNeverReviews(view) ||
            (view.assessment?.status === 'escalated' &&
              view.header.status !== 'pending_tpb_review' &&
              leadSentStraightToPpu([...view.sections.flatMap((s) => s.fields), ...view.other]))
          : same && before.value.straightToPpu;
      return { result, rounds: { ...kept, [view.round === 2 ? 2 : 1]: view.assessment }, straightToPpu };
    },
  });
  private readonly isAdmin = inject(AccessControl).isAdmin;
  /**
   * One flag for every write control of the page (cards, finish, withdraw, clarification answer, role picker): round 1
   * opened by the Admin (LRL-R-4) and a removed result (LRL-R-6) open read only, whatever the API says. A new control
   * must read this, not its own condition.
   */
  readonly readOnly = computed(() => {
    const view = this.view();
    return this.viewingEarlier() || (!!view && isRemoved(view));
  });

  /** Field keys with a green/grey write on its way (`ALL_FIELDS` for Check all / Uncheck all). */
  readonly validating = signal<ReadonlySet<string>>(new Set());
  /**
   * F-068: how many fields "Approve all" turns green, by the same rule `setAllValidated` sends with. Round 2 with a
   * core field escalated or waiting for the Lead's decision: the keys it would send (0 = nothing to send, the page
   * offers no click). Otherwise (`all`): every Assessed field not green yet, commented ones too.
   */
  readonly approveAllCount = computed(() => {
    const keys = this.checkAllKeys();
    if (keys) return keys.length;
    const page = this.vm();
    return page ? Math.max(0, page.total - page.validated) : 0;
  });
  /** F-068: why Approve all has nothing to send (round 2), or null when it sends something. Same text as its toast. */
  readonly approveAllHint = computed(() => this.nothingToCheck(this.checkAllKeys()));
  readonly commenting = signal(false);
  /** Id of the comment being withdrawn. */
  readonly withdrawing = signal<number | null>(null);
  readonly finishing = signal(false);
  /** The Admin's "Release as is" is on its way. */
  readonly releasing = signal(false);
  /**
   * Round 1: where step 1 stands, read best effort once the page is up (the view carries no step dates): whether it is
   * still open (Finish is then a sign-off) and the day it closes. `null` until read, or when it could not be.
   */
  readonly stepOne = signal<StepOneInfo | null>(null);
  /**
   * changes/round-one-finish-all-fields (DD-6): the step read of an acting Admin's round-1 page is on its way. Set before
   * the view is marked ready, cleared by `loadStepOne` on every exit (found, not found, failed, result changed) and
   * reset by `load`. While it is true `vm().canFinish` is false: the page would otherwise name fields from "unknown =
   * closed" that the server does not ask once step 1 turns out to be open. It never outlives the read, so Finish
   * never stays disabled; an unknown step ends with today's view and the server's 409 decides.
   */
  readonly stepReadPending = signal(false);
  /** Round 2 (Lead): the decision write on its way (one at a time), or null. */
  readonly deciding = signal<DecidingState | null>(null);
  /** Round 2 (Lead): why the last decision on a comment was refused, by comment id (shown next to its control). */
  readonly decisionErrors = signal<ReadonlyMap<number, string>>(new Map());
  /** Round 2 (Lead): id of the comment being deleted (one delete at a time), or null. */
  readonly deleting = signal<number | null>(null);
  /** Round 2 (Lead): why the last delete of a comment was refused, by comment id (shown next to its control). */
  readonly deleteErrors = signal<ReadonlyMap<number, string>>(new Map());
  /** Why a green write on a field was refused, by field key (shown next to its Approve), e.g. an undecided comment. */
  readonly fieldErrors = signal<ReadonlyMap<string, string>>(new Map());
  /**
   * What the program answered on each comment, by comment id (P2-3911). Read after the assessment, and again with
   * it, only when the result carries a comment that still stands.
   */
  readonly threads = signal<ReadonlyMap<number, CommentThread>>(new Map());
  /** The program's responses could not be read: the thread says so instead of looking unanswered. */
  readonly threadsFailed = signal(false);
  /** Id of the comment whose clarification answer is on its way. */
  readonly answering = signal<number | null>(null);
  /**
   * The server refused an answer because the programs step is closed (or the caller only reads): the form is not
   * offered again on this result. The page has no other way to know that step's state.
   */
  readonly clarifyClosed = signal(false);
  readonly quickComments = signal<readonly QuickComment[]>([]);
  readonly savingQuick = signal(false);
  /** The quick comment whose edit or delete is on its way (one at a time: a second tap, or another row, waits). */
  readonly quickBusy = signal<{ readonly id: number; readonly kind: 'edit' | 'delete' } | null>(null);
  /**
   * The QA Admin acting as a reviewer (admin/acts-as-reviewer): the roles the server offers on this result (empty for
   * anyone else) and the one the view was built for (`null` = reading only).
   */
  readonly actingRoles = computed(() => this.view()?.actingRoles ?? []);
  readonly actingRole = computed(() => this.view()?.actingRole ?? null);
  /** A role switch is reading the view again as the new role. */
  readonly switchingRole = signal(false);
  /** The caller's user id: only their own open comments can be withdrawn (FR-13). */
  readonly me = computed(() => this.session.user()?.id ?? null);
  /** The caller reads this round-2 view as the Lead (`mode`). Drives the delete and the quick comments. */
  readonly leadCaller = computed(() => this.mode() === 'lead');
  /**
   * Who reads the page (`reviewerModeOf`): the server's `header.reviewerRole` (front contract § 9.1). On an older server
   * without it: the Admin's acting role; else, on a round-2 view, the thread (a PPU's items carry `tpbDecision`, a TPB's
   * carry `round` / `leadDecision`); else the caller's Lead assignment for the type.
   */
  readonly mode = computed<ReviewerMode>(() => {
    const view = this.view();
    if (!view) return 'assessor';
    const type = view.header.resultType.key;
    return reviewerModeOf(view, this.actingRole(), holdsLead(this.session.user()?.assignments ?? [], type));
  });
  /**
   * The "Lead" chip of the header (Léa, 16-Dec): the caller reads the page as the Lead (`header.reviewerRole`, or the Admin's
   * acting role). The view does not say which roles the caller holds on its timeline, and the Lead grant is global, so the
   * grant alone never shows it (a Lead of the type assigned to this timeline only as Assessor must not read "Lead").
   */
  readonly leadOfResult = computed(() => this.view() !== null && this.mode() === 'lead');

  /** Only the newest load writes its answer (a quick switch of result never shows an older one). */
  private seq = 0;
  /**
   * F-036: the round the URL asked for (`?round=1|2`, each worklist row passes its own), null = the latest. Every read
   * of this result asks it again, so a write's re-read never jumps a Lead's round-1 page to round 2.
   */
  private askedRound: 1 | 2 | null = null;
  /** Two green/grey writes were on their way at once: their answers may land out of order. */
  private overlapped = false;
  /** Only the newest read of the program's responses is painted (two re-reads may be on their way at once). */
  private threadsSeq = 0;
  /** The step read was asked for this result (reset by `load`): one request, even when it comes back with nothing. */
  private stepOneAsked = false;
  /** The role whose list was read (null = none yet); another role reads its own list. */
  private quickLoaded: QuickCommentRole | null = null;

  constructor() {
    // A write of this assessment the unsent queue sent later: show what the server holds now, in place.
    reloadAfterReplay(
      (path) => {
        const at = this.target();
        return !!at && (path.startsWith(`/timelines/${at.timelineId}/results/${at.resultCode}/assessment`) || path.startsWith('/assessment-comments/'));
      },
      (fresh) => this.reload(fresh),
    );
  }

  /** `code`, `timeline` and `round` as the URL carries them (`round` other than 1 or 2 = none: the latest round). */
  async load(code: string | null, timeline: string | null, round: string | null = null): Promise<void> {
    const seq = ++this.seq;
    this.askedRound = round === '1' ? 1 : round === '2' ? 2 : null;
    // The busy marks belong to the result left behind (its answers are dropped by `still`).
    this.validating.set(new Set());
    this.deciding.set(null);
    this.decisionErrors.set(new Map());
    this.deleting.set(null);
    this.deleteErrors.set(new Map());
    this.fieldErrors.set(new Map());
    this.viewingEarlier.set(false);
    this.hasEarlier.set(false);
    this.overlapped = false;
    this.state.set('loading');
    this.error.set(null);
    this.threads.set(new Map());
    this.threadsFailed.set(false);
    this.clarifyClosed.set(false);
    this.stepOne.set(null);
    this.stepOneAsked = false;
    this.stepReadPending.set(false);
    this.releasing.set(false);
    this.threadsSeq++;
    const resultCode = positiveInt(code);
    if (resultCode === null) {
      this.acting.clear();
      return this.fail(seq, NOT_FOUND);
    }
    try {
      let timelineId = positiveInt(timeline);
      if (timelineId === null) {
        timelineId = (await firstValueFrom(this.api.timelines())).defaultTimelineId;
        if (seq !== this.seq) return;
        if (timelineId === null) return this.fail(seq, NO_TIMELINE);
      }
      // A role picked on another result never travels to this one.
      this.acting.keepOnly(timelineId, resultCode);
      const asked = this.askedRound;
      const at = timelineId;
      const read = () => firstValueFrom(asked === null ? this.api.view(at, resultCode) : this.api.view(at, resultCode, asked));
      let view = await read();
      if (seq !== this.seq) return;
      // F-035 / admin-default-act-as-assessor: every Admin opens as the round's offered reviewer role (still "Read only" in Act as).
      const own = this.acting.pick() ? null : defaultActingRole(view);
      if (own) {
        this.acting.set(timelineId, resultCode, own);
        view = await read();
        if (seq !== this.seq) return;
      }
      this.timelineId.set(timelineId);
      this.resultCode.set(resultCode);
      this.hasEarlier.set(hasEarlierRound(view));
      // DD-6: an acting Admin's Finish waits for the step read below; the flag is up before the view is marked ready.
      const readsStep = view.round !== 2 && (view.actingRoles?.length ?? 0) > 0;
      if (readsStep) this.stepReadPending.set(true);
      this.view.set(view);
      this.state.set('ready');
      void this.loadThreads({ timelineId, resultCode }, view);
      // An Admin acting: until step 1 is known the page takes it for closed and hides nothing (`vm`), so read it now, not
      // only when Finish is pressed. Best effort and once (`stepOneAsked`); a failed read keeps the cautious reading.
      if (readsStep) void this.loadStepOne();
    } catch (error) {
      if (seq === this.seq) this.stepReadPending.set(false);
      const e = toApiError(error);
      // 404 / 403: the result does not exist or is not in the caller's scope; reading it again gives the same answer.
      // The server's catalog text says why (e.g. "not available to you in this timeline"); keep it.
      if (e.status === 404 || e.status === 403) return this.fail(seq, { code: e.code, message: e.message || NOT_FOUND.message, retryable: false });
      this.fail(seq, { code: e.code, message: e.message });
    }
  }

  /**
   * Best effort, once per result: when the page opens for an Admin acting, else when the caller starts to finish (a failed
   * read leaves the confirm text without a date): step 1 of the timeline, from the caller's step list. The Admin's own step may be another one; then nothing
   * is known and the page keeps the neutral wording.
   */
  async loadStepOne(): Promise<void> {
    const load = this.seq;
    const at = this.target();
    if (!at || this.view()?.round === 2 || this.stepOne() !== null) {
      // Nothing to read, so nothing to wait for.
      this.stepReadPending.set(false);
      return;
    }
    // One request per result: the call that asked owns the "step read pending" flag, a second caller leaves it alone.
    if (this.stepOneAsked) return;
    this.stepOneAsked = true;
    try {
      const list = await firstValueFrom(this.api.timelines(true));
      if (!this.still(at)) return;
      const timeline = list.timelines.find((t) => t.id === at.timelineId);
      const step = timeline?.roleSteps?.find((s) => s.position === 1) ?? (timeline?.step?.position === 1 ? timeline.step : null);
      if (!step) return;
      const day = splitMoment(step.closesAt)?.day;
      this.stepOne.set({ state: step.state, closesOn: day ? formatDay(day) : '' });
    } catch {
      // No date: the confirm step says "until step 1 closes".
    } finally {
      // DD-6: every exit ends the wait, so Finish never stays disabled; a load of another result owns its own flag.
      if (load === this.seq) this.stepReadPending.set(false);
    }
  }

  /** Reads the result again in place (the Refresh button of the change notice); a second call while one is on its way does nothing. */
  async refresh(): Promise<void> {
    if (this.refreshing()) return;
    this.refreshing.set(true);
    try {
      await this.reload();
    } finally {
      this.refreshing.set(false);
    }
  }

  /** Retry after an error, with the same URL values. */
  retry(code: string | null, timeline: string | null, round: string | null = null): Promise<void> {
    return this.load(code, timeline, round);
  }

  // ---------- Green / grey (FR-10) ----------

  /** Green (`true`) or grey for one Assessed field. False when nothing was written (a second tap, or a refusal). */
  setValidated(fieldKey: string, validated: boolean): Promise<boolean> {
    return this.validate(fieldKey, { validated, fieldKeys: [fieldKey] });
  }

  /**
   * Live presence FR-3 (T-5): someone saved this result since the page read it. Reads it again with a toast and says
   * true, so the caller sends nothing; the page also asks this before any question of its own (F-068, Santi 14-Dec).
   */
  rereadIfOutdated(): boolean {
    if (!this.outdated()) return false;
    void this.refresh();
    this.toasts.info(RESULT_CHANGED);
    return true;
  }

  /**
   * Check all / Uncheck all: every Assessed field of the result, in one request. Round 2 (contract § 4.2): Check all is
   * refused whole once a core field is escalated or waits for the Lead's decision on a round-1 comment, so then it
   * sends the grey fields that are neither (`fieldKeys`, F-068); a refusal for an escalate the page did not know yet reads the view again and sends those once.
   */
  setAllValidated(validated: boolean): Promise<boolean> {
    // @akili-spec changes/review-live-presence
    // FR-3: on an out-of-date page the first tap only reads the result again; nothing is written.
    if (this.rereadIfOutdated()) return Promise.resolve(false);
    const keys = validated ? this.checkAllKeys() : null;
    const nothing = this.nothingToCheck(keys);
    if (nothing) {
      this.toasts.info(nothing);
      return Promise.resolve(false);
    }
    const roundTwo = this.view()?.round === 2;
    return this.validate(ALL_FIELDS, keys ? { validated, fieldKeys: keys } : { validated, all: true }, validated && roundTwo && !keys);
  }

  /**
   * Round 2 with a core field escalated or waiting for the Lead's decision on a round-1 comment: the actionable fields
   * in scope (core, or all with the `all` scope) that are neither green, nor escalated, nor waiting, in page order. The
   * server refuses the whole request when one target is escalated (`ASSESSMENT_FIELD_ESCALATED`) or waiting
   * (`ASSESSMENT_CORE_COMMENT_UNDECIDED`, F-068), so those never go. `null` when none is (Check all goes as `all`) or in
   * round 1. `named`: the escalated fields the server named in a refusal (`error.fields`, front contract § 9.3); they
   * count as escalated whatever the view shows. QA-02 (a): a field marked not implemented is held like an escalated
   * one (`isHighlighted`; the server refuses both with the same code).
   */
  private checkAllKeys(named: readonly string[] = []): readonly string[] | null {
    const cores = this.approveAllReach();
    if (!cores) return null;
    const held = (f: AssessmentField) => named.includes(f.key) || isHighlighted(f) || awaitsLeadDecision(f);
    if (!cores.some(held)) return null;
    return cores.filter((f) => !isGreen(f) && !held(f)).map((f) => f.key);
  }

  /**
   * Why Approve all sends nothing (`keys` from `checkAllKeys`, empty), or null. A grey field waiting for a decision says
   * so (the Lead can act on it); else everything left is escalated.
   */
  private nothingToCheck(keys: readonly string[] | null): string | null {
    if (!keys || keys.length) return null;
    const reach = this.approveAllReach() ?? [];
    if (reach.some((f) => !isGreen(f) && awaitsLeadDecision(f))) return DECIDE_FIRST;
    // QA-02 (a): what is left is highlighted; say which kind, never "escalated to TPB" for a field that goes to the PPU.
    const kinds = new Set(reach.map(highlightOf));
    if (!kinds.has('not_implemented')) return NOTHING_TO_CHECK;
    return kinds.has('escalate') ? NOTHING_TO_CHECK_BOTH : NOTHING_TO_CHECK_NOT_IMPLEMENTED;
  }

  /** Round 2: the fields Approve all reaches (actionable, in the Lead's scope), in page order; null in round 1. */
  private approveAllReach(): readonly AssessmentField[] | null {
    const view = this.view();
    if (view?.round !== 2) return null;
    // P-16 (FR-11): the Lead's scope decides which fields Check all reaches (core only, or every Assessed field).
    const scope = view.leadScope ?? 'core';
    return view.sections.flatMap((s) => s.fields).filter((f) => inScope(f, scope) && f.actionable !== false);
  }

  /**
   * `retryEscalated`: a Check all (`all`) refused with `ASSESSMENT_FIELD_ESCALATED` reads the view and goes once by keys,
   * leaving out the fields the refusal names (`error.fields`); an older server names none, and the view tells them.
   */
  private async validate(busyKey: string, body: ValidationsBody, retryEscalated = false): Promise<boolean> {
    const at = this.target();
    const busy = this.validating();
    // Not while a finish is on its way: its end and this answer could land in either order.
    if (!at || this.readOnly() || this.finishing() || this.deciding() || this.deleting() !== null || busy.has(busyKey) || busy.has(ALL_FIELDS) || (busyKey === ALL_FIELDS && busy.size > 0)) return false;
    if (busy.size > 0) this.overlapped = true;
    this.dropFieldErrors(busyKey === ALL_FIELDS ? null : busyKey);
    this.validating.update((set) => new Set(set).add(busyKey));
    try {
      const summary = await firstValueFrom(this.api.setValidations(at.timelineId, at.resultCode, body));
      if (!this.still(at)) return false;
      await this.applySummary(summary);
      return true;
    } catch (error) {
      if (!this.still(at)) return false;
      let e = toApiError(error);
      if (retryEscalated && e.code === ASSESSMENT_ERROR.FIELD_ESCALATED) {
        // Still holding the busy mark: no second tap gets in while the view is read and the keys are sent.
        await this.reload();
        const keys = this.still(at) ? this.checkAllKeys(e.fieldKeys) : null;
        const nothing = this.nothingToCheck(keys);
        if (nothing) {
          this.toasts.info(nothing);
          return false;
        }
        if (keys) {
          try {
            const summary = await firstValueFrom(this.api.setValidations(at.timelineId, at.resultCode, { validated: body.validated, fieldKeys: keys }));
            if (!this.still(at)) return false;
            await this.applySummary(summary);
            return true;
          } catch (again) {
            if (!this.still(at)) return false;
            e = toApiError(again);
          }
        }
      }
      if (this.fieldRefusal(busyKey, e)) return false;
      const outOfDate = await this.resync(e);
      // F-067: one field's write that did not go through also says so on its card, where the reviewer is looking. Not
      // when the page was out of date (the reload shows what changed), nor when the reload found it saved after all.
      if (busyKey !== ALL_FIELDS && !outOfDate && this.still(at) && this.fieldOf(busyKey)?.validated !== body.validated) {
        this.fieldErrors.update((map) => new Map(map).set(busyKey, `Not saved. ${e.message}`));
      }
      this.toasts.error(e.message);
      return false;
    } finally {
      this.validating.update((set) => {
        const next = new Set(set);
        next.delete(busyKey);
        return next;
      });
      // Answers of writes that overlapped may have landed out of order: read once what the server holds.
      if (this.overlapped && this.validating().size === 0) {
        this.overlapped = false;
        if (this.still(at)) void this.reload();
      }
    }
  }

  // ---------- Comments (FR-11, FR-13) ----------

  /** A refused text keeps its form: the caller shows `message` next to it, inside the drawer. */
  async addComment(fieldKey: string, body: string): Promise<CommentOutcome> {
    const at = this.target();
    const text = body.trim();
    if (!at || !text || this.commenting() || this.readOnly()) return { ok: false, message: '' };
    this.commenting.set(true);
    try {
      const saved = await firstValueFrom(this.api.addComment(at.timelineId, at.resultCode, fieldKey, text));
      // A retry answered with the first comment again (same id) is still one comment.
      if (this.still(at)) {
        this.patchComments(fieldKey, (list) => [...list.filter((c) => c.id !== saved.id), saved]);
        // Round 2: the Lead's own comment takes `decidable` / `choices` from the view only (contract § 3.2).
        // Round 1 with a sign-off: this write may add "changed later by" to it, which only the view knows.
        if (this.view()?.round === 2 || this.view()?.assessment?.signoffs?.length) void this.reload();
      }
      return { ok: true, comment: saved };
    } catch (error) {
      const e = toApiError(error);
      if (!this.still(at)) return { ok: false, message: e.message };
      if (e.status === 400 || e.status === 413 || e.status === 422) return { ok: false, message: e.fields[0]?.message ?? e.message };
      // Out of date: the form is about to leave the drawer, so the reason also goes in a toast.
      if (await this.resync(e)) this.toasts.error(e.message);
      return { ok: false, message: e.message };
    } finally {
      this.commenting.set(false);
    }
  }

  /** The author takes back an own open comment: it leaves the counts and the program's view. */
  async withdrawComment(commentId: number): Promise<WithdrawOutcome> {
    const at = this.target();
    if (!at || this.withdrawing() !== null || this.readOnly()) return { ok: false, message: '' };
    this.withdrawing.set(commentId);
    try {
      const saved = await firstValueFrom(this.api.withdrawComment(commentId));
      if (this.still(at)) {
        this.patchComments(saved.fieldKey, (list) => list.map((c) => (c.id === saved.id ? saved : c)));
        // Round 2: a decision on the withdrawn comment is dropped, and the other comments' choices may change (§ 3.1).
        if (this.view()?.round === 2 || this.view()?.assessment?.signoffs?.length) void this.reload();
      }
      return { ok: true };
    } catch (error) {
      const e = toApiError(error);
      if (this.still(at)) await this.resync(e);
      return { ok: false, message: e.message };
    } finally {
      this.withdrawing.set(null);
    }
  }

  // ---------- The program's responses and the clarification answer (P2-3911) ----------

  /**
   * The author answers the clarification the program requested on a comment. The server allows it only while the
   * programs step is open. A refused text keeps its form: the caller shows `message` inside the drawer.
   */
  async answerClarification(commentId: number, body: string): Promise<AnswerOutcome> {
    const at = this.target();
    const text = body.trim();
    if (!at || !text || this.answering() !== null || this.readOnly()) return { ok: false, message: '' };
    this.answering.set(commentId);
    try {
      const thread = await firstValueFrom(this.api.answerClarification(commentId, text));
      if (this.still(at)) {
        // A read of the threads still on its way holds the state before this answer: it is not painted.
        this.threadsSeq++;
        this.threads.update((map) => new Map(map).set(thread.commentId, thread));
        this.patchComments(thread.fieldKey, (list) => list.map((c) => (c.id === thread.commentId ? { ...c, state: thread.state } : c)));
        // The result's status may have left "Clarification requested": read it as the server holds it now.
        void this.reload();
      }
      return { ok: true };
    } catch (error) {
      const e = toApiError(error);
      if (!this.still(at)) return { ok: false, message: e.message };
      if (e.status === 400 || e.status === 413 || e.status === 422) return { ok: false, message: e.fields[0]?.message ?? e.message };
      if (e.code === ASSESSMENT_ERROR.STEP_CLOSED || e.code === ASSESSMENT_ERROR.READ_ONLY) this.clarifyClosed.set(true);
      // Out of date (already answered, the step closed): the form is about to leave the drawer, so a toast says why.
      if (await this.resync(e)) {
        this.toasts.error(e.message);
        return { ok: false, message: '' };
      }
      return { ok: false, message: e.message };
    } finally {
      this.answering.set(null);
    }
  }

  /** Best effort: a failed read keeps the threads already on screen and raises `threadsFailed`. */
  private async loadThreads(at: Target, view: AssessmentView): Promise<void> {
    const seq = ++this.threadsSeq;
    const commented = [...view.sections.flatMap((s) => s.fields), ...view.other].some(hasOpenComment);
    if (!commented) {
      this.threads.set(new Map());
      this.threadsFailed.set(false);
      return;
    }
    try {
      const threads = await firstValueFrom(this.api.programResponses(at.timelineId, at.resultCode));
      if (seq !== this.threadsSeq || !this.still(at)) return;
      this.threads.set(new Map(threads.map((t) => [t.commentId, t] as const)));
      this.threadsFailed.set(false);
    } catch {
      if (seq === this.threadsSeq && this.still(at)) this.threadsFailed.set(true);
    }
  }

  // ---------- Finish (FR-14, FR-15) ----------

  async finish(): Promise<FinishOutcome> {
    const at = this.target();
    // Not while a green/grey write is on its way: its answer could repaint a pending state over the end.
    if (!at || this.readOnly() || this.finishing() || this.deciding() || this.deleting() !== null || this.validating().size > 0) return { ok: false, message: '' };
    this.finishing.set(true);
    try {
      const summary = await firstValueFrom(this.api.finish(at.timelineId, at.resultCode));
      if (this.still(at)) {
        await this.applySummary(summary);
        // FR-2: a round-1 Finish in step 1 is a sign-off: the result goes on (`pending`) and no end toast comes from the summary.
        if (summary.status === 'pending' && this.state() === 'ready') this.toasts.success(SIGNED_OFF);
      }
      return { ok: true };
    } catch (error) {
      const e = toApiError(error);
      if (!this.still(at)) return { ok: false, message: e.message };
      if (e.code === ASSESSMENT_ERROR.CORE_UNCOMMENTED) return { ok: false, message: e.message, coreKeys: e.fieldKeys };
      if (e.code === ASSESSMENT_ERROR.FIELDS_UNREVIEWED) {
        // Assessed fields nobody reviewed, nothing was written: the round-1 sign-off with step 1 open (the page thought them
        // reviewed, e.g. a teammate withdrew a comment; RFA-R-1) or the Admin's Finish after the close (FR-10). Read the
        // result again so the cards and the footer agree, and name the fields from the answer.
        await this.reload();
        return { ok: false, message: e.message, code: e.code, coreKeys: e.fieldKeys };
      }
      if (e.code === ASSESSMENT_ERROR.CORE_UNDECIDED) {
        // Round 2: the page thought those fields decided; read what the server holds so the cards and the footer agree.
        await this.reload();
        return { ok: false, message: e.message, code: e.code, coreKeys: e.fieldKeys };
      }
      if (e.code === ASSESSMENT_ERROR.PPU_STEP_MISSING) {
        // QA-02 (a): a not-implemented decision on a timeline whose PPU step was removed. Nothing was written: the server's
        // message says what to do (clear the decision, or an admin adds the step), and the view is read again so the
        // choices match (the server offers "Not implemented" no more).
        await this.reload();
        return { ok: false, message: e.message, code: e.code };
      }
      if (await this.resync(e)) {
        this.toasts.error(e.message);
        return { ok: false, message: '' };
      }
      return { ok: false, message: e.message };
    } finally {
      this.finishing.set(false);
    }
  }

  // ---------- Release as is (FR-10) ----------

  /**
   * The Admin ends a "Not finished in round 1" result as Quality Assessed (the page asked for a confirmation first).
   * One write at a time. A refusal (409 `ASSESSMENT_NOT_UNFINISHED`: it was finished or carried meanwhile) reads the
   * view again and says so in a toast.
   */
  async releaseAsIs(): Promise<boolean> {
    const at = this.target();
    if (!at || !this.canRelease() || this.releasing() || this.finishing() || this.validating().size > 0) return false;
    this.releasing.set(true);
    try {
      const summary = await firstValueFrom(this.api.releaseAsIs(at.timelineId, at.resultCode));
      if (!this.still(at)) return true;
      this.view.update((view) => view && { ...view, writable: false, readOnlyReason: 'finished' as const });
      await this.reload();
      if (this.state() === 'ready') this.toasts.success(summary.status === 'quality_assessed' ? RELEASED_AS_IS : ENDED_MESSAGES[summary.status as Exclude<AssessmentStatus, 'pending'>]);
      return true;
    } catch (error) {
      const e = toApiError(error);
      if (!this.still(at)) return false;
      // Out of date (someone finished it, or the load carried it into round 2): show what the server holds now.
      await this.reload();
      this.toasts.error(e.code === ASSESSMENT_ERROR.NOT_UNFINISHED ? NOT_UNFINISHED_ANYMORE : e.message);
      return false;
    } finally {
      this.releasing.set(false);
    }
  }

  // ---------- Round 2: the Lead's decisions (round-2 contract § 4.1) ----------

  /**
   * The Lead agrees with the program or escalates a round-1 comment: the comment is required for an escalate and the
   * TPB's decisions (1 to 2,000 characters), optional for an agree and a PPU's Done (left out = no `body`).
   * A second PUT replaces the decision. The answer is painted at once (decision and stored marks), then the view is
   * read again: the answer carries no `effectiveValidated` and the other comments' `choices` may have changed. When the
   * call ended the review (`status` not `pending`), the page turns read only and says so.
   */
  async decide(commentId: number, decision: DecisionKind, body: string): Promise<DecisionOutcome> {
    const text = body.trim();
    // A PPU's Done (P2-3917 § 5) and a Lead's agree (lead-review-mg-feedback item 5) take an optional comment: none = no
    // `body`. Every other decision needs one.
    if (!text && !commentOptional(decision)) return this.decisionRefused(commentId, DECISION_EMPTY);
    const length = [...text].length;
    if (length > MAX_DECISION)
      return this.decisionRefused(commentId, `Keep the comment within 2,000 characters (it has ${length.toLocaleString('en-US')}).`);
    return this.writeDecision(commentId, 'decide', (at) => this.api.decide(at.timelineId, at.resultCode, commentId, decision, text || null));
  }

  /** Clears the Lead's decision on a comment (no decision = nothing changes). The view is read again after. */
  clearDecision(commentId: number): Promise<DecisionOutcome> {
    return this.writeDecision(commentId, 'clear', (at) => this.api.clearDecision(at.timelineId, at.resultCode, commentId));
  }

  /** One decision write at a time, never during a green/grey write or a finish (their answers could cross). */
  private async writeDecision(
    commentId: number,
    action: DecidingState['action'],
    send: (at: Target) => Observable<DecisionResult>,
  ): Promise<DecisionOutcome> {
    const at = this.target();
    if (!at || this.readOnly() || this.deciding() || this.deleting() !== null || this.finishing() || this.validating().size > 0) return { ok: false, message: '' };
    this.deciding.set({ commentId, action });
    this.dropDecisionError(commentId);
    try {
      const result = await firstValueFrom(send(at));
      if (!this.still(at)) return { ok: true };
      const fieldKey = this.threadFieldOf(commentId);
      if (fieldKey) this.dropFieldErrors(fieldKey);
      this.paintDecision(commentId, result);
      await this.applySummary(result, true);
      return { ok: true };
    } catch (error) {
      const e = toApiError(error);
      if (!this.still(at)) return { ok: false, message: e.message };
      if (e.status === 400 || e.status === 413 || e.status === 422) return this.decisionRefused(commentId, e.fields[0]?.message ?? e.message);
      const known = (this.mode() === 'tpb' || this.mode() === 'ppu' ? JUDGE_REFUSALS[this.mode() as 'tpb' | 'ppu'][e.code] : undefined) ?? DECISION_REFUSALS[e.code];
      // The answer never arrived (status 0): the server may have done it, so the page reads what it holds.
      if (known?.reread || e.status === 0) await this.reload();
      // QA-02 (a): read after the reload, which shows what holds the field (an escalate, or a not-implemented).
      const besideNotImplemented = e.code === ASSESSMENT_ERROR.FIELD_ESCALATED && this.showsNotImplemented(this.threadFieldOf(commentId));
      return this.decisionRefused(commentId, besideNotImplemented ? NOT_IMPLEMENTED_AGREE_REFUSED : (known?.message ?? e.message));
    } finally {
      this.deciding.set(null);
    }
  }

  private decisionRefused(commentId: number, message: string): DecisionOutcome {
    this.decisionErrors.update((map) => new Map(map).set(commentId, message));
    return { ok: false, message };
  }

  /** A decision starts or is cancelled on the comment: the refusal of an earlier attempt goes away with it. */
  forgetDecisionError(commentId: number): void {
    this.dropDecisionError(commentId);
  }

  private dropDecisionError(commentId: number): void {
    if (!this.decisionErrors().has(commentId)) return;
    this.decisionErrors.update((map) => {
      const next = new Map(map);
      next.delete(commentId);
      return next;
    });
  }

  /** The field whose round-1 thread, or whose own round-2 comments, hold the comment; or null. */
  private threadFieldOf(commentId: number): string | null {
    for (const s of this.view()?.sections ?? [])
      for (const f of s.fields) if (f.thread?.some((t) => t.commentId === commentId) || f.comments.some((c) => c.id === commentId)) return f.key;
    return null;
  }

  /**
   * The decision as the server stored it, before the re-read lands: on its round-1 thread item (absent = none), or on
   * the Lead's own round-2 comment (`null` = none, contract § 3.2).
   */
  private paintDecision(commentId: number, result: DecisionResult): void {
    this.view.update(
      (view) =>
        view && {
          ...view,
          sections: view.sections.map((s) => ({
            ...s,
            fields: s.fields.map((f) => {
              if (f.thread?.some((t) => t.commentId === commentId))
                return {
                  ...f,
                  thread: f.thread.map((t) => {
                    if (t.commentId !== commentId) return t;
                    const { decision: _old, ...rest } = t;
                    return result.decision ? { ...rest, decision: result.decision } : rest;
                  }),
                };
              if (f.comments.some((c) => c.id === commentId && c.decidable !== undefined))
                return { ...f, comments: f.comments.map((c) => (c.id === commentId ? { ...c, decision: asLeadDecision(result.decision) } : c)) };
              return f;
            }),
          })),
        },
    );
  }

  // ---------- The Lead deletes another reviewer's comment (round-2 contract § 4.4; round 1: step-1 contract 6.3b) ----------

  /**
   * The Lead deletes a round-1 comment of this result, or another Lead's round-2 comment (the page asked for a
   * confirmation first). F-036: in round 1 the Lead of the type deletes another assessor's comment (same route). One write at a time. The answer does not say whether the review ended, so the view is
   * always read again; an end it shows is said in a toast. A refusal is said next to the control, by code.
   */
  async deleteComment(commentId: number): Promise<DecisionOutcome> {
    const at = this.target();
    if (!at || this.readOnly() || this.deleting() !== null || this.deciding() || this.finishing() || this.validating().size > 0) return { ok: false, message: '' };
    this.deleting.set(commentId);
    this.dropDeleteError(commentId);
    const round = this.view()?.round;
    try {
      await firstValueFrom(this.api.deleteComment(commentId));
      if (!this.still(at)) return { ok: true };
      const before = this.view()?.assessment?.status ?? 'pending';
      await this.reload();
      const after = this.view()?.assessment?.status ?? 'pending';
      if (this.state() === 'ready' && before === 'pending' && after !== 'pending') this.toasts.success(ENDED_MESSAGES[after]);
      return { ok: true };
    } catch (error) {
      const e = toApiError(error);
      if (!this.still(at)) return { ok: false, message: e.message };
      // F-036: a round-1 delete answers to step 1 (the assessors step), not to the Lead's step 3.
      const known = e.code === ASSESSMENT_ERROR.STEP_CLOSED && round !== 2 ? ROUND_ONE_DELETE_STEP_CLOSED : DELETE_REFUSALS[e.code];
      // Every refusal by code means the comment or the review moved; no answer at all may mean it was deleted.
      if (known || e.status === 0) await this.reload();
      const message = known ?? e.message;
      this.deleteErrors.update((map) => new Map(map).set(commentId, message));
      return { ok: false, message };
    } finally {
      this.deleting.set(null);
    }
  }

  private dropDeleteError(commentId: number): void {
    if (!this.deleteErrors().has(commentId)) return;
    this.deleteErrors.update((map) => {
      const next = new Map(map);
      next.delete(commentId);
      return next;
    });
  }

  /**
   * A green write refused for a reason that belongs to the field (an undecided round-1 comment, an escalated field):
   * said next to each field it names, by code. Check all also says it in a toast, since the fields may sit in other
   * sections. False = not such a refusal.
   */
  private fieldRefusal(busyKey: string, e: ApiError): boolean {
    const message = FIELD_REFUSALS[e.code];
    if (!message) return false;
    const keys = e.fieldKeys.length ? e.fieldKeys : busyKey === ALL_FIELDS ? [] : [busyKey];
    // QA-02 (a): one code for both highlights; the words follow what the view shows on each field.
    const notImplemented = (key: string) => e.code === ASSESSMENT_ERROR.FIELD_ESCALATED && this.showsNotImplemented(key);
    this.fieldErrors.update((map) => {
      const next = new Map(map);
      for (const key of keys) next.set(key, notImplemented(key) ? NOT_IMPLEMENTED_FIELD_REFUSED : message);
      return next;
    });
    if (busyKey === ALL_FIELDS) {
      const view = this.view();
      const names = keys.map((key) => (view ? labelOf(view, key) : null) ?? key);
      this.toasts.error(
        e.code === ASSESSMENT_ERROR.CORE_COMMENT_UNDECIDED
          ? names.length
            ? `Decide the round-1 comments first on: ${names.join(', ')}.`
            : message
          : // Approve all by keys still refused (another escalate landed meanwhile, contract § 4.2): one by one.
            names.length
            ? `${keys.every(notImplemented) ? 'Not implemented' : 'Escalated to TPB'}: ${names.join(', ')}. Approve all cannot run; approve the other fields one by one.`
            : 'A core field is escalated to TPB, so Approve all cannot run. Approve the other fields one by one.',
      );
    }
    return true;
  }

  private fieldOf(key: string): AssessmentField | undefined {
    return this.view()?.sections.flatMap((s) => s.fields).find((f) => f.key === key);
  }

  /** QA-02 (a): the view shows the field held by a not-implemented decision and no escalate (`highlightOf`). */
  private showsNotImplemented(key: string | null | undefined): boolean {
    const f = key ? this.fieldOf(key) : undefined;
    return !!f && highlightOf(f) === 'not_implemented';
  }

  /** Drops the refusal shown on one field (`null` = on every field). */
  private dropFieldErrors(fieldKey: string | null): void {
    if (fieldKey === null ? this.fieldErrors().size === 0 : !this.fieldErrors().has(fieldKey)) return;
    this.fieldErrors.update((map) => {
      if (fieldKey === null) return new Map();
      const next = new Map(map);
      next.delete(fieldKey);
      return next;
    });
  }

  // ---------- Quick comments (FR-12) ----------

  /** Read once per page, when the comment form first opens. A caller with no grant of the role has no list. */
  async loadQuickComments(): Promise<void> {
    const role = this.quickRole();
    if (this.quickLoaded === role) return;
    if (this.quickLoaded !== null) this.quickComments.set([]);
    this.quickLoaded = role;
    try {
      const list = await firstValueFrom(this.api.quickComments(role));
      if (this.quickLoaded !== role) return;
      // A text saved while the list was on its way stays on top.
      this.quickComments.update((mine) => [...mine.filter((q) => !list.some((l) => l.id === q.id)), ...list]);
    } catch (error) {
      // 403 = no live grant of the role (an admin): nothing to show. Anything else may work on the next open.
      if (toApiError(error).status !== 403 && this.quickLoaded === role) this.quickLoaded = null;
    }
  }

  /** Saves a text for every assessor. The same text twice is one entry (the server answers the first). */
  async saveQuickComment(body: string): Promise<boolean> {
    const text = body.trim();
    if (!text || this.savingQuick() || this.readOnly()) return false;
    this.savingQuick.set(true);
    try {
      const saved = await firstValueFrom(this.api.saveQuickComment(this.quickRole(), text));
      this.quickComments.update((list) => [saved, ...list.filter((q) => q.id !== saved.id)]);
      this.toasts.success('Saved as a quick comment.');
      return true;
    } catch (error) {
      this.toasts.error(toApiError(error).message);
      return false;
    } finally {
      this.savingQuick.set(false);
    }
  }

  /**
   * Edits a text the caller saved (F-006): the entry keeps its place, and the role sees the new text on its next read.
   * A refusal comes back as `message` for the picker to show under the row; a gone entry (404) leaves the list and a
   * colleague's (403) stops being offered for editing, so the list never keeps a control the server refuses.
   */
  async editQuickComment(id: number, body: string): Promise<QuickCommentOutcome> {
    const text = body.trim();
    if (!text || this.quickBusy() !== null) return { ok: false, message: '' };
    this.quickBusy.set({ id, kind: 'edit' });
    try {
      const saved = await firstValueFrom(this.api.editQuickComment(id, text));
      this.quickComments.update((list) => list.map((q) => (q.id === saved.id ? saved : q)));
      return { ok: true };
    } catch (error) {
      const e = toApiError(error);
      this.dropStaleQuickComment(id, e.code);
      return { ok: false, message: e.message };
    } finally {
      this.quickBusy.set(null);
    }
  }

  /** Deletes a text the caller saved, for the whole role. An entry that is already gone (404) counts as deleted. */
  async deleteQuickComment(id: number): Promise<QuickCommentOutcome> {
    if (this.quickBusy() !== null) return { ok: false, message: '' };
    this.quickBusy.set({ id, kind: 'delete' });
    try {
      await firstValueFrom(this.api.deleteQuickComment(id));
      this.quickComments.update((list) => list.filter((q) => q.id !== id));
      return { ok: true };
    } catch (error) {
      const e = toApiError(error);
      if (e.code === ASSESSMENT_ERROR.QUICK_COMMENT_NOT_FOUND) {
        this.quickComments.update((list) => list.filter((q) => q.id !== id));
        return { ok: true };
      }
      this.dropStaleQuickComment(id, e.code);
      return { ok: false, message: e.message };
    } finally {
      this.quickBusy.set(null);
    }
  }

  /** What a refusal says about the entry itself: gone (404) leaves the list; not the caller's (403) stops being editable. */
  private dropStaleQuickComment(id: number, code: string): void {
    if (code === ASSESSMENT_ERROR.QUICK_COMMENT_NOT_FOUND) this.quickComments.update((list) => list.filter((q) => q.id !== id));
    else if (code === ASSESSMENT_ERROR.QUICK_COMMENT_NOT_OWNER) this.quickComments.update((list) => list.map((q) => (q.id === id ? { ...q, editable: false } : q)));
  }

  // ---------- Shared ----------

  // ---------- The Admin acting as a reviewer (admin/acts-as-reviewer) ----------

  /**
   * The Admin acts as `role` on this result (`null` = back to reading only): every call of the result carries the
   * role from now on and the view is read again, built for it. The controls then follow `writable` / `decidable` as
   * for that reviewer. The quick comments are the role's list, so they are read again on the next open.
   */
  async actAs(role: ActingRole | null): Promise<void> {
    const at = this.target();
    if (!at || this.readOnly() || this.switchingRole() || role === this.actingRole()) return;
    if (role !== null && !this.actingRoles().includes(role)) return;
    const previous = this.acting.pick()?.role ?? null;
    this.acting.set(at.timelineId, at.resultCode, role);
    this.quickLoaded = null;
    this.quickComments.set([]);
    this.switchingRole.set(true);
    try {
      // The read for the new role failed: the page still shows the old role's view, so the role goes back with it
      // (every later call would carry a role the screen does not show). The toast says why (reload).
      await this.reload(undefined, () => {
        if (this.still(at)) this.acting.set(at.timelineId, at.resultCode, previous);
      });
    } finally {
      this.switchingRole.set(false);
    }
  }

  /** The Admin opens round 1 (read only) or goes back to the latest round. */
  async selectRound(round: 1 | 2): Promise<void> {
    const at = this.target();
    if (!at || !this.canSwitchRound() || this.switchingRound() || round === this.shownRound()) return;
    this.switchingRound.set(true);
    try {
      // The label and the content move together: `viewingEarlier` changes only once that round's view has landed.
      const view = await firstValueFrom(this.api.view(at.timelineId, at.resultCode, round === 1 ? 1 : undefined));
      if (!this.still(at)) return;
      // The Admin's pick replaces the `?round` of the link: a later re-read must not bring the link's round back.
      this.askedRound = null;
      this.viewingEarlier.set(round === 1);
      this.view.set(view);
      if (round === 2) this.hasEarlier.set(hasEarlierRound(view));
      void this.loadThreads(at, view);
    } catch (error) {
      if (this.still(at)) this.toasts.error(toApiError(error).message);
    } finally {
      this.switchingRound.set(false);
    }
  }

  /** Leaving the page drops the pick: the Admin reads only on the next result until it picks again. */
  ngOnDestroy(): void {
    this.acting.clear();
  }

  /**
   * The quick comments of the role the caller writes as: the Admin's picked role; else, on a round-2 view, the Lead's
   * list when the caller holds the Lead role for this result type; else the assessors' list. The view does not name the
   * caller's reviewer role (only `actingRole`, for an Admin), so the Lead is told by its assignment.
   */
  private quickRole(): QuickCommentRole {
    const acting = this.actingRole();
    if (acting) return acting;
    const mode = this.mode();
    return mode === 'tpb' ? 'TPB' : mode === 'ppu' ? 'PPU' : mode === 'lead' ? LEAD_ROLE : WRITER_ROLE;
  }

  private target(): Target | null {
    const timelineId = this.timelineId();
    const resultCode = this.resultCode();
    return timelineId === null || resultCode === null ? null : { timelineId, resultCode };
  }

  /** The page still shows the result the write was made on (the router reuses this store for another one). */
  private still(at: Target): boolean {
    return this.timelineId() === at.timelineId && this.resultCode() === at.resultCode;
  }

  /**
   * Paints the answer of a green/grey write, a finish or a decision: the marks as the assessment holds them (a field
   * with no row is grey) and its end. Round 2: the effective green follows too (`effectiveValidated` of the answer when
   * it has it, else the stored row, else the green carried from round 1), so an Undo on a carried green turns it grey
   * at once. An ended assessment is read again, so the page shows the end, who did it and why it is read only now.
   * `reread`: read the view again even when the assessment goes on (a decision's answer has no effective marks).
   */
  private async applySummary(summary: ValidationSummary, reread = false): Promise<void> {
    const stored = new Map(summary.validations.map((v) => [v.fieldKey, v.validated] as const));
    const effective = summary.effectiveValidated ? new Map(summary.effectiveValidated.map((v) => [v.fieldKey, v.validated] as const)) : null;
    this.view.update(
      (view) =>
        view && {
          ...view,
          sections: view.sections.map((s) => ({
            ...s,
            fields: s.fields.map((f) => (isAssessed(f) ? withMarks(f, stored, effective) : f)),
          })),
          assessment: {
            status: summary.status,
            assessedBy: summary.assessedBy,
            // Round 1: the sign-offs travel with the answer; an answer without them keeps the ones on screen.
            ...((summary.signoffs ?? view.assessment?.signoffs) ? { signoffs: summary.signoffs ?? view.assessment?.signoffs } : {}),
            finishedAt: summary.finishedAt,
          },
          // An ended assessment takes no more writes, whatever the read that follows manages to bring.
          ...(summary.status === 'pending' ? {} : { writable: false, readOnlyReason: 'finished' as const }),
        },
    );
    if (summary.status === 'pending') {
      if (reread) await this.reload();
      return;
    }
    // Read before the reload: a TPB's `escalated` is Pending PPU, a PPU's last Done closes the result (P2-3916 / P2-3917).
    const mode = this.mode();
    await this.reload();
    if (this.state() !== 'ready') return;
    this.toasts.success(
      // QA-02 (a): a Lead's `escalated` end with only not-implemented decisions goes straight to the PPU; the status the
      // reload brought says so (never "Pending for TPB review" from `escalated` alone, front contract § 4).
      summary.status === 'escalated' && (mode === 'tpb' || this.view()?.header.status === 'pending_ppu')
        ? 'Assessment finished: Pending PPU.'
        : mode === 'ppu' && summary.status === 'quality_assessed'
          ? 'Every case is done: the result is now Quality Assessed.'
          : ENDED_MESSAGES[summary.status],
    );
  }

  private patchComments(fieldKey: string, change: (list: readonly AssessmentComment[]) => readonly AssessmentComment[]): void {
    this.view.update(
      (view) =>
        view && {
          ...view,
          sections: view.sections.map((s) => ({
            ...s,
            fields: s.fields.map((f) => (f.key === fieldKey ? { ...f, comments: change(f.comments) } : f)),
          })),
        },
    );
  }

  /**
   * After a refused write, reads the assessment again when the refusal says the page is out of date, and also when the
   * answer never arrived (status 0): the server may have done it. True = the page was out of date.
   */
  private async resync(e: ApiError): Promise<boolean> {
    const outOfDate = OUT_OF_DATE.has(e.code);
    if (outOfDate || e.status === 0) await this.reload();
    return outOfDate;
  }

  /**
   * Reads the assessment again in place (no skeleton). `fresh()` false = a write of the app moved while reading:
   * the answer is not painted (it could undo the newer write on screen) and the caller asks again later.
   */
  private async reload(fresh: () => boolean = () => true, onFail?: () => void): Promise<boolean> {
    const at = this.target();
    if (!at) return true;
    try {
      const earlier = this.viewingEarlier();
      const view = await firstValueFrom(this.api.view(at.timelineId, at.resultCode, earlier ? 1 : (this.askedRound ?? undefined)));
      // The Admin switched round while this read was on its way: its answer belongs to the other round.
      if (!this.still(at) || earlier !== this.viewingEarlier()) return true;
      if (!fresh()) return false;
      this.view.set(view);
      if (!this.viewingEarlier()) this.hasEarlier.set(hasEarlierRound(view));
      void this.loadThreads(at, view);
      return true;
    } catch (error) {
      // The result left the caller's scope: the page cannot stay. Any other failure keeps what is on screen
      // (the next write is refused again and tries this read once more).
      const e = toApiError(error);
      if (this.still(at) && (e.status === 403 || e.status === 404)) this.fail(this.seq, { code: e.code, message: e.message });
      // The view GET is silent (its first read has the error card): any other failure is said here, once, so a
      // refresh, a read after an outdated page or a role switch never fails without a word (401: the session handles it).
      else if (this.still(at) && e.status !== 401) {
        onFail?.();
        this.toasts.error(e.message);
      }
      return true;
    }
  }

  private fail(seq: number, error: ReviewError): void {
    if (seq !== this.seq) return;
    this.view.set(null);
    this.error.set(error);
    this.state.set('error');
  }
}

function positiveInt(value: string | null): number | null {
  if (!value || !/^\d+$/.test(value)) return null;
  const n = Number(value);
  return n > 0 && Number.isSafeInteger(n) ? n : null;
}

/**
 * A field with the marks of a write's answer. `validated` = the stored row (none = grey). Round 2 adds the effective
 * green (contract § 3): the answer's `effectiveValidated` when sent, else the stored row, else the carried green kept.
 * A round-1 field (no effective mark on it, none in the answer) keeps its shape.
 */
function withMarks(
  f: AssessmentField,
  stored: ReadonlyMap<string, boolean>,
  effective: ReadonlyMap<string, boolean> | null,
): AssessmentField {
  const row = stored.get(f.key);
  const validated = row ?? false;
  if (f.effectiveValidated === undefined && !effective) return { ...f, validated };
  const carried = row === undefined && f.carried === true;
  const green = effective?.get(f.key) ?? row ?? (carried ? (f.effectiveValidated ?? false) : false);
  return { ...f, validated, effectiveValidated: green, carried: carried && green };
}

/** Only a Lead decides its own round-2 comment (contract § 3.2): any other kind there is none. */
function asLeadDecision(decision: Decision | null): LeadDecision | null {
  const kind = decision?.decision;
  return decision && (kind === 'agree_program' || kind === 'escalate' || kind === 'not_implemented') ? (decision as LeadDecision) : null;
}

/** The label of a field of the view, by key. */
function labelOf(view: AssessmentView, key: string): string | null {
  for (const s of view.sections) for (const f of s.fields) if (f.key === key) return f.label;
  return null;
}

/** The Round 1 / Round 2 switch (LRL-R-4): an Admin only, and only on a result that has an earlier round. */
export function canSwitchRound(isAdmin: boolean, hasEarlier: boolean): boolean {
  return isAdmin && hasEarlier;
}

/**
 * LRL-R-4: the result has an earlier round to switch to. Only a round-2 view says so (`previousMembershipId`, the
 * round-1 membership of this timeline it follows); the server names nothing else there (`earlierRoundOf`). An older
 * server also sent a round-1 view the membership of an earlier timeline of the cycle (qatest 10-dic: 8575 TL51, 8565
 * TL57, 9637 TL55, round 1 only): the round check stays as a guard against it. A new round-2 view carrying such a
 * membership cannot be told apart here; only the server's check keeps the switch off it.
 */
export function hasEarlierRound(view: AssessmentView): boolean {
  return view.round === 2 && !!view.previousMembershipId;
}

/** The reviewer roles an Admin opens a result as by default, in the order a round prefers them (TPB / PPU never). */
const DEFAULT_ROLES_BY_ROUND: Readonly<Record<1 | 2, readonly ActingRole[]>> = {
  1: ['ASSESSOR', 'LEAD_ASSESSOR'],
  2: ['LEAD_ASSESSOR', 'ASSESSOR'],
};

/**
 * F-035 (QA lead, 2026-12-02), widened by admin-default-act-as-assessor: the role any Admin opens a result as by
 * default, instead of reading only. Only when the server reads the caller as the Admin with no role
 * (`admin_read_only`, no `actingRole`) and offers a role in "Act as". Round 1 prefers Assessor, round 2 Lead
 * Assessor; the first offered in that order wins. `null` when none is offered, or for anyone the server already
 * reads as a reviewer. No grant is checked.
 */
// @akili-spec changes/admin-default-act-as-assessor
export function defaultActingRole(view: AssessmentView): ActingRole | null {
  if (view.readOnlyReason !== 'admin_read_only' || view.actingRole) return null;
  const offered = view.actingRoles ?? [];
  return DEFAULT_ROLES_BY_ROUND[view.round === 2 ? 2 : 1].find((role) => offered.includes(role)) ?? null;
}
