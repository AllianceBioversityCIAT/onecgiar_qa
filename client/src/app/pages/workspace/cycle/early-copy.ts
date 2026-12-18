import { EarlyReadiness } from '../../../core/api/loads.models';
import { STEP_TWO_ERROR, StepTwoMoveCounts, StepTwoReadiness } from '../../../core/api/step-two-moves.models';
import { ApiError, CLIENT_ERROR } from '../../../core/http/api-envelope';
import { earlyReasonText } from './load.copy';

/**
 * @akili-spec changes/move-ahead-early-step-two (front contract § 1, § 2 errors, § 4 warning)
 * The two early moves of the Cycle view share one strip and one drawer; this is what each says.
 * `step-three`: step 2 → 3, programs → Lead assessors (`changes/move-ahead-early`).
 * `step-two`: step 1 → 2, assessors → programs.
 * `catch-up`: the existing-only move while the Lead step is in progress (`changes/round-two-move-existing-only`).
 */
export type EarlyKind = 'step-three' | 'step-two' | 'catch-up';

/** A piece of a hero note: `strong` is today's semibold emphasis, `figure` adds tabular figures (the "other N" count). */
export interface HeroNotePart {
  readonly text: string;
  readonly strong?: boolean;
  readonly figure?: boolean;
}

export interface EarlyCopy {
  /** Step the results leave, and the one they enter. */
  readonly from: number;
  readonly to: number;
  /** Drawer title. */
  readonly title: string;
  /** Strip button. */
  readonly action: string;
  /** Hero: "N results <willMove> QA round ...". */
  readonly willMove: string;
  /** The two lines under the hero figure; `rest` is the already formatted count of results that stay. */
  heroNotes(rest: string): readonly (readonly HeroNotePart[])[];
  /** Title of the "how it works" block. */
  readonly howTitle: string;
  /** Primary button: "Move 3 results"; with nothing chosen (`0`) the bare label. */
  submit(count: number): string;
  /** Confirm button. */
  readonly yes: string;
  /** Toast after an accepted move; `null` when the mover words it itself (step 1 → 2). */
  readonly movedToast: string | null;
  readonly subtitle: string;
  /** What the results a move takes are: "N resubmitted" / "N assessed". */
  readonly back: string;
  /** What the results that hold a group are: "N not resubmitted" / "N not assessed". */
  readonly waiting: string;
  /** Title of the list of waiting result codes; only the round-2 catch-up shows it (RCC-R-3). */
  readonly waitingListTitle?: string;
  /** Under "Move by", for the program and result type lists. */
  readonly groupHint: string;
  /** Under "Move by", for the program x type matrix. */
  readonly cellHint: string;
  /** Caption of the program x type matrix (screen readers). */
  readonly matrixCaption: string;
  /** Hero with nothing chosen. */
  readonly pickHint: string;
  /** Strip: no group can move yet. */
  readonly noneReady: string;
  /** "How moving ahead works". */
  readonly how: readonly string[];
  /** The question before the move (it cannot be undone). */
  confirm(count: number): string;
}

const plural = (n: number, one: string, many: string): string => (n === 1 ? one : many);

/** Today's primary button of the early moves: "Move 3 results"; the bare label with nothing chosen. */
const moveLabel = (n: number): string => (n ? `Move ${n.toLocaleString('en-US')} ${plural(n, 'result', 'results')}` : 'Move results');

