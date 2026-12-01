import { Injectable, Signal } from '@angular/core';
import { AbstractControl, FormGroupDirective, NgForm } from '@angular/forms';
import { ErrorStateMatcher } from '@spartan-ng/brain/forms';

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

/**
 * spartan's red field border (`data-matches-spartan-invalid`, from `hlmInput` and the other controls) follows the same
 * rule as the message: a field the user changed and left. spartan's default paints it on touch alone, so tabbing
 * through an empty drawer outlined every field in red with no message (UX-6). After a save attempt each form paints its
 * own `data-error`; a template-driven form that was submitted still shows its errors.
 */
@Injectable()
export class QaErrorStateMatcher implements ErrorStateMatcher {
  isInvalid(control: AbstractControl | null, form: FormGroupDirective | NgForm | null): boolean {
    if (!control?.invalid) return false;
    return (control.dirty && control.touched) || (form instanceof NgForm && form.submitted);
  }
}
