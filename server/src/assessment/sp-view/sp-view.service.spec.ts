// @akili-spec changes/cycle-reporting-phase (FR-3)
import { describe, expect, it } from 'vitest';
import { SpViewService } from './sp-view.service.js';

const TEMPLATE =
  'https://reporting.example.org/result/{resultCode}/general-information';

/** Only the config is read by `reportingUrlOf`. */
const serviceWith = (reportingResultUrl: string | undefined) =>
  new SpViewService(
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    (() => new Date()) as never,
    { apiKey: undefined, reportingResultUrl },
  );

describe('SpViewService.reportingUrlOf', () => {
  it('adds the phase of the cycle to the address', () => {
    expect(serviceWith(TEMPLATE).reportingUrlOf(5001, 36)).toBe(
      'https://reporting.example.org/result/5001/general-information?phase=36',
    );
  });

  it('returns the address as configured when the cycle has no phase', () => {
    expect(serviceWith(TEMPLATE).reportingUrlOf(5001, null)).toBe(
      'https://reporting.example.org/result/5001/general-information',
    );
  });
});
