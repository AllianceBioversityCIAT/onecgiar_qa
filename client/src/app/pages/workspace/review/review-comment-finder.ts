// F-051 by round (Yeck with Ángel, 11-Dec-2026): what the "Previous assessor's comments" menu lists.
import { Injectable, computed, inject, linkedSignal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { map } from 'rxjs';
import { AssessmentApi } from '../../../core/api/assessment-api';
import { AssessmentView } from '../../../core/api/assessment.models';
import { toApiError } from '../../../core/http/api-envelope';
import { ReviewStore } from './review-store';
import { CommentFinderGroup, FinderRound, PreviousCommentStep, commentFinderGroups, commentFinderTotal, viewRound } from './review.mapper';

/**
 * Where the other round's comments stand: `none` = the page knows one round only; `unavailable` = the server answered
 * another round (the reader's scope has no such round) or refused it; `error` = the read failed (it can be retried).
 */
export type OtherRoundState = 'none' | 'loading' | 'ready' | 'error' | 'unavailable';

/** One round of the menu: its items, or a skeleton while its comments are on their way. */
export interface FinderSection {
  readonly round: FinderRound;
  readonly items: readonly PreviousCommentStep[];
  readonly loading: boolean;
  /** Its name for a screen reader ("Round 1, 7 comments"; "Round 1, loading"). */
  readonly label: string;
}

interface SeenRounds {
  readonly key: string | null;
  readonly byRound: Partial<Readonly<Record<FinderRound, AssessmentView>>>;
}

/**
 * The finder's comments (provided by the Review view). The menu lists every comment of the result, by round, so its
 * number is the Results column «Comments». Round 2 with an earlier round reads round 1 with the same call the Round
 * switch makes (`AssessmentApi.view(…, 1)`); round 1 knows round 2 when the page showed it before (the Admin switched,
 * or the finder took the reader there). A view the page already showed is never read again.
 */
@Injectable()
export class ReviewCommentFinder {
  private readonly store = inject(ReviewStore);
  private readonly api = inject(AssessmentApi);

  /** `timeline|result` of the page; another result starts from nothing. */
  private readonly target = computed(() => {
    const timeline = this.store.timelineId();
    const code = this.store.resultCode();
    return timeline === null || code === null ? null : `${timeline}|${code}`;
  });

  /** The last view of each round this page showed for the result on screen. */
  private readonly seen = linkedSignal<{ readonly key: string | null; readonly view: AssessmentView | null }, SeenRounds>({
    source: () => ({ key: this.target(), view: this.store.view() }),
    computation: ({ key, view }, previous) => {
      const byRound = previous && previous.value.key === key ? previous.value.byRound : {};
      return { key, byRound: view ? { ...byRound, [viewRound(view)]: view } : byRound };
    },
  });

  /** The round the menu lists besides the one on screen; `null` = the result has one round, as far as the page knows. */
  readonly otherRound = computed<FinderRound | null>(() => {
    const view = this.store.view();
    if (!view) return null;
    if (viewRound(view) === 2) return view.previousMembershipId ? 1 : null;
    return this.store.viewingEarlier() || this.seen().byRound[2] ? 2 : null;
  });

  /** A plain key (no object), so a write that repaints the page never reads the other round again. */
  private readonly fetchKey = computed(() => {
    const other = this.otherRound();
    const key = this.target();
    return other === null || key === null || this.seen().byRound[other] ? undefined : `${key}|${other}`;
  });

  /** The other round, read once per result; switching result or round drops a read still on its way. */
  private readonly fetched = rxResource({
    params: () => this.fetchKey(),
    stream: ({ params }) => {
      const [timeline, code, round] = params.split('|').map(Number);
      // The same call as the Round switch (`ReviewStore.selectRound`): round 1 by number, round 2 as the latest.
      return this.api.view(timeline, code, round === 1 ? 1 : undefined).pipe(map((view) => ({ key: params, view })));
    },
  });

  private readonly otherView = computed<AssessmentView | null>(() => {
    const other = this.otherRound();
    if (other === null) return null;
    const known = this.seen().byRound[other];
    if (known) return known;
    if (!this.fetched.hasValue()) return null;
    const got = this.fetched.value();
    return got.key === this.fetchKey() && viewRound(got.view) === other ? got.view : null;
  });

  readonly state = computed<OtherRoundState>(() => {
    const other = this.otherRound();
    if (other === null) return 'none';
    if (this.seen().byRound[other]) return 'ready';
    if (this.fetched.isLoading()) return 'loading';
    const error = this.fetched.error();
    if (error) {
      const status = toApiError(error).status;
      return status === 403 || status === 404 ? 'unavailable' : 'error';
    }
    if (this.fetched.hasValue()) return this.otherView() ? 'ready' : 'unavailable';
    // No read is asked (no result on the page yet): nothing is on its way, so no endless skeleton.
    return this.fetchKey() === undefined ? 'none' : 'loading';
  });

  /** Every comment the menu lists, by round. While the other round loads, its comments wait (never part of them). */
  readonly groups = computed<readonly CommentFinderGroup[]>(() => {
    const view = this.store.view();
    if (!view) return [];
    const groups = commentFinderGroups(view, this.otherView(), this.store.me());
    const loading = this.state() === 'loading' ? this.otherRound() : null;
    return loading === null ? groups : groups.filter((g) => g.round !== loading);
  });

  /** The menu by round, a loading round in its place as a skeleton. */
  readonly sections = computed<readonly FinderSection[]>(() => {
    const groups = this.groups();
    const loading = this.state() === 'loading' ? this.otherRound() : null;
    return ([1, 2] as const).flatMap((round): FinderSection[] => {
      if (round === loading) return [{ round, items: [], loading: true, label: `Round ${round}, loading` }];
      const group = groups.find((g) => g.round === round);
      const n = group?.items.length ?? 0;
      return group ? [{ ...group, loading: false, label: `Round ${round}, ${n} ${n === 1 ? 'comment' : 'comments'}` }] : [];
    });
  });

  /** The number on the button: every comment listed (the Results column «Comments» once the other round is in). */
  readonly total = computed(() => commentFinderTotal(this.groups()));
  /** The other round is on its way: the number is not known yet. */
  readonly pending = computed(() => this.state() === 'loading');
  /** The control stays while it has something to say: comments, a round on its way, or a failed read to retry. */
  readonly shown = computed(() => this.total() > 0 || this.pending() || this.state() === 'error');
  /** The menu names the rounds: the page knows two, or one page holds comments of both. */
  readonly byRound = computed(() => this.otherRound() !== null || this.groups().length > 1);

  /** What the menu says when the other round is missing from it; '' otherwise. */
  readonly notice = computed(() => {
    const round = this.otherRound();
    const state = this.state();
    if (state === 'error') return `Round ${round} comments could not be loaded. Only the comments on this page are listed.`;
    if (state === 'unavailable') return `Round ${round} is not available to you. Only the comments on this page are listed.`;
    return '';
  });

  /** Reads the other round again after a failed read. */
  retry(): void {
    if (this.state() === 'error') this.fetched.reload();
  }
}
