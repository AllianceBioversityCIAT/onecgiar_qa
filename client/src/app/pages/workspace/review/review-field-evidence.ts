import { Component, booleanAttribute, computed, input } from '@angular/core';
import type { EvidenceLink, TagEvidenceItem } from '../../../core/domain/tag-evidence';
import { textLinks } from '../../../core/domain/text-links';

/**
 * One evidence address, always read whole: it wraps at any character when it is long, never cut with an ellipsis (a
 * handle's end is what tells two evidences apart; visual review at 390 px, 14-dic-2026). A value that is one http(s)
 * address is one anchor that opens in a new tab, with the address in its `title` (the domain decides, `evidenceLinkOf`);
 * any other value (two addresses, an address inside text) is cut by `textLinks` into one anchor per http(s) address and
 * plain text, so `javascript:…`, `www.…` and plain words stay text.
 */
@Component({
  selector: 'qa-review-evidence-link',
  host: { class: 'inline-flex max-w-full min-w-0' },
  template: `
    @let l = link();
    @if (l.href; as href) {
      <a [href]="href" [attr.title]="href" target="_blank" rel="noopener noreferrer" class="min-w-0 wrap-anywhere text-(--accent) underline underline-offset-2 hover:text-(--text) focus-visible:shadow-(--focus-ring) focus-visible:outline-none">{{ l.label }}<span class="sr-only"> (opens in a new tab)</span></a>
    } @else {
      <!-- Not one address (two of them, or one inside text): one anchor per http(s) address, the rest as text. One line
           on purpose: the template's own line breaks would read as spaces the value does not hold ("…/185065 , page 4"). -->
      <span class="min-w-0 wrap-anywhere">@for (p of parts(); track $index) {@if (p.href) {<a [href]="p.href" [attr.title]="p.href" target="_blank" rel="noopener noreferrer" class="text-(--accent) underline underline-offset-2 hover:text-(--text) focus-visible:shadow-(--focus-ring) focus-visible:outline-none">{{ p.text }}<span class="sr-only"> (opens in a new tab)</span></a>} @else {<span>{{ p.text }}</span>}}</span>
    }
  `,
})
export class ReviewEvidenceLink {
  readonly link = input.required<EvidenceLink>();
  protected readonly parts = computed(() => textLinks(this.link().label));
}

/**
 * The evidence Reporting keeps for one field, under that field: the evidence of a Principal Impact Area tag (F-028),
 * of a readiness or use level, and of an Innovation Use result's user numbers. One block for every field that has its
 * own evidence, so they all read the same.
 * With no item it says so in one line (`missing`): amber when Reporting asks for that evidence (`warn`), quiet otherwise.
 */
@Component({
  selector: 'qa-review-field-evidence',
  imports: [ReviewEvidenceLink],
  host: { class: 'block min-w-0' },
  template: `
    @if (items().length) {
      <div [attr.data-testid]="testId()" class="box-border flex w-full min-w-0 flex-col gap-1.5 rounded-lg border border-(--border) bg-(--surface) px-3 py-2.5">
        <span class="text-(length:--fs-12) font-medium text-(--text-muted)">{{ title() }}</span>
        <ul class="m-0 flex list-none flex-col gap-1.5 p-0">
          @for (item of items(); track $index) {
            <li class="min-w-0 text-(length:--fs-13) leading-[1.5] text-pretty wrap-anywhere text-(--text-2)">
              <span class="flex min-w-0 items-baseline gap-1">
                <qa-review-evidence-link [link]="item" />
                @if (item.isPrivate) {
                  <span class="flex-none text-(--text-3)">(Private)</span>
                }
              </span>
              @if (item.also; as also) {
                <span class="flex min-w-0"><qa-review-evidence-link [link]="also" /></span>
              }
              @if (item.where) {
                <span class="block text-(--text-3)">Where to find it: {{ item.where }}</span>
              }
            </li>
          }
        </ul>
      </div>
    } @else if (missing()) {
      <p
        [attr.data-testid]="testId() + '-missing'"
        role="note"
        class="m-0 box-border w-full text-(length:--fs-13) leading-[1.5] text-pretty"
        [class]="warn() ? 'rounded-lg bg-(--st-editing-bg) px-3 py-2 text-(--st-editing-fg)' : 'text-(--text-3)'"
      >{{ missing() }}</p>
    }
  `,
})
export class ReviewFieldEvidence {
  readonly items = input.required<readonly TagEvidenceItem[]>();
  /** The heading of the list ("Evidence for this tag"). */
  readonly title = input.required<string>();
  /** The one line shown when there is no item; '' = nothing. */
  readonly missing = input('');
  /** The missing line is a notice (amber): Reporting asks for this evidence. Off = one quiet line. */
  readonly warn = input(false, { transform: booleanAttribute });
  /** The name the block answers to in the specs and the captures (`<testId>` and `<testId>-missing`). */
  readonly testId = input.required<string>();
}
