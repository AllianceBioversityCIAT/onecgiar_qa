// @akili-spec changes/review-live-presence
import { drizzle } from 'drizzle-orm/mysql2';
import { describe, expect, it } from 'vitest';
import type { DrizzleDB } from '../database/drizzle/drizzle.module.js';
import { liveCutoff } from './presence-rules.js';
import { DrizzlePresenceStore } from './presence.store.js';

// The generated SQL of the presence store (design 5, 7; FR-1, FR-4, NFR-1, NFR-2).
// No database answers: the builders are read through `toSQL()`. MySQL's own
// behaviour (left-to-right assignments) is checked on qatest at T-7.

const store = new DrizzlePresenceStore(drizzle.mock() as unknown as DrizzleDB);
const NOW = new Date('2026-12-11T10:00:00Z');

describe('upsert', () => {
  it('is ONE insert ... on duplicate key update, and assigns arrived_at before seen_at', () => {
    const { sql: text } = store.buildUpsert(7, 3, false, NOW).toSQL();
    expect(text).toMatch(/^insert into `review_presence` /);
    expect(text.match(/on duplicate key update/g)).toHaveLength(1);
    const update = text.slice(text.indexOf('on duplicate key update'));
    const arrived = update.indexOf('`arrived_at` =');
    const seen = update.indexOf('`seen_at` =');
    expect(arrived).toBeGreaterThanOrEqual(0);
    expect(seen).toBeGreaterThanOrEqual(0);
    expect(arrived).toBeLessThan(seen);
  });

  it('keeps arrived_at when the old seen_at is after the live cut-off, else now', () => {
    const { sql: text, params } = store.buildUpsert(7, 3, true, NOW).toSQL();
    expect(text).toContain(
      '`arrived_at` = if(`review_presence`.`seen_at` > ?, `review_presence`.`arrived_at`, ?)',
    );
    // Every time value goes through the datetime column encoder (UTC strings), never a raw Date.
    expect(params.some((v) => v instanceof Date)).toBe(false);
    expect(params).toEqual([
      7,
      3,
      true,
      '2026-12-11 10:00:00.000',
      '2026-12-11 10:00:00.000',
      true,
      '2026-12-11 09:59:15.000',
      '2026-12-11 10:00:00.000',
      '2026-12-11 10:00:00.000',
    ]);
  });
});

describe('drop', () => {
  it('deletes one membership and user', () => {
    const { sql: text, params } = store.buildDrop(7, 3).toSQL();
    expect(text).toBe(
      'delete from `review_presence` where (`review_presence`.`membership_id` = ? and `review_presence`.`user_id` = ?)',
    );
    expect(params).toEqual([7, 3]);
  });
});

describe('live', () => {
  it('selects only id, nickname, as_admin and arrived_at (no email, no name)', () => {
    const { sql: text, params } = store.buildLive(7, liveCutoff(NOW)).toSQL();
    const selected = text.slice(0, text.indexOf(' from '));
    expect(selected).toBe(
      'select `review_presence`.`user_id`, `users`.`nickname`, `review_presence`.`as_admin`, `review_presence`.`arrived_at`',
    );
    expect(params[0]).toBe(7);
  });

  it('joins users and filters by membership and seen_at strictly after the cut-off', () => {
    const { sql: text } = store.buildLive(7, liveCutoff(NOW)).toSQL();
    expect(text).toContain(
      'inner join `users` on `users`.`id` = `review_presence`.`user_id`',
    );
    expect(text).toContain('`review_presence`.`membership_id` = ?');
    expect(text).toContain('`review_presence`.`seen_at` > ?');
  });
});

describe('deleteIdle', () => {
  it('deletes rows seen strictly before the bound, in one statement', () => {
    const before = new Date('2026-12-11T09:50:00Z');
    const { sql: text, params } = store.buildDeleteIdle(before).toSQL();
    expect(text).toBe(
      'delete from `review_presence` where `review_presence`.`seen_at` < ?',
    );
    expect(params).toEqual(['2026-12-11 09:50:00.000']);
  });
});
