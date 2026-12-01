// Fixed copy of the Fields view: the three states and the column help.
import type { FieldState } from './fields-config';

export interface FieldStateOption {
  readonly value: FieldState;
  readonly label: string;
}

export interface FieldHeadHelp {
  readonly label: string;
  readonly align: 'start' | 'center';
  readonly text?: string;
  readonly items?: readonly { readonly label: string; readonly text: string }[];
  readonly note?: string;
  /** The Core column: its title takes the gold and star of the Core tag (F-008). */
  readonly core?: true;
}

export const FIELD_STATES: readonly FieldStateOption[] = [
  { value: 'hidden', label: 'Hidden' },
  { value: 'view_only', label: 'View only' },
  { value: 'assessed', label: 'Assessed' },
];

export const FIELD_HEAD_HELP: readonly FieldHeadHelp[] = [
  {
    label: 'In QA',
    align: 'start',
    items: [
      { label: 'Hidden', text: 'The assessor does not see the field.' },
      { label: 'View only', text: 'The assessor sees it as context. No comments, no AI, not core.' },
      { label: 'Assessed', text: 'The assessor approves it or leaves a comment.' },
    ],
    note: 'Assessors can comment on any field that is assessed. They never comment on a view only field.',
  },
  {
    label: 'Core',
    align: 'center',
    core: true,
    text: 'Comments on core fields go up for a second review: first to the TPB, then to the PPU.',
  },
  {
    label: 'AI',
    align: 'center',
    // F-021: neutral on purpose. Since P2-3918 the AI worker does not read this flag (it suggests on every
    // Assessed field in its contract); say what the AI does only once the server reads the flag again.
    text: 'Marks the field as an AI input.',
  },
];

/**
 * ⓘ next to "Review & publish" (QA Lead, 1-dic-2026: why does it exist?). The last sentence follows the publish rule
 * the dialog states (F-005 + F-012): running timelines keep their version for results already in review.
 */
export const PUBLISH_HELP =
  "Your changes are saved as a draft. Assessors don't see them until you publish. Review & publish lists every change " +
  "so you can undo any before publishing. Timelines that haven't started use the new version. In running ones, results " +
  'nobody has started take it and Hidden / View only changes reach all; results already in review keep theirs.';

export const REQUIRED_HIDDEN_HELP =
  'This field is required in the reporting tool but not assessed in QA, so no assessor will check it.';

export const CONDITIONAL_HELP = 'Required in the reporting tool only in some cases.';

/** Why the Core switch is off: only an Assessed field can be core (23-nov demo). */
export const CORE_NEEDS_ASSESSED = 'Set the field to Assessed to mark it as core.';

/** Why the AI switch is off: only an Assessed field can be an AI input (server rule NOT_ASSESSED). */
export const AI_NEEDS_ASSESSED = 'Set the field to Assessed to mark it as an AI input.';
