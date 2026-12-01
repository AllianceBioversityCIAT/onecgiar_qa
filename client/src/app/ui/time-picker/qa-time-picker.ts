import { DOCUMENT } from '@angular/common';
import { Component, ElementRef, Injector, afterNextRender, computed, contentChild, inject, input, linkedSignal, output, signal } from '@angular/core';
import { provideBrnPopoverConfig, provideBrnPopoverDefaultOptions } from '@spartan-ng/brain/popover';
import { parseTime } from '../../core/domain/rome-date';
import { QaPopover, QaPopoverImports } from '../popover/qa-popover';
import { QaTimeMask } from '../time-mask/qa-time-mask';

type Part = 'hour' | 'minute';
interface Time {
  readonly hour: number;
  readonly minute: number;
}

const HOURS: readonly number[] = Array.from({ length: 24 }, (_, h) => h);
/** Minutes offered in the list: every 5. Any other minute can still be typed. */
const STEP_MINUTES: readonly number[] = Array.from({ length: 12 }, (_, k) => k * 5);
const pad = (n: number) => String(n).padStart(2, '0');

let nextId = 0;

/**
 * 24-hour time field with a clock button: wraps the field's `<input qaTimeMask>` (which keeps its `[formField]`,
 * `(blur)` and error state) and adds, inside it on the right, a button that opens two scrolling lists, hours 00–23
 * and minutes every 5 (plus the current minute when it is not one of them, e.g. 23:59). Same contract as
 * `qa-date-picker`: reads `value`, emits the picked time as `HH:mm` in `valueChange`.
 *
 * Picking an hour updates the time and moves to the minutes; picking a minute updates it and closes. Escape and a
 * click outside close without a change. Focus then goes back to the field.
 */
@Component({
  selector: 'qa-time-picker',
  imports: [QaPopoverImports],
  providers: [provideBrnPopoverConfig({ align: 'end', sideOffset: 6 }), provideBrnPopoverDefaultOptions({ role: 'dialog' })],
  host: { class: 'relative flex min-w-0 flex-none' },
  template: `
    <ng-content />
    <div qaPopover #pop="qaPopover" (stateChanged)="onState($event)" (closed)="returnFocus()" class="absolute top-1/2 right-1 flex -translate-y-1/2">
      <button
        brnPopoverTrigger
        type="button"
        data-testid="qa-time-picker-trigger"
        [disabled]="disabled()"
        [attr.aria-label]="label() + ', choose'"
        class="flex size-7 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent p-0 text-(--text-3) outline-none hover:bg-(--surface-3) hover:text-(--accent) focus-visible:shadow-(--focus-ring) disabled:cursor-default disabled:opacity-50 aria-expanded:bg-(--tint) aria-expanded:text-(--accent)"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
      </button>
      <ng-template brnPopoverContent>
        <div [attr.aria-label]="label()" data-testid="qa-time-picker-panel" class="qa-tokens box-border flex w-44 max-w-[calc(100vw-32px)] gap-2 rounded-xl border border-(--border-raised) bg-(--surface-raised) p-2 shadow-(--shadow-pop) animate-in fade-in-0 zoom-in-95 duration-100">
          @for (col of columns(); track col.part) {
            <div class="flex min-w-0 flex-1 flex-col gap-1">
              <span [id]="id + '-' + col.part + '-title'" class="px-1 text-center text-(length:--fs-11) font-semibold text-(--text-3)">{{ col.title }}</span>
              <ul
                role="listbox"
                tabindex="0"
                [id]="id + '-' + col.part"
                [attr.data-testid]="'qa-time-picker-' + col.part + 's'"
                [attr.aria-labelledby]="id + '-' + col.part + '-title'"
                [attr.aria-activedescendant]="id + '-' + col.part + '-' + active()[col.part]"
                (keydown)="onKey($event, col.part, col.values, pop)"
                (click)="onClick($event, col.part, pop)"
                class="group relative m-0 flex max-h-[min(15rem,45vh)] list-none flex-col gap-0.5 overflow-y-auto overscroll-contain rounded-lg p-1 outline-none"
              >
                @for (v of col.values; track v) {
                  <li
                    role="option"
                    [id]="id + '-' + col.part + '-' + v"
                    [attr.aria-selected]="v === col.selected"
                    [attr.data-value]="v"
                    [attr.data-active]="v === active()[col.part] || null"
                    class="flex min-h-10 flex-none cursor-pointer items-center justify-center rounded-lg font-(family-name:--qa-mono) text-(length:--fs-13) text-(--text-2) tabular-nums hover:bg-(--surface-3) aria-selected:bg-(--primary) aria-selected:font-semibold aria-selected:text-(--surface) aria-selected:hover:bg-(--accent) group-focus-visible:data-active:shadow-(--focus-ring) sm:pointer-fine:min-h-8"
                  >{{ pad(v) }}</li>
                }
              </ul>
            </div>
          }
        </div>
      </ng-template>
    </div>
  `,
})
export class QaTimePicker {
  /** Current text of the field ("09:30"; while typing it can be partial). */
  readonly value = input('');
  /** Accessible name of the field, e.g. "Step 1 opening time, 24-hour, Rome": names the button and the panel. */
  readonly label = input('Time');
  readonly disabled = input(false);
  /** The picked time, `HH:mm`. */
  readonly valueChange = output<string>();

