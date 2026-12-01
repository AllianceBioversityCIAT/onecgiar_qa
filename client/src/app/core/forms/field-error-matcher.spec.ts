import { FormControl, Validators } from '@angular/forms';
import { ErrorStateMatcher } from '@spartan-ng/brain/forms';
import { appConfig } from '../../app.config';
import { QaErrorStateMatcher } from './field-error';

describe('QaErrorStateMatcher (red field border, UX-6)', () => {
  const matcher = new QaErrorStateMatcher();
  const empty = () => new FormControl('', Validators.required);

  it('a required field only tabbed through (touched, never changed) is not painted red', () => {
    const c = empty();
    c.markAsTouched();
    expect(matcher.isInvalid(c, null)).toBe(false);
  });

  it('a field changed to something invalid and left is painted red', () => {
    const c = empty();
    c.markAsDirty();
    c.markAsTouched();
    expect(matcher.isInvalid(c, null)).toBe(true);
  });

  it('a valid field is never red', () => {
    const c = new FormControl('Ana', Validators.required);
    c.markAsDirty();
    c.markAsTouched();
    expect(matcher.isInvalid(c, null)).toBe(false);
  });

  it('is the matcher of the whole app', () => {
    const provided = appConfig.providers.some(
      (p) => typeof p === 'object' && p !== null && 'provide' in p && p.provide === ErrorStateMatcher && 'useClass' in p && p.useClass === QaErrorStateMatcher,
    );
    expect(provided).toBe(true);
  });
});
