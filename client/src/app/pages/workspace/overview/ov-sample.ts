import { Component, InjectionToken } from '@angular/core';
import { QaTooltip } from '../../../ui';

/**
 * Whether the Overview paints the blocks no endpoint answers yet, with the prototype's figures and the "Sample" tag.
 * Off since 2026-12-01 (Yeck and Santi): production opened for the QA Lead and example figures next to the real
 * ones mislead. Turn a block back on by connecting it to its endpoint, not by flipping this.
 */
export const OVERVIEW_SAMPLE_BLOCKS = new InjectionToken<boolean>('OVERVIEW_SAMPLE_BLOCKS', { factory: () => false });

/**
 * Wraps an Overview block that still shows the design prototype's figures (no API answers it yet) and marks it with a
 * small "Sample" tag; hover or focus tells why (Yeck, 30-nov-2026). The blocks with real data have no tag.
 */
@Component({
  selector: 'qa-ov-sample',
  imports: [QaTooltip],
  host: { class: 'relative flex flex-col *:flex-1', 'data-testid': 'overview-sample-block' },
  template: `
    <span
      tabindex="0"
      role="note"
      aria-label="Sample data: these figures are examples from the design prototype, not real QA data."
      qaTooltip="Sample data: these figures are examples from the design prototype. This block does not read QA data yet."
      qaTooltipPosition="bottom"
      class="absolute -top-2.5 right-4 z-10 flex-none! inline-flex h-5 cursor-help items-center gap-1 rounded-full border border-warning-ink/30 bg-warning-soft px-2 text-(length:--fs-11) font-semibold tracking-[0.02em] text-warning-ink uppercase outline-none focus-visible:shadow-(--focus-ring)"
    >
      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 7.5v.5" /></svg>
      Sample
    </span>
    <ng-content />
  `,
})
export class OvSample {}
