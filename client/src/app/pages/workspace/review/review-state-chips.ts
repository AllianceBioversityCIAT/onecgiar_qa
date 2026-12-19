import { Component, input } from '@angular/core';
import { QaTooltipImports } from '../../../ui';
import { StateChip } from './review-model';

/** R1-4 (Mariagiulia, 19-dic-2026): what the amber marks mean, on hover, keyboard focus and tap (qaTooltip). */
const TIPS = {
  attention: 'You still need to review this field before you can finish.',
  gap: 'Nobody reviewed this field in round 1. Review it now.',
} as const;

/**
 * Field review state ("Approved", "Commented 1", "Answered", "Highlighted", the TPB decision, "Changes done", "Not reviewed").
 * Each tag kind has its own tint (qa-tag, styles.css; Yeck 2026-11-30, F-008): states are filled, field properties
 * (Core, View only, Context) are outlined, so state and property never mix. The dot is a real aria-hidden element (the
 * meaning is in the text, not in colour alone; review-view.spec FR-9) and takes the tag's tint through --qa-dot.
 * Large text (skill letra-grande): .qa-tag is nowrap, so every state tag here turns wrapping back on; a long label
 * ("Changed in Reporting Tool on 03 Dec 2026", P2-3917) breaks onto lines inside its row instead of running off a
 * 390 px phone at 200%. At normal size a tag that fits stays on one line, same as before (ui/large-text.spec).
 * F-067: for the reader who still has to review the field, "Not validated" is amber with a warning icon (`attention`);
 * read only it stays grey. A mark that has just turned "Validated" lands with the kit's entrance (`landed`).
 */
@Component({
  selector: 'qa-review-state-chips',
  imports: [QaTooltipImports],
  host: { class: 'contents' },
  template: `
    @for (chip of states(); track chip.kind) {
      @switch (chip.kind) {
        @case ('not') {
          @if (attention()) {
            <!-- F-067: still the reader's to review: the same mark and name, in amber with a warning icon (never colour alone). -->
            <span data-attention="true" tabindex="0" [qaTooltip]="tips.attention" class="qa-tag qa-tag--warn gap-1 px-2 py-0.5 font-semibold whitespace-normal wrap-anywhere focus-visible:shadow-(--focus-ring) focus-visible:outline-none"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" class="flex-none" aria-hidden="true"><path d="M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 8v4M12 16h.01" /></svg>{{ chip.label }}</span>
          } @else {
            <span class="qa-tag qa-tag--neutral px-2 py-0.5 whitespace-normal wrap-anywhere"><span aria-hidden="true" class="size-1.5 flex-none rounded-full bg-(--qa-dot)"></span>{{ chip.label }}</span>
          }
        }
        @case ('ok') { <span class="qa-tag qa-tag--ok px-2 py-0.5 whitespace-normal wrap-anywhere" [class.qa-reveal]="landed()"><span aria-hidden="true" class="size-1.5 flex-none rounded-full bg-(--qa-dot)"></span>{{ chip.label }}</span> }
        @case ('com') {
          <span class="qa-tag qa-tag--warn px-2 py-0.5 whitespace-normal wrap-anywhere"><span aria-hidden="true" class="size-1.5 flex-none rounded-full bg-(--qa-dot)"></span>{{ chip.label }}<span class="tabular-nums">{{ chip.count }}</span></span>
        }
        @case ('ans') { <span class="qa-tag px-2 py-0.5 whitespace-normal wrap-anywhere" [class]="chip.label === rejectedByProgram ? 'qa-tag--danger' : 'qa-tag--info'"><span aria-hidden="true" class="size-1.5 flex-none rounded-full bg-(--qa-dot)"></span>{{ chip.label }}</span> }
        @case ('hl') { <span class="qa-tag qa-tag--danger px-2 py-0.5 whitespace-normal wrap-anywhere"><span aria-hidden="true" class="size-1.5 flex-none rounded-full bg-(--qa-dot)"></span>{{ chip.label }}</span> }
        @case ('agreed') { <span class="qa-tag qa-tag--indigo px-2 py-0.5 whitespace-normal wrap-anywhere"><span aria-hidden="true" class="size-1.5 flex-none rounded-full bg-(--qa-dot)"></span>{{ chip.label }}</span> }
        @case ('changes') { <span class="qa-tag qa-tag--cyan px-2 py-0.5 whitespace-normal wrap-anywhere"><span aria-hidden="true" class="size-1.5 flex-none rounded-full bg-(--qa-dot)"></span>{{ chip.label }}</span> }
        @case ('gap') { <span tabindex="0" [qaTooltip]="tips.gap" class="qa-tag qa-tag--warn px-2 py-0.5 whitespace-normal wrap-anywhere focus-visible:shadow-(--focus-ring) focus-visible:outline-none"><span aria-hidden="true" class="size-1.5 flex-none rounded-full bg-(--qa-dot)"></span>{{ chip.label }}</span> }
        @case ('done') { <span class="qa-tag qa-tag--ok px-2 py-0.5 whitespace-normal wrap-anywhere"><span aria-hidden="true" class="size-1.5 flex-none rounded-full bg-(--qa-dot)"></span>{{ chip.label }}</span> }
      }
    }
    @if (answeredDate()) {
      <span class="ml-auto text-(length:--fs-12) font-normal text-(--text-4)">Updated in the reporting tool · <span class="font-medium tabular-nums">{{ answeredDate() }}</span></span>
    }
  `,
})
export class ReviewStateChips {
  readonly states = input.required<readonly StateChip[]>();
  readonly answeredDate = input('');
  /** F-067: the reader still has to review the field: its "Not validated" mark is drawn in amber, with a warning icon. */
  readonly attention = input(false);
  /** F-067: the field has just been validated by the reader: the "Validated" mark lands with a short entrance. */
  readonly landed = input(false);
  /** The 'ans' state also carries "Rejected by program" (review-model.ts, programRejected): that one reads red. */
  protected readonly rejectedByProgram = 'Rejected by program';
  protected readonly tips = TIPS;
}
