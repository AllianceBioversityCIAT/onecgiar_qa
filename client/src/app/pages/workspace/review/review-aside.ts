import { Component, computed, input, model, output } from '@angular/core';
import { QaButtonImports, QaSelect, QaSelectOption, QaTooltipImports } from '../../../ui';
import { ReviewCodeInfo } from './review-code-info';
import { ResultHeaderVm, SectionNavVm } from './review-model';

/**
 * Left column: result code card, section navigation, progress, AI flags, guidance. Collapses to a rail; on the
 * review page that collapse is the focus control, which also collapses the main menu (`WorkspaceLayout`, FR-8 AC2).
 */
@Component({
  selector: 'qa-review-aside',
  imports: [QaButtonImports, QaSelect, QaTooltipImports, ReviewCodeInfo],
  templateUrl: './review-aside.html',
  host: {
    class:
      'relative box-border flex flex-none flex-col overflow-x-hidden bg-(--surface) transition-[width] duration-150 ease-[cubic-bezier(.32,.72,0,1)]',
    '[class]': 'layoutClass()',
    role: 'complementary',
    'aria-label': 'Result sections',
  },
})
export class ReviewAside {
  readonly result = input.required<ResultHeaderVm>();
  readonly sections = input.required<readonly SectionNavVm[]>();
  /** Fields counted as done: the approved ones (the TPB and the PPU: the decided ones, see `verb`). */
  readonly approved = input(0);
  /** Fields handled in another way than approved ("1 with comments", Lead round 2: "2 escalated"); 0 = nothing is added. */
  readonly extra = input(0);
  readonly extraLabel = input('with comments');
  /** The word the count carries: "approved" for who approves, "resolved" for the judges, who do not (Santi, 15-Dec). */
  readonly verb = input<'approved' | 'resolved'>('approved');
  readonly total = input(0);
  readonly aiCount = input(0);
  /** Container narrower than 900px: the column stacks on top and cannot collapse. */
  readonly narrow = input(false);
  /** Collapsed to the 56px rail. */
  readonly rail = model(false);
  /**
   * F-067: the reader validates on this page, so each section's pending count stands out (amber); read only, as before.
   * The page announces each validation with its own count then, so the count here is not read out a second time.
   */
  readonly attention = input(false);

  /** Link to the written guidance of the cycle; none until a real one exists (the mockup's was a placeholder). */
  readonly guidance = input<{ readonly url: string; readonly label: string } | null>(null);

  readonly go = output<number>();
  readonly aiGo = output();

  protected readonly railOn = computed(() => this.rail() && !this.narrow());
  /** "Step 1 · Assessment" (the role's step of the timeline). */
  protected readonly stepText = computed(() => this.result().details.find((d) => d.label === 'Step')?.value ?? '');

  protected readonly layoutClass = computed(() => {
    if (this.narrow()) return '@container w-auto items-stretch gap-0.5 border-b border-(--border) px-6 py-4 max-sm:px-4 overflow-y-visible';
    if (this.railOn()) return 'w-14 items-center gap-1 overflow-y-auto border-r border-(--border) px-0 py-4';
    return 'w-[240px] items-stretch gap-0.5 overflow-y-auto border-r border-(--border) px-5 py-6';
  });

  /** Narrow layout: the sections as select options ("3. Evidence", "2 pending" under it), value = section index. */
  protected readonly sectionOptions = computed((): QaSelectOption[] =>
    this.sections().map((s, i) => ({ value: String(i), label: `${s.n}. ${s.name}`, description: s.open > 0 ? `${s.open} ${s.open === 1 ? 'field needs' : 'fields need'} review` : 'Complete' })),
  );
  protected readonly activeSection = computed(() => {
    const i = this.sections().findIndex((s) => s.active);
    return i < 0 ? null : String(i);
  });

  protected sectionTitle(s: SectionNavVm): string {
    return s.name + (s.open ? ' · ' + s.open + ' pending' : ' · complete');
  }

  /** R1-4 (Mariagiulia, 19-dic-2026): what the section's dot and count mean, in words (tooltip on hover and focus). */
  protected sectionTip(s: SectionNavVm): string {
    if (!s.open) return 'All fields in this section are reviewed.';
    return s.open === 1 ? '1 field in this section still needs your review.' : `${s.open} fields in this section still need your review.`;
  }
}
