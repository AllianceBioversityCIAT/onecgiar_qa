// @akili-spec changes/review-live-presence
import { describe, expect, it } from 'vitest';
import type { ReviewerRecord } from './assessment.store.js';
import {
  changesSince,
  liveCutoff,
  othersPresent,
  type PresenceRow,
} from './presence-rules.js';

// Fake clock: every instant is built from this fixed `now`, never from the system clock.
const NOW = new Date('2026-12-11T10:00:00.000Z');
const ago = (seconds: number) => new Date(NOW.getTime() - seconds * 1000);

describe('liveCutoff (FR-1 Someone leaves, DD-2: live = seen_at > now - 45 s)', () => {
  it('is 45 s before now', () => {
    expect(liveCutoff(NOW)).toEqual(ago(45));
  });

  it('keeps a row seen 44 s ago and drops one seen 46 s ago', () => {
    const cutoff = liveCutoff(NOW);
    expect(ago(10) > cutoff).toBe(true);
    expect(ago(44) > cutoff).toBe(true);
    expect(ago(46) > cutoff).toBe(false);
  });

  it('does not move the instant it is given', () => {
    const before = NOW.getTime();
    liveCutoff(NOW);
    expect(NOW.getTime()).toBe(before);
  });
});

describe('othersPresent (FR-1 Several reviewers, Two assessors)', () => {
  const row = (
    id: number,
    nickname: string | null,
    arrivedSecondsAgo: number,
    asAdmin = false,
  ): PresenceRow => ({
    id,
    nickname,
    asAdmin,
    arrivedAt: ago(arrivedSecondsAgo),
  });

  it('never lists the caller, and lists the others oldest arrival first', () => {
    const rows = [row(3, 'carla', 5), row(1, 'ana', 600), row(2, 'beto', 300)];
    expect(othersPresent(rows, 2)).toEqual([
      { id: 1, nickname: 'ana' },
      { id: 3, nickname: 'carla' },
    ]);
  });

  it('marks an Admin acting as a reviewer and keeps a missing nickname null', () => {
    const rows = [row(7, null, 50, true), row(8, null, 40)];
    expect(othersPresent(rows, 1)).toEqual([
      { id: 7, nickname: null, admin: true },
      { id: 8, nickname: null },
    ]);
  });

  it('is empty when the caller is alone, so the line is not shown', () => {
    expect(othersPresent([row(1, 'ana', 5)], 1)).toEqual([]);
    expect(othersPresent([], 1)).toEqual([]);
  });

  it('does not reorder the rows it was given', () => {
    const rows = [row(3, 'carla', 5), row(1, 'ana', 600)];
    othersPresent(rows, 9);
    expect(rows.map((r) => r.id)).toEqual([3, 1]);
  });
});

describe('changesSince (FR-2 Own changes, Several changers, Rounds without the change record)', () => {
  const SINCE = ago(120);
  const reviewer = (
    userId: number,
    nickname: string | null,
    lastChangeAt: Date | null,
    asAdmin = false,
    signedAt: Date | null = null,
  ): ReviewerRecord => ({
    userId,
    nickname,
    asAdmin,
    firstAt: ago(3600),
    lastChangeAt,
    signedAt,
  });
  // A reviewer who only signed off: no change recorded, but a real sign-off time at or after `since`.
  const signedOffOnly = (userId: number, nickname: string) =>
    reviewer(userId, nickname, null, false, ago(20));

  const fixture = [
    signedOffOnly(1, 'ana'), // signed off after since, never changed: not a change
    reviewer(2, 'beto', SINCE), // exactly at `since`: counts (>=)
    reviewer(3, 'carla', new Date(SINCE.getTime() - 1000)), // 1 s before: not a change
    reviewer(4, 'caller', ago(10)), // the caller's own change: never listed
    reviewer(5, 'dario', ago(30), true), // newest, an Admin
  ];

  it('lists other reviewers changed at or after since, most recent first', () => {
    expect(changesSince(fixture, 4, SINCE, 1)).toEqual([
      { author: { id: 5, nickname: 'dario', admin: true }, at: ago(30) },
      { author: { id: 2, nickname: 'beto' }, at: SINCE },
    ]);
  });

  it('does not count a sign-off alone (lastChangeAt null) as a change', () => {
    expect(changesSince([signedOffOnly(1, 'ana')], 9, SINCE, 1)).toEqual([]);
  });

  it('does not list the caller own change', () => {
    expect(changesSince([reviewer(4, 'caller', ago(10))], 4, SINCE, 1)).toEqual(
      [],
    );
  });

  it('is empty on round 2, even when reviewers changed after since', () => {
    expect(changesSince(fixture, 4, SINCE, 2)).toEqual([]);
  });

  it('is empty without a since', () => {
    expect(changesSince(fixture, 4, undefined, 1)).toEqual([]);
  });
});
