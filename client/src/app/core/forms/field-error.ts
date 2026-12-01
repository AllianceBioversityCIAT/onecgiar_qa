import { Signal } from '@angular/core';

/** The part of a signal-forms `FieldState` that decides when its error may show. */
interface InteractionState {
  readonly dirty: Signal<boolean>;
  readonly touched: Signal<boolean>;
}

/**
 * When a field may show its validation error: after a save was tried, or once the user changed the
 * field and left it. Tabbing through an empty field (touched, never changed) shows nothing, so a
 * drawer does not open in red just because the user moved through it (QA run 3-nov, UX-6).
 */
export function errorVisible(state: InteractionState, tried: boolean): boolean {
  return tried || (state.dirty() && state.touched());
}
