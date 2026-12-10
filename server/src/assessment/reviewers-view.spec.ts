// @akili-spec changes/round-one-shared-assessment
import { describe, expect, it } from 'vitest';
import type { ReviewerRecord } from './assessment.store.js';
import { reviewersView } from './reviewers-view.js';

// "Assessed by", the sign-offs and "changed later by" over the reviewer rows
// (FR-4, FR-5, design 7.10, amended 2026-12-09). Expected values are written out
// from the scenarios of requirements.md.

const at = (day: number, hour = 10) =>
  new Date(`2026-12-${String(day).padStart(2, '0')}T${hour}:00:00Z`);

const row = (
  userId: number,
  nickname: string,
  extra: Partial<ReviewerRecord> = {},
): ReviewerRecord => ({
  userId,
  nickname,
  asAdmin: false,
  firstAt: at(8),
  lastChangeAt: null,
  signedAt: null,
  ...extra,
});

const A = { id: 10, nickname: 'Ana' };
const B = { id: 11, nickname: 'Ben' };

describe('assessedBy (FR-5)', () => {
  it('lists every reviewer by first action, whatever the order of the rows', () => {
    const view = reviewersView([
      row(11, 'Ben', { firstAt: at(9) }),
      row(10, 'Ana', { firstAt: at(8) }),
    ]);
    expect(view.assessedBy).toEqual([A, B]);
  });

  it('breaks a tie of the first action by user id, so the order is stable', () => {
    const view = reviewersView([
      row(11, 'Ben', { firstAt: at(8) }),
      row(10, 'Ana', { firstAt: at(8) }),
    ]);
    expect(view.assessedBy).toEqual([A, B]);
  });

  it('marks an Admin acting as a reviewer', () => {
    const view = reviewersView([row(99, 'Ada', { asAdmin: true })]);
    expect(view.assessedBy).toEqual([{ id: 99, nickname: 'Ada', admin: true }]);
  });

  it('is empty when nobody wrote', () => {
    expect(reviewersView([])).toEqual({ assessedBy: [], signoffs: [] });
  });
});

describe('signoffs and changedLaterBy (FR-4)', () => {
  it('nobody signed off: no sign-off is listed', () => {
    const view = reviewersView([row(10, 'Ana', { lastChangeAt: at(9) })]);
    expect(view.signoffs).toEqual([]);
  });

  it("B changes after A's sign-off: A's sign-off lists B", () => {
    const view = reviewersView([
      row(10, 'Ana', { signedAt: at(9) }),
      row(11, 'Ben', { firstAt: at(11), lastChangeAt: at(11) }),
    ]);
    expect(view.signoffs).toEqual([
      { ...A, signedAt: at(9).toISOString(), changedLaterBy: [B] },
    ]);
  });

  it('a write by the signer after their own sign-off does not count', () => {
    const view = reviewersView([
      row(10, 'Ana', { signedAt: at(9), lastChangeAt: at(11) }),
    ]);
    expect(view.signoffs[0]!.changedLaterBy).toEqual([]);
  });

  it('a change BEFORE the sign-off does not count, and the same moment is not later', () => {
    const view = reviewersView([
      row(10, 'Ana', { signedAt: at(9) }),
      row(11, 'Ben', { lastChangeAt: at(8) }),
      row(12, 'Cy', { lastChangeAt: at(9) }),
    ]);
    expect(view.signoffs[0]!.changedLaterBy).toEqual([]);
  });

  it("a bare sign-off by B (last_change_at NULL) after A's does not add B", () => {
    const view = reviewersView([
      row(10, 'Ana', { signedAt: at(9) }),
      row(11, 'Ben', { firstAt: at(11), lastChangeAt: null, signedAt: at(11) }),
    ]);
    expect(view.signoffs).toEqual([
      { ...A, signedAt: at(9).toISOString(), changedLaterBy: [] },
      { ...B, signedAt: at(11).toISOString(), changedLaterBy: [] },
    ]);
  });

  it("B's later validation or comment does add B (last_change_at moved)", () => {
    const view = reviewersView([
      row(10, 'Ana', { signedAt: at(9) }),
      row(11, 'Ben', { signedAt: at(11), lastChangeAt: at(12) }),
    ]);
    expect(view.signoffs[0]!.changedLaterBy).toEqual([B]);
    // B changed after B's own sign-off too, but never lists themselves.
    expect(view.signoffs[1]!.changedLaterBy).toEqual([]);
  });

  it('lists the signers oldest first and each reviewer once', () => {
    const view = reviewersView([
      row(11, 'Ben', { firstAt: at(8), signedAt: at(12) }),
      row(10, 'Ana', { firstAt: at(9), signedAt: at(10) }),
    ]);
    expect(view.signoffs.map((s) => s.id)).toEqual([10, 11]);
    // "Assessed by" keeps the order of first action: Ben acted first.
    expect(view.assessedBy).toEqual([B, A]);
  });

  it('lists several later changers in order of first action', () => {
    const view = reviewersView([
      row(10, 'Ana', { signedAt: at(9) }),
      row(12, 'Cy', { firstAt: at(10), lastChangeAt: at(12) }),
      row(11, 'Ben', { firstAt: at(9, 11), lastChangeAt: at(11) }),
    ]);
    expect(view.signoffs[0]!.changedLaterBy).toEqual([
      B,
      { id: 12, nickname: 'Cy' },
    ]);
  });
});
