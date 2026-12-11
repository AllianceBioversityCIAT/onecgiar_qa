import { DOCUMENT, NgTemplateOutlet } from '@angular/common';
import { Component, inject, input, output } from '@angular/core';
import { QaButtonImports, QaSegmented, QaSwitch, QaTooltipImports } from '../../../ui';
import { FieldRowVm, FieldState } from './fields-config';
import { AI_NEEDS_ASSESSED, CONDITIONAL_HELP, CORE_NEEDS_ASSESSED, FIELD_STATES, REQUIRED_HIDDEN_HELP } from './fields-copy';

/**
 * One field of the Fields matrix: name, In QA segmented, Core / AI switches and documentation ⓘ.
 * Wide: one grid row matching the column header. Compact (matrix under 900px): two lines.
 */
@Component({
  selector: 'qa-fields-row',
  templateUrl: './fields-row.html',
  imports: [NgTemplateOutlet, QaButtonImports, QaSegmented, QaSwitch, QaTooltipImports],
  host: { class: 'contents' },
})
export class FieldsRow {
  readonly row = input.required<FieldRowVm>();
  readonly compact = input(false);
  /** Position in the page's one-after-another entrance (`qa-reveal` in styles.css). */
  readonly reveal = input(0);
  /** Closed cycle: shows the configuration without letting it change. */
  readonly readOnly = input(false);

  readonly stateChange = output<FieldState>();
  readonly coreChange = output<boolean>();
  readonly aiChange = output<boolean>();
  /** "Reset to common" on a shared field with an exception (F-069). */
  readonly resetToCommon = output<void>();

  protected readonly states = FIELD_STATES;
  protected readonly requiredHiddenHelp = REQUIRED_HIDDEN_HELP;
  protected readonly conditionalHelp = CONDITIONAL_HELP;
  protected readonly coreHelp = CORE_NEEDS_ASSESSED;
  protected readonly aiHelp = AI_NEEDS_ASSESSED;

  private readonly document = inject(DOCUMENT);

  /**
   * Keyboard: the "Varies by type" tooltip cannot take focus (it would close), so while its list is
   * longer than it shows (large text on a phone) the arrow keys of its trigger scroll it.
   */
  protected scrollVaries(event: Event, direction: 1 | -1): void {
    const list = this.document.querySelector<HTMLElement>('[data-varies-list]');
    if (!list || list.scrollHeight <= list.clientHeight) return;
    event.preventDefault();
    list.scrollBy({ top: direction * 48 });
  }

  protected onState(value: string | null): void {
    const state = FIELD_STATES.find((s) => s.value === value)?.value;
    if (state) this.stateChange.emit(state);
  }
}
