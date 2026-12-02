// @akili-spec changes/review-open-in-reporting
import { describe, expect, it } from 'vitest';
import { reportingUrlFor } from './reporting-link.js';

describe('reportingUrlFor', () => {
  it('substitutes the result code into the template', () => {
    expect(
      reportingUrlFor(
        'https://reporting.example.org/result/{resultCode}/general-information',
        4021,
      ),
    ).toBe('https://reporting.example.org/result/4021/general-information');
  });

  it('substitutes every occurrence of the placeholder', () => {
    expect(
      reportingUrlFor('https://r.example.org/{resultCode}?x={resultCode}', 7),
    ).toBe('https://r.example.org/7?x=7');
  });

  it('returns null when no template is configured', () => {
    expect(reportingUrlFor(undefined, 4021)).toBeNull();
  });
});
