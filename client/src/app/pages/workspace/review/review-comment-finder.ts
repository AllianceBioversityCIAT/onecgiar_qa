// F-051 by round (Yeck with Ángel, 11-Dec-2026): what the "All comments" menu lists (was "Previous assessor's comments").
import { Injectable, computed, inject, linkedSignal, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { catchError, map, of, startWith, switchMap } from 'rxjs';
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

/** The finder's own read of the other round, for the key it was asked with. */
type OtherRead =
  | { readonly key: string | undefined; readonly status: 'idle' | 'loading' }
  | { readonly key: string; readonly status: 'ready'; readonly view: AssessmentView }
  | { readonly key: string; readonly status: 'error'; readonly error: unknown };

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

  /** "Try again" asks the same key once more. */
  private readonly attempt = signal(0);
  private readonly request = computed(() => ({ key: this.fetchKey(), attempt: this.attempt() }));

  /**
   * The other round, read once per result; a new key (another result, the round now on screen) cancels a read still on
   * its way. Not a `resource`: a resource holds the app's stability (`PendingTasks`) until its first answer, and this read
   * only completes a menu, like the Round switch's own read (`ReviewStore.selectRound`, `firstValueFrom`), which holds
   * none. A slow round 1 must not keep the page "busy" for whatever waits on it.
   */
  private readonly fetched = toSignal(
    toObservable(this.request).pipe(
      switchMap(({ key }) => {
        if (key === undefined) return of<OtherRead>({ key, status: 'idle' });
        const [timeline, code, round] = key.split('|').map(Number);
        // The same call as the Round switch (`ReviewStore.selectRound`): round 1 by number, round 2 as the latest.
        return this.api.view(timeline, code, round === 1 ? 1 : undefined).pipe(
          map((view): OtherRead => ({ key, status: 'ready', view })),
          catchError((error: unknown) => of<OtherRead>({ key, status: 'error', error })),
          startWith<OtherRead>({ key, status: 'loading' }),
        );
      }),
    ),
    { initialValue: { key: undefined, status: 'idle' } as OtherRead },
  );

  /** The read for the key asked now; an answer for an older key never counts. */
  private readonly current = computed<OtherRead | null>(() => {
    const got = this.fetched();
    return got.key !== undefined && got.key === this.fetchKey() ? got : null;
  });

  private readonly otherView = computed<AssessmentView | null>(() => {
    const other = this.otherRound();
    if (other === null) return null;
    const known = this.seen().byRound[other];
    if (known) return known;
    const got = this.current();
    return got?.status === 'ready' && viewRound(got.view) === other ? got.view : null;
  });

  readonly state = computed<OtherRoundState>(() => {
    const other = this.otherRound();
    if (other === null) return 'none';
    if (this.seen().byRound[other]) return 'ready';
    // No read is asked (no result on the page yet): nothing is on its way, so no endless skeleton.
    if (this.fetchKey() === undefined) return 'none';
    const got = this.current();
    if (got?.status === 'error') {
      const status = toApiError(got.error).status;
      return status === 403 || status === 404 ? 'unavailable' : 'error';
    }
    if (got?.status === 'ready') return this.otherView() ? 'ready' : 'unavailable';
    // Asked and not answered yet (the key just changed, or the answer is on its way).
    return 'loading';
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
    if (this.state() === 'error') this.attempt.update((n) => n + 1);
  }
}