  private readonly doc = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly field = contentChild(QaTimeMask, { read: ElementRef<HTMLInputElement> });

  protected readonly id = `qa-time-picker-${++nextId}`;
  protected readonly pad = pad;

  private readonly current = computed((): Time | null => {
    const t = parseTime(this.value());
    return t ? { hour: Number(t.slice(0, 2)), minute: Number(t.slice(3)) } : null;
  });
  /** The value, updated right away on a pick (the parent's echo arrives on the next render). */
  private readonly time = linkedSignal(() => this.current());
  /** Option the arrow keys are on, per list. */
  protected readonly active = signal<Record<Part, number>>({ hour: 0, minute: 0 });

  protected readonly columns = computed(() => {
    const t = this.time();
    const minute = t?.minute;
    const minutes = minute === undefined || STEP_MINUTES.includes(minute) ? STEP_MINUTES : [...STEP_MINUTES, minute].sort((a, b) => a - b);
    return [
      { part: 'hour' as const, title: 'Hour', values: HOURS, selected: t?.hour },
      { part: 'minute' as const, title: 'Minute', values: minutes, selected: minute },
    ];
  });

  /** On open: the lists start on the current time, scrolled into view. */
  protected onState(state: 'open' | 'closed'): void {
    if (state !== 'open') return;
    const t = this.time();
    this.active.set({ hour: t?.hour ?? 0, minute: t?.minute ?? 0 });
    afterNextRender(() => (['hour', 'minute'] as const).forEach((part) => this.reveal(part, true)), { injector: this.injector });
  }

  protected pick(part: Part, v: number, pop: QaPopover): void {
    const next = { ...(this.time() ?? { hour: 0, minute: 0 }), [part]: v };
    this.time.set(next);
    this.active.update((a) => ({ ...a, [part]: v }));
    this.valueChange.emit(`${pad(next.hour)}:${pad(next.minute)}`);
    if (part === 'minute') pop.close();
    else this.doc.getElementById(`${this.id}-minute`)?.focus();
  }

  /** A click on an option (handled on the list, which owns the focus and the keys). */
  protected onClick(event: MouseEvent, part: Part, pop: QaPopover): void {
    const option = (event.target as Element | null)?.closest<HTMLElement>('[role="option"]');
    const v = option?.dataset['value'];
    if (v !== undefined) this.pick(part, Number(v), pop);
  }

  protected onKey(event: KeyboardEvent, part: Part, values: readonly number[], pop: QaPopover): void {
    const i = Math.max(0, values.indexOf(this.active()[part]));
    const to: Record<string, number> = { ArrowDown: Math.min(values.length - 1, i + 1), ArrowUp: Math.max(0, i - 1), Home: 0, End: values.length - 1 };
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      this.pick(part, values[i], pop);
      return;
    }
    if (!(event.key in to)) return;
    event.preventDefault();
    this.active.update((a) => ({ ...a, [part]: values[to[event.key]] }));
    this.reveal(part, false);
  }

  /** Back to the field after closing, unless the admin clicked into another field. */
  protected returnFocus(): void {
    const field = this.field()?.nativeElement;
    const now = this.doc.activeElement;
    if (field && !field.disabled && (!now || !now.isConnected || now === this.doc.body || this.host.contains(now))) field.focus();
  }

  /** Scrolls a list so its active option shows: centred on open, just enough while moving with the keys. */
  private reveal(part: Part, centre: boolean): void {
    const list = this.doc.getElementById(`${this.id}-${part}`);
    const option = this.doc.getElementById(`${this.id}-${part}-${this.active()[part]}`);
    if (!list || !option) return;
    const top = option.offsetTop;
    const bottom = top + option.offsetHeight;
    if (centre) list.scrollTop = top - (list.clientHeight - option.offsetHeight) / 2;
    else if (top < list.scrollTop) list.scrollTop = top;
    else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
  }
}