export const EARLY_COPY: Readonly<Record<EarlyKind, EarlyCopy>> = {
  'step-three': {
    from: 2,
    to: 3,
    title: 'Move results ahead early',
    action: 'Move ahead early',
    willMove: 'will move to',
    heroNotes: (rest) => [
      [{ text: 'Lead assessors can review them ' }, { text: 'from today', strong: true }, { text: ', before their step opens.' }],
      [
        { text: 'Programs can no longer respond on these results. The other ' },
        { text: rest, strong: true, figure: true },
        { text: ' stay in step 2 with their dates.' },
      ],
    ],
    howTitle: 'How moving ahead works',
    submit: (n) => moveLabel(n),
    yes: 'Yes, move results',
    movedToast: 'Results are moving to step 3. Lead assessors can review them as they arrive.',
    subtitle:
      'Sends groups whose results were all resubmitted in the Reporting Tool to the Lead assessors now, without waiting for the step to open. The rest keep their dates.',
    back: 'resubmitted',
    waiting: 'not resubmitted',
    groupHint: 'A group is ready when every one of its results was resubmitted in the Reporting Tool.',
    cellHint: 'Each cell is one program and one result type: resubmitted of all its results. A dashed cell still has results not resubmitted.',
    matrixCaption: 'Resubmitted results by science program and result type',
    pickHint: 'Pick a ready group above. Only groups whose results were all resubmitted can move.',
    noneReady: 'No group is fully resubmitted yet',
    how: [
      'Only a group whose results were all resubmitted in the Reporting Tool (or carried to the Lead) can move.',
      'Moved results enter QA round 2 for the Lead assessors, as the step 3 load does, with the same rules.',
      'The step dates do not change. Everything not moved goes on as planned.',
      'A move cannot be undone.',
    ],
    confirm: (n) => `Move ${n.toLocaleString('en-US')} ${plural(n, 'result', 'results')} to step 3 now? Programs can no longer respond on them. This cannot be undone.`,
  },
  'step-two': {
    from: 1,
    to: 2,
    title: 'Move results ahead early',
    action: 'Move ahead early',
    willMove: 'will move to',
    heroNotes: (rest) => [
      [{ text: 'Their science program can respond ' }, { text: 'from today', strong: true }, { text: ', before step 2 opens.' }],
      [
        { text: 'Assessors can no longer work on these results. The other ' },
        { text: rest, strong: true, figure: true },
        { text: ' stay in step 1 until it closes.' },
      ],
    ],
    howTitle: 'How moving ahead works',
    submit: (n) => moveLabel(n),
    yes: 'Yes, move results',
    movedToast: null,
    subtitle:
      'Sends groups whose results were all assessed to their science program now, without waiting for step 1 to close. The rest stay with the assessors until the step closes.',
    back: 'assessed',
    waiting: 'not assessed',
    groupHint: 'A group is ready when every one of its results was assessed: each assessor who wrote on it gave Finish, and nothing changed after.',
    cellHint: 'Each cell is one program and one result type: assessed of all its results. A dashed cell still has results not assessed, or that would not finish.',
    matrixCaption: 'Assessed results by science program and result type',
    pickHint: 'Pick a ready group above. Only groups whose results were all assessed can move.',
    noneReady: 'No group is fully assessed yet',
    how: [
      'Only a group whose results were all assessed can move: every assessor who wrote on a result gave Finish, and nothing changed after it.',
      'A result that would not finish (fields nobody reviewed and no comment) holds its group until an assessor reviews it.',
      'Moved results end round 1 as the step 1 close would end them: returned to the program when they have a comment, quality assessed when they do not.',
      'The step dates do not change. Everything not moved stays in step 1 until it closes.',
      'A move cannot be undone.',
    ],
    // Front contract § 4, word for word (singular adapted for one result).
    confirm: (n) =>
      n === 1
        ? 'This 1 result closes for the assessors and is sent to the program. This cannot be undone.'
        : `These ${n.toLocaleString('en-US')} results close for the assessors and are sent to the program. This cannot be undone.`,
  },
  'catch-up': {
    from: 2,
    to: 3,
    title: 'Bring results into round 2',
    action: 'Bring into round 2',
    willMove: 'will enter',
    heroNotes: (rest) => [
      [{ text: 'Lead assessors can review them ' }, { text: 'now', strong: true }, { text: '.' }],
      [{ text: 'The other ' }, { text: rest, strong: true, figure: true }, { text: ' stay in round 1 with their current status.' }],
    ],
    howTitle: 'How bringing results into round 2 works',
    submit: (n) => (n ? `Bring ${n.toLocaleString('en-US')} ${plural(n, 'result', 'results')} into round 2` : 'Bring results into round 2'),
    yes: 'Yes, bring results',
    movedToast: 'Results are entering round 2. Lead assessors can review them as they arrive.',
    subtitle:
      "Sends this timeline's results that were resubmitted in the Reporting Tool, or carried to the Lead, into QA round 2 now. No new result is loaded.",
    back: 'resubmitted',
    waiting: 'not resubmitted',
    // Neutral on purpose: `waiting` also counts results that are not listed, listed twice or held elsewhere.
    waitingListTitle: 'Not back yet',
    groupHint: 'A group is ready when at least one of its results was resubmitted or carried. Only those move; the rest stay out.',
    cellHint:
      'Each cell is one program and one result type. Only its resubmitted and carried results move; a dashed cell has nothing to move yet.',
    matrixCaption: 'Resubmitted results by science program and result type',
    pickHint: 'Pick a ready group above. Its resubmitted and carried results move; the rest stay out.',
    noneReady: 'No group has resubmitted results yet',
    how: [
      'Only results already in this timeline move: resubmitted in the Reporting Tool, or carried to the Lead. No new result is loaded.',
      'Results not resubmitted stay out and keep their status.',
      'Moved results enter QA round 2 for the Lead assessors, with the same rules as the step 3 load.',
      'A move cannot be undone.',
    ],
    confirm: (n) =>
      `Bring ${n.toLocaleString('en-US')} ${plural(n, 'result', 'results')} into round 2 for the Lead assessors? Results not resubmitted stay out. This cannot be undone.`,
  },
};

