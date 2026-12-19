// @akili-spec assessment/step-1-assessment
import { Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, effect, inject, linkedSignal, signal, untracked, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { form, requiredError, validate } from '@angular/forms/signals';
import { Title } from '@angular/platform-browser';
import { ActivatedRoute, NavigationEnd, Router, RouterLink } from '@angular/router';
import { filter, map } from 'rxjs';
import { ASSESSMENT_ERROR } from '../../../core/api/assessment.models';
import { fieldLabel } from '../../../core/domain/field-label';
import { awaitsLeadDecision, inScope, isAssessed, isGreen, isHighlighted } from '../../../core/domain/field-state';
import { Toasts } from '../../../core/http/toasts';
import { WorkspaceLayout } from '../../../shell/workspace-layout';
import { QaBadge, QaButtonImports, QaDialogImports, QaDrawerImports, QaMenuImports, QaReveal, QaSkeleton, QaStateCard, QaTooltipImports, skeletonRows } from '../../../ui';
import { AdminRolePicker } from './admin-role-picker';
import { ReviewPresence } from './review-presence';
import { ReviewPresenceStrip } from './review-presence-strip';
import { ReviewRoundSwitch } from './review-round-switch';
import { ReviewAside } from './review-aside';
import { ReviewCommentFinder } from './review-comment-finder';
import { ReviewCodeInfo } from './review-code-info';
import { CommentsDrawerMode, CommentsDrawerVm, ReviewCommentsDrawer } from './review-comments-drawer';
import { ReviewFieldCard } from './review-field-card';
import { ReviewLeadThread } from './review-lead-thread';
import { FooterMode, ReviewFooter } from './review-footer';
import { CardAction, SectionNavVm } from './review-model';
import { ReviewSkeleton } from './review-skeleton';
import { ALL_FIELDS, ReviewStore } from './review-store';
import { AiReasonDialog } from './ai/ai-reason-dialog';
import { AiReasonAsk, REVIEW_AI_PROVIDERS, ReviewAiHook } from './ai/review-ai-hook';
import { ReviewTocSection, TocCardAction } from './review-toc-section';
import { FinderRound, PendingAnswer, coreUncommentedMessage, coreUndecidedMessage, deleteOpen, escalatedUndecidedMessage, fieldsUndecidedMessage, fieldsUnreviewedMessage, findField, pendingAnswers, pendingAnswersBanner, PreviousCommentStep, returnsOnAnyComment, roundOneUnreviewedMessage, toDrawerVm, viewRound, withPendingAnswers, withdrawOpen } from './review.mapper';
import { QA_GUIDANCE } from './qa-guidance';
// F-067, on its own line: the long import above changes on other branches.
import { nextPending } from './review.mapper';

/** The review area stacks its navigator on top below this width (container). */
const NARROW_PX = 900;
/** Longest comment the API takes, counted by character (contract § 6.2). */
const MAX_COMMENT = 2000;
/** Toasts sit above the footer of this page (72px; two rows on a phone), where "Finish assessment" is. */
const TOAST_ABOVE_FOOTER = { desktop: '96px', phone: '148px' } as const;
/** F-067: the footer is one line taller on a phone while it shows the reviewer's progress. */
const TOAST_ABOVE_PROGRESS = { desktop: '96px', phone: '174px' } as const;
/** Below this viewport width the navigator is a drawer (FR-23). */
const COMPACT_QUERY = '(max-width: 767.98px)';
/** F-067: how long the card "Next to validate" lands on keeps its ring. */
const PENDING_LIT_MS = 4000;
/** F-067: the air above a card too tall to be centred, when "Next to validate" shows it from its top. */
const CARD_TOP_GAP_PX = 12;
/** F-068: a focused element the reviewer types in; the jump after an Approve never takes the focus from it. */
const TYPING = 'input, textarea, select, [contenteditable="true"], [contenteditable=""]';
/** F-068: an in-page dialog the focus may be in (e.g. a footer confirm); no jump out of it either. */
const INLINE_DIALOG = '[role="dialog"], [role="alertdialog"]';

/**
 * "Result review" (/results/:code?timeline=:id): the assessor goes through each section of one result and marks
 * every Assessed field green or comments on it. Data from the assessment API (`ReviewStore`); the AI notes of the
 * mockup are not connected in step 1 (DD-13).
 */
/** The banner's bottom margin (`mb-4`). */
const BANNER_GAP_PX = 16;
/** The route's title, if the route ever comes without one. */
/** F-051: how long the card the reviewer jumped to keeps its ring. */
const FLASH_MS = 4000;

const prefersReducedMotion = (): boolean =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const DEFAULT_TITLE = 'Review · PRMS Quality Assurance';

/** `?section=2` → index 1; missing, not a whole number or below 1 → the first section. */
function sectionFromUrl(raw: string | null): number {
  const n = raw && /^\d+$/.test(raw) ? Number(raw) : 0;
  return n >= 1 ? n - 1 : 0;
}

@Component({
  selector: 'qa-review-view',
  templateUrl: './review-view.html',
  imports: [QaStateCard, 
    QaButtonImports,
    QaDialogImports,
    QaDrawerImports,
    QaMenuImports,
    QaBadge,
    QaReveal,
    QaSkeleton,
    QaTooltipImports,
    RouterLink,
    ReviewAside,
    ReviewCodeInfo,
    ReviewCommentsDrawer,
    ReviewFieldCard,
    ReviewLeadThread,
    ReviewFooter,
    ReviewSkeleton,
    ReviewTocSection,
    AiReasonDialog,
    AdminRolePicker,
    ReviewRoundSwitch,
    ReviewPresenceStrip,
  ],
  providers: [ReviewStore, ReviewCommentFinder, ReviewPresence, ...REVIEW_AI_PROVIDERS],
  // A block, so the host has the width of the area (it is what the layout measures).
  host: { class: 'block' },
})
export class ReviewView {
  protected readonly store = inject(ReviewStore);
  /** P2-3918: the AI chips (all logic in `ai/review-ai-hook.ts`). */
  protected readonly ai = inject(ReviewAiHook);
  protected readonly layout = inject(WorkspaceLayout);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly toasts = inject(Toasts);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly scroller = viewChild<ElementRef<HTMLElement>>('scroller');
  private readonly titleRow = viewChild<ElementRef<HTMLElement>>('titleRow');

  private readonly route = inject(ActivatedRoute);
  private readonly routeCode = toSignal(this.route.paramMap.pipe(map((p) => p.get('code'))), { initialValue: null });
  private readonly routeTimeline = toSignal(this.route.queryParamMap.pipe(map((p) => p.get('timeline'))), { initialValue: null });
  /** F-036: the round the row opened (`?round=1|2`); absent = the latest round, as old links and bookmarks read it. */
  private readonly routeRound = toSignal(this.route.queryParamMap.pipe(map((p) => p.get('round'))), { initialValue: null });
  /** UX-07: the open section travels in the URL (`?section=2`, 1-based), so a reload or a shared link lands on it. */
  private readonly routeSection = toSignal(this.route.queryParamMap.pipe(map((p) => p.get('section'))), { initialValue: null });
  private readonly router = inject(Router);
  private readonly title = inject(Title);
  /** Bumps after every navigation, once the router has put the route's own title on the tab. */
  private readonly navigated = toSignal(this.router.events.pipe(filter((e) => e instanceof NavigationEnd)));

  /**
   * P2-3911: the caller's comments on which the program awaits an answer they can give now. None once the server
   * said the programs step closed. Computed only: an answer sent (thread no longer answerable) clears it by itself.
   */
  protected readonly pendingAnswers = computed<readonly PendingAnswer[]>(() => {
    const view = this.store.view();
    return !view || this.store.clarifyClosed() || this.store.readOnly() ? [] : pendingAnswers(view, this.store.me(), this.store.threads());
  });
  /** Replaces the read-only banner while an answer is owed. */
  protected readonly clarifyBanner = computed(() => pendingAnswersBanner(this.pendingAnswers()));
  protected readonly vm = computed(() => {
    const page = this.store.vm();
    return page && withPendingAnswers(page, this.pendingAnswers());
  });
  /** Not connected in step 1: no field is flagged by AI (DD-13). */
  protected readonly aiCount = 0;
  /** Longest comment, for the drawer's counter (UX-19). */
  protected readonly maxComment = MAX_COMMENT;
  /** Link to the written QA guide (F-014). */
  protected readonly guidance = QA_GUIDANCE;

  /** Container narrower than 900px: the navigator stacks on top. */
  protected readonly narrow = signal(false);
  /** Viewport under 768px: the navigator opens as a drawer. */
  protected readonly compact = signal(false);
  protected readonly navOpen = signal(false);
  /**
   * F-055: the header line adds "· Assessed by …" only when the read-only notice lists the sign-off lines instead of its
   * "Finished by <every assessor>" sentence (`signoffsInBanner`) AND no navigator shows "Assessed by": a phone (the
   * navigator is a drawer) or desktop focus mode (the navigator is a rail; a stacked, narrow one still shows it).
   */
  protected readonly assessedByInHeader = computed(() => {
    const page = this.vm();
    if (!page?.signoffsInBanner || !page.header.showAssessedBy) return false;
    return this.compact() || (this.layout.navigatorCollapsed() && !this.narrow());
  });

  /** Another result, or the same result on another timeline: the page starts again from its first section. */
  private readonly routeKey = computed(() => `${this.routeCode()}|${this.routeTimeline()}`);
  // UX-07: a new route starts on the section its URL names (else the first); writing `?section` does not reset it.
  protected readonly sectionIdx = linkedSignal<string, number>({ source: this.routeKey, computation: () => sectionFromUrl(untracked(this.routeSection)) });
  protected readonly finishStep = linkedSignal<string, 'none' | 'warn' | 'confirm'>({ source: this.routeKey, computation: () => 'none' });
  private readonly skipped = linkedSignal<string, number>({ source: this.routeKey, computation: () => 0 });
  /** F-067: the field "Next to validate" last took the reviewer to; the next jump goes on from there. */
  private readonly pendingAt = linkedSignal<string, string | null>({ source: this.routeKey, computation: () => null });
  /** F-067: what the last validation did ("Countries validated · 2 to go"), read out by a polite live region. */
  protected readonly announcement = linkedSignal<string, string>({ source: this.routeKey, computation: () => '' });

  /** F-051: every comment of the result, by round (`ReviewCommentFinder`): the menu and its number. */
  protected readonly finder = inject(ReviewCommentFinder);
  /**
   * F-051: placeholder rows of a round whose comments are on their way. 4, not the page lists' 10: the menu is 440 px
   * high, and the menu focuses its first real item on open (the round below the skeleton), so 10 rows scrolled the
   * menu past its own "Round 1" heading. With 4 the menu opens at its top with that item in view (qa-visual, 11-Dec).
   */
  protected readonly finderSkeleton = skeletonRows(4);
  /** F-051: what the menu's button says to a screen reader after its name (the menu's own note included). */
  protected readonly finderHint = computed(() => {
    const note = this.finder.notice();
    const pending = this.finder.pending() ? ` Round ${this.finder.otherRound()} comments are still loading.` : '';
    return `: choose a comment to go to.${pending}${note ? ` ${note}` : ''}`;
  });
  /** F-051: the comment the finder took the reviewer to; the drawer marks it and scrolls to it. */
  protected readonly previousHit = signal<number | null>(null);
  /** F-051: a comment of the other round the finder goes to once that round is on screen (one at a time). */
  private readonly pendingJump = signal<{ readonly commentId: number; readonly round: FinderRound; readonly route: string; readonly by: 'switch' | 'link' } | null>(null);

  protected readonly sections = computed(() => this.vm()?.sections ?? []);
  /** A section the result does not have (a stale or edited link) falls back to the first one. */
  protected readonly idx = computed(() => (this.sectionIdx() < this.sections().length ? this.sectionIdx() : 0));
  protected readonly current = computed(() => this.sections()[this.idx()] ?? null);

  protected readonly sectionNav = computed<SectionNavVm[]>(() =>
    this.sections().map((s, i) => ({ name: s.name, n: i + 1, active: i === this.idx(), open: s.open })),
  );
  protected readonly resolvedCount = computed(() => this.vm()?.resolved ?? 0);
  protected readonly totalCount = computed(() => this.vm()?.total ?? 0);
  /**
   * Santi, 15-Dec: "approved" counts the approved fields only; the ones handled another way are named apart ("· 1 with
   * comments", the Lead's round 2: "· 2 escalated", "· 1 not implemented" or "· 3 highlighted", QA-02 a). The TPB and the PPU approve nothing: their count stays "resolved".
   */
  protected readonly tally = computed(() => {
    const page = this.vm();
    const judge = page?.mode === 'tpb' || page?.mode === 'ppu';
    const count = judge ? (page?.resolved ?? 0) : (page?.approved ?? 0);
    const extra = judge ? 0 : (page?.otherHandled ?? 0);
    const extraLabel = page?.otherLabel ?? 'with comments';
    const verb: 'approved' | 'resolved' = judge ? 'resolved' : 'approved';
    const text = `${count} of ${page?.total ?? 0} fields ${verb}${extra > 0 ? ` · ${extra} ${extraLabel}` : ''}`;
    return { count, extra, extraLabel, verb, text };
  });
  protected readonly openCount = computed(() => this.totalCount() - this.resolvedCount());
  /** F-067: the footer's progress, only for the reader who validates and when there is something to review. */
  protected readonly progress = computed(() => {
    const page = this.vm();
    return page?.canValidate && page.total > 0 ? { approved: page.approved, resolved: page.resolved, total: page.total, extra: page.otherHandled, extraLabel: page.otherLabel } : null;
  });

  // ---- Footer ----
  protected readonly footerMode = computed<FooterMode>(() => {
    // Finished meanwhile (by this page or by another assessor): there is nothing left to confirm.
    if (!this.vm()?.canFinish) return 'normal';
    const step = this.finishStep();
    if (step === 'confirm') return 'confirm';
    if (step === 'warn' && this.openCount() > 0) return 'warn';
    return 'normal';
  });
  /**
   * FR-2: Finish in round 1 while step 1 is open is a sign-off. Without the step read (the view carries no step state)
   * only a caller who is not an Admin is taken for it: an Admin may be finishing after the close, which ends the result.
   */
  protected readonly signoffMode = computed(() => {
    const view = this.store.view();
    if (!view || view.round === 2 || view.header.status === 'not_finished') return false;
    const step = this.store.stepOne();
    return step ? step.state === 'in_progress' : this.store.actingRoles().length === 0;
  });
  protected readonly closesOn = computed(() => this.store.stepOne()?.closesOn ?? '');
  protected readonly warnText = computed(() => {
    const one = this.openCount() === 1;
    const base = one ? 'field still needs your review.' : 'fields still need your review.';
    // RFA-R-2/R-3 (amended 2026-12-19): round 1 with step 1 open or unknown has no "Finish anyway": Finish needs them handled.
    return this.finishAnywayAllowed() ? base : `${base} Approve or comment on ${one ? 'it' : 'them'} to finish.`;
  });
  /**
   * Round 1 with the step not known closed: no "Finish anyway" (the same condition as `roundOneUnreviewedMessage`, never
   * `signoffMode`). One exception (design 7, Santi 2026-12-19, T-5a attempt-2 gate; DD-6 fallback): an acting Admin whose step
   * read ended without a step keeps it while the core-only list the page names from "unknown = closed" is empty, so Finish still
   * reaches the server and its 409 `ASSESSMENT_FIELDS_UNREVIEWED` names the fields. An assessor, or a caller with the step
   * known open, never gets it.
   */
  protected readonly finishAnywayAllowed = computed(() => {
    if (this.store.view()?.round === 2 || this.roundOneStepClosed()) return true;
    const actingAdminStepUnknown = this.store.actingRoles().length > 0 && this.store.stepOne() === null && !this.store.stepReadPending();
    return actingAdminStepUnknown && !this.finishBlocked();
  });
  protected readonly skippedCount = this.skipped.asReadonly();
  /** Why the server did not finish it (core fields still open…). */
  protected readonly finishError = signal('');
  /** The fields the server named in its refusal of Finish, linked under the reason. */
  private readonly finishErrorFields = signal<readonly { readonly key: string; readonly label: string }[]>([]);
  /**
   * P2-4138: the core fields the server would refuse Finish for, named before the reviewer confirms. Round 2 (Lead,
   * tramo 5): a grey core field with no escalate (`ASSESSMENT_CORE_UNDECIDED`), so "validate or escalate".
   */
  protected readonly finishBlocked = computed(() => {
    const names = this.vm()?.finishBlockedBy ?? [];
    return this.undecidedMessage(names);
  });
  /** Why Finish cannot go yet, in the reader's words: round 1 "approve or comment", the Lead "validate or escalate", the TPB "decide". */
  private undecidedMessage(names: readonly string[]): string {
    if (this.store.mode() === 'tpb') return escalatedUndecidedMessage(names);
    if (this.store.view()?.round === 2) return this.leadUndecidedMessage(names);
    // Round 1: the footer names every shown Assessed field while step 1 is open or not known (RFA-R-2); only a step known
    // closed (the Admin's Finish after the close) keeps the core-only list and its words.
    return this.roundOneStepClosed() ? coreUncommentedMessage(names) : roundOneUnreviewedMessage(names);
  }
  /**
   * Round 1: step 1 is KNOWN to be closed (the step read said so). Unknown is not closed here: the message follows the
   * round and the code, never `signoffMode`, so "or release as is" (an Admin-only action) is never shown to an assessor
   * (RFA-R-2; DD-6 fallback: an unknown step shows the round-one words).
   */
  private readonly roundOneStepClosed = computed(() => this.store.stepOne()?.state === 'closed');
  /** The 409 `ASSESSMENT_FIELDS_UNREVIEWED` in round 1: the sign-off while step 1 is open or unknown, "release as is" only after the close. */
  private fieldsUnreviewedText(names: readonly string[]): string {
    return this.store.view()?.round !== 2 && !this.roundOneStepClosed() ? roundOneUnreviewedMessage(names) : fieldsUnreviewedMessage(names);
  }
  /** The Lead's reason: "core field" with the `core` scope, "field" with the `all` scope (FR-11). */
  private leadUndecidedMessage(names: readonly string[]): string {
    return this.store.view()?.leadScope === 'all' ? fieldsUndecidedMessage(names) : coreUndecidedMessage(names);
  }

  /** The fields named under the footer's reason: the server's refusal first, else the ones the page already knows. */
  protected readonly blockedFields = computed(() =>
    this.finishError() ? this.finishErrorFields() : this.finishBlocked() ? (this.vm()?.finishBlockedFields ?? []) : [],
  );

  // ---- Green / grey ----
  protected readonly validating = this.store.validating;
  protected readonly allKey = ALL_FIELDS;
  protected readonly allGreen = computed(() => {
    const page = this.vm();
    return !!page && page.total > 0 && page.validated === page.total;
  });
  /**
   * F-068: how many fields "Approve all" turns green, from the store's own rule (round 2 with a core field escalated or
   * waiting for a decision on a round-1 comment it sends only the grey fields that are neither), so the count never
   * promises more or less than the request.
   */
  protected readonly approveAllCount = this.store.approveAllCount;
  /** F-068: not all green, yet Approve all would send nothing (the rest is escalated or waits for a decision): no number and no click. */
  protected readonly nothingToApprove = computed(() => !this.allGreen() && this.approveAllCount() === 0);
  /** Why, in the button's title: the store's own reason (decide the round-1 comments first, or all escalated). */
  protected readonly nothingToApproveHint = this.store.approveAllHint;
  /**
   * A green write that leaves every core field green ends the assessment as Quality Assessed, and that cannot be
   * undone (FR-14): the reviewer confirms it first. Holds the field key, or `ALL_FIELDS` for Check all.
   */
  private readonly endingWrite = signal<{ readonly key: string; readonly route: string; readonly noteLost?: boolean } | null>(null);
  protected readonly confirmEndOpen = signal(false);
  /** FR-10: the Admin's "Release as is" waits for this confirmation before the call. */
  protected readonly releaseOpen = signal(false);
  /**
   * P2-3918 T-10 (FR-10): an IRL / IUL green write 2+ levels above the AI asks an optional reason first. Order:
   * reason → `validated_above_ai` (only when one was written; never blocks) → the confirmation above when the write ends the assessment → the validation.
   */
  protected readonly reasonAsk = signal<(AiReasonAsk & { readonly key: string; readonly route: string }) | null>(null);
  protected readonly reasonOpen = signal(false);
  protected readonly reasonBusy = signal(false);

  // ---- Comments drawer ----
  protected readonly drawerOpen = signal(false);
  private readonly drawerKey = signal<string | null>(null);
  protected readonly commentModel = signal({ text: '' });
  protected readonly commentForm = form(this.commentModel, (f) => {
    validate(f.text, ({ value }) => (value().trim() ? null : requiredError({ message: 'Write a comment before adding it.' })));
  });
  protected readonly focusTick = signal(0);
  /**
   * The comment form shows while the caller writes on a pending assessment; otherwise the thread is read only. The TPB
   * and the PPU never comment (403 `ASSESSMENT_READ_ONLY`).
   */
  private readonly drawerMode = computed<CommentsDrawerMode>(() => (this.vm()?.canValidate ? 'comment' : 'read'));
  protected readonly drawerField = computed<CommentsDrawerVm | null>(() => {
    const view = this.store.view();
    const key = this.drawerKey();
    const found = view && key ? findField(view, key) : null;
    if (!view || !found) return null;
    const mode = isAssessed(found.field) ? this.drawerMode() : 'read';
    return toDrawerVm(
      found,
      mode,
      { me: this.store.me(), canWithdraw: !this.store.readOnly() && withdrawOpen(view), canClarify: !this.store.readOnly() && !this.store.clarifyClosed(), canDelete: !this.store.readOnly() && deleteOpen(view, this.store.leadCaller()) },
      this.store.threads(),
    );
  });
  /** Add was tried with an empty box. */
  private readonly addTried = signal(false);
  protected readonly showCommentError = computed(() => this.addTried() && !this.commentModel().text.trim());
  /** What the server (or the length rule) said about a text. It goes away as soon as the text changes. */
  private readonly refusedText = signal<{ readonly text: string; readonly message: string } | null>(null);
  protected readonly commentError = computed(() => {
    const refused = this.refusedText();
    return refused && refused.text === this.commentModel().text ? refused.message : '';
  });
  /** Why a withdraw did not go through (shown in the thread: a toast would sit behind the drawer). */
  protected readonly threadError = signal('');
  /** Above the thread: the withdraw refusal, or that the program's responses could not be read (P2-3911). */
  protected readonly threadNote = computed(
    () => this.threadError() || (this.store.threadsFailed() && this.drawerField()?.comments.length ? "The program's responses could not be loaded. Reload the page to try again." : ''),
  );
  /** A comment or a clarification answer is on its way: the drawer's button spins and a second tap does nothing. */
  protected readonly sending = computed(() => this.store.commenting() || this.store.answering() !== null);
  /** The last text this page saved as a quick comment. */
  private readonly quickSavedText = signal<string | null>(null);
  protected readonly quickSaved = computed(() => {
    const text = this.commentModel().text.trim();
    return !!text && (this.quickSavedText() === text || this.store.quickComments().some((q) => q.body === text));
  });

  constructor() {
    this.destroyRef.onDestroy(() => clearTimeout(this.litTimer));
    // An answer typed for a clarification never stays in the box as the draft of something else (the form left
    // because another tab answered, or the step closed): the box empties when the drawer leaves that mode.
    let lastMode: CommentsDrawerMode | null = null;
    effect(() => {
      const mode = this.drawerField()?.mode ?? null;
      untracked(() => {
        if (lastMode === 'clarify' && mode !== 'clarify') {
          this.commentModel.set({ text: '' });
          this.addTried.set(false);
          this.refusedText.set(null);
        }
        lastMode = mode;
      });
    });
    // Load on every route change (the router reuses this view for another result).
    effect(() => {
      const code = this.routeCode();
      const timeline = this.routeTimeline();
      const round = this.routeRound();
      untracked(() => {
        // Nothing typed or asked on the result left behind travels to the next one (the same field keys repeat).
        this.drawerOpen.set(false);
        this.drawerKey.set(null);
        this.previousHit.set(null);
        this.commentModel.set({ text: '' });
        this.addTried.set(false);
        this.refusedText.set(null);
        this.threadError.set('');
        this.quickSavedText.set(null);
        this.confirmEndOpen.set(false);
        this.releaseOpen.set(false);
        this.endingWrite.set(null);
        this.reasonOpen.set(false);
        this.reasonAsk.set(null);
        void this.store.load(code, timeline, round);
      });
    });
    // F-051: once the round the finder asked for is on screen, go to the comment there (same as a pick on that page).
    effect(() => {
      const pending = this.pendingJump();
      const state = this.store.state();
      const view = this.store.view();
      const switching = this.store.switchingRound();
      if (!pending) return;
      untracked(() => {
        // Another result, or the round could not be opened: nothing to go to.
        if (pending.route !== this.routeKey() || state === 'error') {
          this.pendingJump.set(null);
          return;
        }
        if (state !== 'ready' || switching || !view) return;
        if (viewRound(view) !== pending.round) {
          // By the link, the round asked for loaded and the server answered another one (the reader's scope): give up.
          if (pending.by === 'link' && this.routeRound() === String(pending.round)) this.pendingJump.set(null);
          return;
        }
        this.pendingJump.set(null);
        const step = this.finder.groups().flatMap((g) => g.items).find((s) => s.commentId === pending.commentId && s.via !== null);
        if (step) this.pickPrevious(step);
      });
    });
    // UX-23: the browser tab names the result ("8565 · Review · PRMS Quality Assurance"); the route's own title
    // (set by the router on every navigation, `?section` writes included) comes back while loading and when leaving.
    effect(() => {
      const code = this.store.state() === 'ready' ? this.vm()?.header.code : null;
      this.navigated();
      const base = this.route.snapshot.title ?? DEFAULT_TITLE;
      this.title.setTitle(code ? `${code} · ${base}` : base);
    });
    this.destroyRef.onDestroy(() => this.title.setTitle(this.route.snapshot.title ?? DEFAULT_TITLE));
    // The footer with "Finish assessment" is at the bottom right, where the toasts land: lift them while here.
    effect(() => this.toasts.bottomOffset.set(this.progress() ? TOAST_ABOVE_PROGRESS : TOAST_ABOVE_FOOTER));
    this.destroyRef.onDestroy(() => this.toasts.bottomOffset.set(null));
    this.destroyRef.onDestroy(() => clearTimeout(this.flashTimer));
    afterNextRender(() => {
      // The host itself: its first child is the skeleton on the first render, and that one leaves the page.
      const el = this.host.nativeElement;
      if (typeof ResizeObserver !== 'undefined') {
        const ro = new ResizeObserver(([entry]) => this.narrow.set(entry.contentRect.width < NARROW_PX));
        ro.observe(el);
        this.destroyRef.onDestroy(() => ro.disconnect());
      }
      if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
        const mq = window.matchMedia(COMPACT_QUERY);
        const apply = () => this.compact.set(mq.matches);
        apply();
        mq.addEventListener('change', apply);
        this.destroyRef.onDestroy(() => mq.removeEventListener('change', apply));
      }
    });
  }

  protected retry(): void {
    void this.store.retry(this.routeCode(), this.routeTimeline(), this.routeRound());
  }

  /** The navigator's collapse is the focus control: it collapses the main menu too (FR-8 AC2). */
  protected setFocus(on: boolean): void {
    this.layout.setFocus(on);
  }

  protected goSection(i: number): void {
    if (i < 0 || i >= this.sections().length) return;
    this.sectionIdx.set(i);
    this.writeSection(i);
    this.finishStep.set('none');
    this.navOpen.set(false);
    if (this.narrow()) {
      const row = this.titleRow()?.nativeElement;
      const viewTop = row?.closest('main')?.getBoundingClientRect().top ?? 0;
      if (row && row.getBoundingClientRect().top < viewTop) row.scrollIntoView({ block: 'start' });
      return;
    }
    const el = this.scroller()?.nativeElement;
    if (el) el.scrollTop = 0;
  }

  /** UX-07: the section into the URL, replacing the entry (Back still leaves the page, not the section). */
  private writeSection(i: number): void {
    const section = i > 0 ? String(i + 1) : null;
    if (section === this.routeSection()) return;
    void this.router.navigate([], { relativeTo: this.route, queryParams: { section }, queryParamsHandling: 'merge', replaceUrl: true });
  }

  protected onCard(id: string, action: CardAction): void {
    const key = id.split('#')[0];
    if (action === 'comment') this.openDrawer(key);
    else if (action === 'approve') this.setGreen(key);
    else if (action === 'undo') void this.writeGrey(key);
  }

  /** Approve all (F-068; was "Check all"), or Uncheck all once every Assessed field is green. */
  protected toggleAll(): void {
    // Santi, 14-Dec: an outdated page reads the result again before any question (an AI reason, Finish as Quality
    // Assessed?), not after the reviewer answered it.
    if (this.store.rereadIfOutdated()) return;
    if (this.allGreen()) void this.writeGrey(ALL_FIELDS);
    else this.setGreen(ALL_FIELDS);
  }

  private setGreen(key: string): void {
    const ask = this.ai.reasonAsk(key);
    if (ask) {
      this.reasonAsk.set({ ...ask, key, route: this.routeKey() });
      this.reasonOpen.set(true);
      return;
    }
    this.greenOrConfirm(key);
  }

  /**
   * P2-3918 T-10: the reason is optional and never blocks the validation (assessor feedback 14-Dec-2026). A
   * non-empty reason is posted first; empty, failed or stored, the validation goes on. A lost note is told in a toast.
   */
  protected async saveReason(reason: string): Promise<void> {
    const asked = this.reasonAsk();
    if (!asked || this.reasonBusy()) return;
    this.reasonBusy.set(true);
    const noteLost = reason.trim() !== '' && !(await this.ai.recordReason(asked, reason));
    this.reasonBusy.set(false);
    // Dismissed meanwhile, or another result: nothing is validated.
    const go = this.reasonAsk() === asked && this.reasonOpen() && asked.route === this.routeKey();
    this.reasonOpen.set(false);
    this.reasonAsk.set(null);
    if (go) this.greenOrConfirm(asked.key, noteLost);
  }

  private greenOrConfirm(key: string, noteLost = false): void {
    if (this.wouldEnd(key)) {
      this.endingWrite.set({ key, route: this.routeKey(), noteLost });
      this.confirmEndOpen.set(true);
      return;
    }
    void this.writeGreen(key, noteLost);
  }

  private async writeGreen(key: string, noteLost = false): Promise<boolean> {
    const route = this.routeKey();
    // F-068: the section the reviewer approved from; the jump after the write only goes if they are still on it.
    const section = this.idx();
    const saved = await (key === ALL_FIELDS ? this.store.setAllValidated(true) : this.store.setValidated(key, true));
    if (saved && route === this.routeKey()) {
      this.announce(key, 'approved');
      if (key !== ALL_FIELDS && this.stillWhereApproved(section)) this.goOnFrom(key);
    }
    if (saved && noteLost) this.toasts.info('Approved. Your note about the AI could not be saved.');
    return saved;
  }

  /**
   * F-068: the reviewer has not moved on while the write was on its way: same section, no drawer or dialog of the page
   * open (comments, sections, AI reason, end or release confirmation), Finish not asked, and not typing in a box of the
   * page or in a menu (the Lead's decision, the comment finder). Else the jump would pull them out of the section they
   * opened or take the focus, and the typing, from what they opened meanwhile.
   */
  private stillWhereApproved(section: number): boolean {
    if (this.idx() !== section || this.finishStep() !== 'none') return false;
    if (this.drawerOpen() || this.navOpen() || this.reasonOpen() || this.confirmEndOpen() || this.releaseOpen()) return false;
    const active = document.activeElement;
    if (!(active instanceof HTMLElement)) return true;
    // An overlay (drawer, dialog, menu) answers by its signal above, not by the focus: one closing keeps the focus for its
    // exit animation (~150 ms), and a fast write after "Save and validate" must still go on. A menu has no signal here.
    if (active.closest('.cdk-overlay-container')) return !active.closest('[role="menu"]');
    return !active.matches(TYPING) && !active.closest(INLINE_DIALOG);
  }

  /**
   * F-068: a saved Approve goes on to the next field still pending, so field by field costs one click each (it was
   * Approve + "Next to validate"). Only reached after the write went through (an AI reason saved first, an end
   * confirmed first); nothing left pending, read only or a reader who does not validate: it stays put, and the footer
   * offers Finish.
   */
  private goOnFrom(key: string): void {
    if (!this.vm()?.canValidate || this.store.readOnly() || this.openCount() === 0) return;
    // From the approved card in page order, when it is in the open section (it always is: Approve is on its card).
    const here = this.current();
    if (here && (here.toc ? here.toc.groups.some((g) => g.items.some((c) => c.id === key)) : here.fields.some((f) => f.id === key))) this.pendingAt.set(key);
    this.goNextPending();
  }

  /** Undo, or Uncheck all. */
  private async writeGrey(key: string): Promise<void> {
    const route = this.routeKey();
    const saved = await (key === ALL_FIELDS ? this.store.setAllValidated(false) : this.store.setValidated(key, false));
    if (saved && route === this.routeKey()) this.announce(key, 'no longer approved');
  }

  /**
   * F-067: says what a saved validation did and how many fields are left, with the footer's own count. Only for the
   * reader who validates; a write that did not go through says nothing here (its card shows why).
   */
  private announce(key: string, did: 'approved' | 'no longer approved'): void {
    const view = this.store.view();
    if (!view || !this.vm()?.canValidate) return;
    const left = this.openCount();
    // Nothing to go but some fields only carry a comment (or an escalation): "all fields approved" would be false.
    const allApproved = (this.vm()?.otherHandled ?? 0) === 0;
    const rest = left > 0 ? `${left} to go` : allApproved ? 'all fields approved' : 'ready to finish';
    if (key === ALL_FIELDS) {
      // Check all / Uncheck all.
      this.announcement.set(did === 'approved' ? (left > 0 || !allApproved ? `Fields approved · ${rest}` : 'All fields approved') : `All approvals removed · ${rest}`);
      return;
    }
    const field = findField(view, key)?.field;
    this.announcement.set(`${field ? fieldLabel(field.key, field.label) : 'Field'} ${did} · ${rest}`);
  }

  protected confirmEnd(): void {
    const asked = this.endingWrite();
    this.confirmEndOpen.set(false);
    this.endingWrite.set(null);
    // Only on the result it was asked for.
    if (asked && asked.route === this.routeKey()) void this.writeGreen(asked.key, asked.noteLost);
  }

  /**
   * Every field in scope (core; every Assessed one for an `all`-scope Lead) would be green after this write (an
   * assessment with no core field never ends this way).
   * In step 1 (round 1) a result with any open comment never ends by itself: Finish returns it (OQ-2, 2026-11-18).
   */
  private wouldEnd(key: string): boolean {
    const view = this.store.view();
    if (view && returnsOnAnyComment(view)) return false;
    // P-16 (FR-11): an `all`-scope Lead ends the review once every Assessed field is green, not only the core ones.
    const scope = view?.round === 2 ? (view.leadScope ?? 'core') : 'core';
    const cores = (view?.sections ?? []).flatMap((s) => s.fields).filter((f) => inScope(f, scope));
    // Round 2: a field with a round-1 comment still waiting for the Lead's decision cannot turn green (409
    // ASSESSMENT_CORE_COMMENT_UNDECIDED): the write is sent as is and the refusal shows on the card, no confirmation.
    const undecided = (key: string) => cores.some((f) => f.key === key && awaitsLeadDecision(f));
    if (key !== ALL_FIELDS && undecided(key)) return false;
    // F-068: Approve all leaves a grey field waiting for a decision out of its request, so it stays grey: no end.
    if (key === ALL_FIELDS && cores.some((f) => !isGreen(f) && awaitsLeadDecision(f))) return false;
    // Round 2: a highlighted core field (escalated, or not implemented: QA-02 a) stays grey whatever is validated, so no
    // green write can end the review.
    if (cores.some(isHighlighted)) return false;
    // Round 1 never ends on a green write (FR-3): no confirmation of an end that cannot happen.
    if (view?.round !== 2) return false;
    // The effective green (round 2: a green carried from round 1 counts; round 1: equals `validated`).
    return cores.length > 0 && cores.every((f) => isGreen(f) || key === ALL_FIELDS || f.key === key);
  }

  /** The dialog's confirm: only now the call goes out (FR-10 "BUT": never without the confirmation step). */
  protected confirmRelease(): void {
    this.releaseOpen.set(false);
    void this.store.releaseAsIs();
  }

  protected onTocCard(e: TocCardAction): void {
    this.onCard(e.id, e.action);
  }

  /** P2-3918 "Copy to comment" (labelled "Use as comment" since 2026-11-25): the comment box opens with the AI's text, editable; nothing is saved (AC6, AC7). */
  protected onAiCopy(key: string): void {
    const text = this.ai.copy(key);
    this.openDrawer(key);
    if (text !== null) this.commentModel.set({ text });
  }

  /** The banner's button: to the section of the first field that owes an answer, and its comments drawer. */
  protected answerFirst(): void {
    const first = this.pendingAnswers()[0];
    if (!first) return;
    const i = this.sections().findIndex((s) => s.key === first.sectionKey);
    if (i >= 0 && i !== this.idx()) this.goSection(i);
    this.openDrawer(first.fieldKey);
  }

  /** The round-1 banner's button: back to Round 2. The button leaves with round 1, so focus lands on the Round 2 tab. */
  protected async openRoundTwo(): Promise<void> {
    await this.store.selectRound(2);
    if (this.store.viewingEarlier()) return;
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>('[data-testid="review-round-tab-2"]')?.focus(), { injector: this.injector });
  }

  protected openDrawer(key: string): void {
    if (this.drawerKey() !== key) {
      this.commentModel.set({ text: '' });
      this.addTried.set(false);
      this.refusedText.set(null);
      this.threadError.set('');
    }
    this.previousHit.set(null);
    this.drawerKey.set(key);
    this.drawerOpen.set(true);
    this.focusTick.update((n) => n + 1);
    if (this.drawerMode() === 'comment') void this.store.loadQuickComments();
  }

  // ---- Finish flow: warn about open fields, confirm, then the API decides (FR-15) ----
  protected finish(): void {
    this.finishError.set('');
    // FR-2: the confirm names the day step 1 closes; read it now (best effort, the text works without it).
    void this.store.loadStepOne();
    if (this.openCount() > 0) this.finishStep.set('warn');
    else {
      this.skipped.set(0);
      this.finishStep.set('confirm');
    }
  }

  protected finishAnyway(): void {
    this.skipped.set(this.openCount());
    this.finishStep.set('confirm');
  }

  protected reviewThem(): void {
    this.goSection(Math.max(0, this.sectionNav().findIndex((s) => s.open > 0)));
  }

  /**
   * F-067 "Next to validate": to the next field the footer still counts as open, in page order (its section opens, the
   * card scrolls into view and takes the focus) and a ring on it for a moment, so the eye finds it.
   */
  protected goNextPending(): void {
    const page = this.vm();
    const target = page && nextPending(page, this.pendingAt(), this.current()?.key ?? null);
    if (!target) return;
    this.pendingAt.set(target.key);
    this.goField(target.key);
    afterNextRender(
      () => {
        const card = document.getElementById(`review-field-${target.key}`);
        if (!card) return;
        // `goField` centres the card; one taller than the room on screen would hide its name and its mark above the
        // top edge, so that one shows from its top instead.
        const stacked = this.narrow() || this.compact();
        const box = stacked ? card.closest('main') : this.scroller()?.nativeElement;
        const footer = stacked ? (this.host.nativeElement.querySelector<HTMLElement>('qa-review-footer')?.offsetHeight ?? 0) : 0;
        if (box && card.offsetHeight > box.clientHeight - footer - 2 * CARD_TOP_GAP_PX) {
          card.style.scrollMarginTop = `${CARD_TOP_GAP_PX}px`;
          card.scrollIntoView?.({ block: 'start' });
        }
        this.lightCard(card);
      },
      { injector: this.injector },
    );
  }

  /** One card lit at a time, read by `data-flash` in the card's classes. */
  private lightCard(card: HTMLElement): void {
    this.litCard?.removeAttribute('data-flash');
    clearTimeout(this.litTimer);
    card.setAttribute('data-flash', 'true');
    this.litCard = card;
    this.litTimer = setTimeout(() => {
      card.removeAttribute('data-flash');
      if (this.litCard === card) this.litCard = null;
    }, PENDING_LIT_MS);
  }
  private litCard: HTMLElement | null = null;
  private litTimer: ReturnType<typeof setTimeout> | undefined;

  protected keepWorking(): void {
    this.finishError.set('');
    this.skipped.set(0);
    this.finishStep.set('none');
  }

  protected async confirmFinish(): Promise<void> {
    this.finishError.set('');
    this.finishErrorFields.set([]);
    const outcome = await this.store.finish();
    if (outcome.ok) {
      this.finishStep.set('none');
      return;
    }
    if (outcome.coreKeys?.length) {
      // 409 ASSESSMENT_FIELDS_UNREVIEWED (round 1: the sign-off, or the Admin's Finish after the close) /
      // ASSESSMENT_CORE_UNCOMMENTED (an older server) / ASSESSMENT_CORE_UNDECIDED (round 2): say which fields, by the
      // name the reviewer sees, each one a link to its card. The words follow the round and the code (`fieldsUnreviewedText`).
      const view = this.store.view();
      const fields = outcome.coreKeys.map((key) => ({ key, label: (view ? findField(view, key)?.field.label : null) ?? key }));
      const names = fields.map((f) => f.label);
      this.finishErrorFields.set(fields);
      this.finishError.set(
        outcome.code === ASSESSMENT_ERROR.FIELDS_UNREVIEWED
          ? this.fieldsUnreviewedText(names)
          : outcome.code === 'ASSESSMENT_CORE_UNDECIDED'
            ? this.store.mode() === 'tpb'
              ? escalatedUndecidedMessage(names)
              : this.leadUndecidedMessage(names)
            : coreUncommentedMessage(names),
      );
      return;
    }
    this.finishError.set(outcome.message);
  }

  /** F-051: an item of the finder menu: to its field (ring + lit comments button) and its comments drawer on that comment. */
  protected pickPrevious(step: PreviousCommentStep): void {
    if (step.via === null) {
      this.openInRound(step);
      return;
    }
    // The page may have changed under the open menu (reload, "Act as"): a field no longer there opens nothing.
    const view = this.store.view();
    if (!view || !findField(view, step.key)) return;
    if (step.via === 'drawer') {
      this.goField(step.key, true, false);
      this.openDrawer(step.key);
      this.previousHit.set(step.commentId);
      return;
    }
    // The Lead's round-1 block sits inside the card, so the drawer stays out of it: open the block and mark the comment.
    if (this.drawerOpen() && !this.commentModel().text.trim()) this.drawerOpen.set(false);
    this.goField(step.key, true, false, (card) => this.showThreadComment(card, step.commentId));
  }

  /**
   * F-051: a comment only the other round's page shows. The Admin changes round as the Round switch does; anyone else
   * by the link (`?round=`, how each Results row opens its round). The jump waits for that round (`pendingJump`).
   */
  private openInRound(step: PreviousCommentStep): void {
    // One round change at a time: a second pick while one is on its way does nothing.
    if (this.pendingJump() || this.store.switchingRound()) return;
    const by = this.store.canSwitchRound() ? 'switch' : 'link';
    this.pendingJump.set({ commentId: step.commentId, round: step.round, route: this.routeKey(), by });
    if (by === 'switch') {
      void this.store.selectRound(step.round).then(() => {
        // Refused or failed (the store says why): the round on screen did not change.
        if (viewRound(this.store.view()) !== step.round) this.pendingJump.set(null);
      });
      return;
    }
    void this.router.navigate([], { relativeTo: this.route, queryParams: { round: step.round }, queryParamsHandling: 'merge' }).then((ok) => {
      if (!ok) this.pendingJump.set(null);
    });
  }

  /** F-051: opens the card's round-1 block, rings the comment (same ring as the drawer's) and scrolls to it. */
  private showThreadComment(card: HTMLElement, commentId: number): void {
    this.hitRow?.removeAttribute('data-hit');
    const row = card.querySelector<HTMLElement>(`[data-testid="lead-thread"] [data-comment-id="${commentId}"]`);
    const block = row?.closest('details');
    if (!row || !block) return;
    block.open = true;
    row.setAttribute('data-hit', 'true');
    this.hitRow = row;
    row.scrollIntoView?.({ block: 'nearest', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  }
  private hitRow: HTMLElement | null = null;

  /** A field named under the footer's reason: its section opens and the focus moves to its card. */
  protected goField(key: string, flash = false, focus = true, after?: (card: HTMLElement) => void): void {
    const view = this.store.view();
    // By section key: the page may show fewer sections than the API sends (F-033 drops one left with no field).
    const sectionKey = view?.sections.find((s) => s.fields.some((f) => f.key === key))?.key;
    const i = this.sections().findIndex((s) => s.key === sectionKey);
    if (i < 0) return;
    if (i !== this.idx()) this.goSection(i);
    afterNextRender(
      () => {
        const card = document.getElementById(`review-field-${key}`);
        if (!card) return;
        card.scrollIntoView?.({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
        if (focus) card.focus({ preventScroll: true });
        if (flash) this.flashCard(card);
        after?.(card);
      },
      { injector: this.injector },
    );
  }

  /** F-051: the card the reviewer was taken to shows a ring for a moment, so the eye finds it (read by `data-flash`). */
  private flashCard(card: HTMLElement): void {
    this.flashing?.removeAttribute('data-flash');
    this.flashing?.querySelector('[data-comments-button]')?.removeAttribute('data-lit');
    clearTimeout(this.flashTimer);
    card.setAttribute('data-flash', 'true');
    // The card's "View comments" button glows too (pulse only without prefers-reduced-motion, in its classes).
    card.querySelector('[data-comments-button]')?.setAttribute('data-lit', 'true');
    this.flashing = card;
    this.flashTimer = setTimeout(() => {
      card.removeAttribute('data-flash');
      card.querySelector('[data-comments-button]')?.removeAttribute('data-lit');
      if (this.flashing === card) this.flashing = null;
    }, FLASH_MS);
  }
  private flashing: HTMLElement | null = null;
  private flashTimer: ReturnType<typeof setTimeout> | undefined;

  /**
   * A refused write can turn the page read only: the banner appears on top and the content under it moves down. The
   * scroll follows it, so the reviewer stays on what they were reading (Santi QA run 27-nov #4).
   */
  private async keepPlace<T>(write: () => Promise<T>): Promise<T> {
    const el = this.host.nativeElement;
    const box = this.narrow() ? el.closest('main') : this.scroller()?.nativeElement;
    const before = box?.scrollTop ?? 0;
    const hadBanner = !!el.querySelector('[data-testid="review-read-only"]');
    const signoffsHeight = el.querySelector<HTMLElement>('[data-testid="review-signoffs"]')?.offsetHeight ?? 0;
    const result = await write();
    afterNextRender(
      () => {
        // Only the read-only switch moves the page; a saved comment leaves the scroll where the reviewer put it.
        const banner = hadBanner ? null : el.querySelector<HTMLElement>('[data-testid="review-read-only"]');
        // F-055: the sign-off notice may have moved into the banner (one notice): the page grew only by the difference.
        const merged = signoffsHeight && !el.querySelector('[data-testid="review-signoffs"]') ? signoffsHeight + BANNER_GAP_PX : 0;
        if (box && banner) box.scrollTop = before + banner.offsetHeight + BANNER_GAP_PX - merged;
      },
      { injector: this.injector },
    );
    return result;
  }

  protected async addComment(): Promise<void> {
    const key = this.drawerKey();
    const text = this.commentModel().text;
    if (!key) return;
    if (!text.trim()) {
      this.addTried.set(true);
      this.focusTick.update((n) => n + 1);
      return;
    }
    const length = [...text.trim()].length;
    if (length > MAX_COMMENT) {
      this.refusedText.set({ text, message: `Keep the comment within 2,000 characters (it has ${length.toLocaleString('en-US')}).` });
      return;
    }
    // P2-3911: the form is the answer to the clarification the program requested on the caller's comment.
    const clarify = this.drawerField()?.mode === 'clarify' ? this.drawerField()?.clarify : null;
    if (clarify) {
      const answered = await this.keepPlace(() => this.store.answerClarification(clarify.commentId, text));
      if (answered.ok) {
        if (this.drawerKey() === key && this.commentModel().text === text) this.commentModel.set({ text: '' });
        this.addTried.set(false);
        this.refusedText.set(null);
      } else if (answered.message) {
        this.refusedText.set({ text, message: answered.message });
        this.focusTick.update((n) => n + 1);
      }
      return;
    }
    const outcome = await this.keepPlace(() => this.store.addComment(key, text));
    if (outcome.ok) {
      // P2-3918 T-9: the AI side reports it only when a suggestion was copied to this field's comment box.
      this.ai.commentSaved(key, outcome.comment.id);
      // Only clear what was sent: the reviewer may already be on another field or typing the next comment.
      if (this.drawerKey() === key && this.commentModel().text === text) {
        this.commentModel.set({ text: '' });
        // F-068: the card already says "Commented"; the drawer closes instead of waiting for one more click.
        this.drawerOpen.set(false);
      }
      this.addTried.set(false);
      this.refusedText.set(null);
    } else if (outcome.message) {
      this.refusedText.set({ text, message: outcome.message });
      this.focusTick.update((n) => n + 1);
    }
  }

  /** Saves what is in the box as a quick comment of the role (FR-12). */
  protected async saveQuick(): Promise<void> {
    const text = this.commentModel().text.trim();
    if (await this.store.saveQuickComment(text)) this.quickSavedText.set(text);
  }

  protected pickQuick(text: string): void {
    this.commentModel.update(({ text: cur }) => ({ text: cur.trim() ? cur.replace(/\s+$/, '') + '\n' + text : text }));
  }

  protected async withdrawById(id: number): Promise<void> {
    this.threadError.set('');
    const outcome = await this.store.withdrawComment(id);
    if (!outcome.ok && outcome.message) this.threadError.set(outcome.message);
  }

  /** By position: the mockup's comments, which carry no id. */
  protected withdrawComment(index: number): void {
    const id = this.drawerField()?.comments[index]?.id;
    if (id !== undefined) void this.withdrawById(id);
  }
}