// ── Step 1 → 2: why it cannot start, and why a move was refused ───────────────────────────────────────

/** Why a move to step 2 cannot start now (`available: false`), in plain words. An unknown reason gets the general line. */
export function stepTwoReasonText(reason: string | undefined): string {
  switch (reason) {
    case 'STEP_NOT_ASSESSORS':
      return 'Results can move to step 2 early only while step 1 is in progress.';
    case 'NO_PROGRAMS_STEP':
      return 'This timeline has no programs step, so results cannot move early.';
    case 'WINDOW_CLOSED':
      return 'The last step of this timeline has closed, so results can no longer move.';
    case 'CYCLE_CLOSED':
      return 'This cycle is closed, so no results can move.';
    default:
      return 'Results cannot move early right now.';
  }
}

/** Why the early move of `kind` cannot start now, from its readiness answer. */
export function unavailableText(kind: EarlyKind, readiness: EarlyReadiness | StepTwoReadiness): string {
  if (kind === 'step-two') return stepTwoReasonText(readiness.reason);
  const r = readiness as EarlyReadiness;
  return earlyReasonText(r.reason, r.roundOneOpen, kind);
}

/** Step 2 → 3 while step 1 is in force: nothing moved to step 2 early can go on yet (shown instead of "only while the programs step is in progress"). */
export const CHAIN_NOT_READY = 'No group moved to step 2 early is fully resubmitted yet. Results can go on to step 3 once their program resubmits them.';

const GENERIC_MESSAGE = 'Something went wrong on our side. Please try again in a moment.';

/** The matrix could not be read. Only auth and a missing timeline fail here (no Reporting read, so no outage of it). */
export const STEP_TWO_READ_FAILED = 'We could not check which groups are ready. Try again in a moment.';

/**
 * Why a move to step 2 was refused. Every code has its own words: a replayed refusal (`Idempotency-Replayed`) may come
 * with the code only, no message and no `cells`.
 */
export function stepTwoMoveErrorMessage(error: ApiError): string {
  switch (error.code) {
    case STEP_TWO_ERROR.CELLS_NOT_READY:
      return 'Some chosen groups are no longer ready: a result is not assessed any more, or nothing is left to move. The groups were refreshed: review them and try again.';
    case 'ASSESSMENT_FINISHED':
      return 'A result of the chosen groups was closed meanwhile. The groups were refreshed: review them and try again.';
    case STEP_TWO_ERROR.STEP_NOT_ASSESSORS:
      return stepTwoReasonText('STEP_NOT_ASSESSORS');
    case STEP_TWO_ERROR.NO_PROGRAMS_STEP:
      return stepTwoReasonText('NO_PROGRAMS_STEP');
    case STEP_TWO_ERROR.WINDOW_CLOSED:
      return stepTwoReasonText('WINDOW_CLOSED');
    case STEP_TWO_ERROR.CYCLES_CLOSED:
      return stepTwoReasonText('CYCLE_CLOSED');
    case STEP_TWO_ERROR.TIMELINES_NOT_FOUND:
      return 'This timeline no longer exists. The list was reloaded.';
    case STEP_TWO_ERROR.IDEMPOTENCY_IN_PROGRESS:
      return 'The move is still being processed. Wait a moment, then try again.';
    case STEP_TWO_ERROR.IDEMPOTENCY_KEY_REUSED:
      return 'The move could not be sent as it was. Try again.';
    case CLIENT_ERROR.NETWORK:
      return 'We could not reach the QA service. Check your connection and try again: nothing is moved twice.';
    case 'VALIDATION_FAILED':
    case 'MALFORMED_JSON':
      return GENERIC_MESSAGE;
    default:
      return error.status >= 500 ? GENERIC_MESSAGE : error.message || GENERIC_MESSAGE;
  }
}

/**
 * A retry with the same key was refused and the history could not be read: the first try may have gone through
 * (front contract § 2, "Same key after a crash"). Never claim either way.
 */
export const STEP_TWO_UNCONFIRMED =
  'We could not confirm whether the move went through. The groups were refreshed: check what shows as moved before trying again.';

/** What a finished move did: the real number moved is `returned + qualityAssessed` (front contract § 2). */
export function stepTwoMovedMessage(counts: StepTwoMoveCounts): string {
  const n = counts.returned + counts.qualityAssessed;
  const head = `${n.toLocaleString('en-US')} ${plural(n, 'result', 'results')} moved to step 2`;
  const parts = [
    counts.returned ? `${counts.returned.toLocaleString('en-US')} returned to the program` : '',
    counts.qualityAssessed ? `${counts.qualityAssessed.toLocaleString('en-US')} quality assessed` : '',
  ].filter(Boolean);
  return parts.length ? `${head}: ${parts.join(', ')}.` : `${head}.`;
}
