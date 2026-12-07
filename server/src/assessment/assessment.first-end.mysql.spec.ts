// @akili-spec changes/round-one-second-assessment (FR-6, NFR-1)
// Opt-in: runs only against a THROWAWAY MySQL test schema named in
// `ASSESSMENT_IT_DATABASE_URL` (migrations applied; the schema name must
// contain "test"). Never in the default run, never against `qadb`. Every row
// it writes lives under a high id range and is deleted in `afterAll`. Foreign
// keys are switched off on its own connections so it needs no timeline, user
// or membership parents: it exercises the two things only a real database
// decides, the row lock and the conditional first-end UPDATE.
//
//   ASSESSMENT_IT_DATABASE_URL=mysql://user:pass@host:3306/qa_test \
//     pnpm exec vitest run src/assessment/assessment.first-end.mysql.spec.ts
import { drizzle } from 'drizzle-orm/mysql2';
import { and, eq, inArray } from 'drizzle-orm';
import { createPool, type Pool } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DrizzleDB } from '../database/drizzle/drizzle.module.js';
import * as schema from '../database/drizzle/schema/index.js';
import { assessmentAuditEvents } from '../database/drizzle/schema/assessment-audit-events.js';
import { assessmentReleases } from '../database/drizzle/schema/assessment-releases.js';
import { resultAssessments } from '../database/drizzle/schema/result-assessments.js';
import { DrizzleAssessmentUnitOfWork } from './assessment.unit-of-work.js';

const url = process.env.ASSESSMENT_IT_DATABASE_URL ?? '';
const enabled = url !== '';
const schemaName = enabled ? new URL(url).pathname.slice(1) : '';
if (enabled && (!/test/i.test(schemaName) || /^qadb$/i.test(schemaName))) {
  throw new Error(`refusing to run against schema "${schemaName}"`);
}

const BASE = 990_000_000 + Math.floor(Math.random() * 1_000_000);
const AT = new Date('2026-11-13T10:00:00Z');
const USER_A = 910_001;
const USER_B = 910_002;

describe.skipIf(!enabled)(
  'first end against a real MySQL (FR-6, NFR-1)',
  () => {
    let pool: Pool;
    let db: DrizzleDB;
    let unit: DrizzleAssessmentUnitOfWork;
    const created: number[] = [];

    beforeAll(() => {
      pool = createPool({ uri: url, connectionLimit: 4 });
      pool.on('connection', (connection) => {
        void connection.query('SET FOREIGN_KEY_CHECKS=0');
      });
      db = drizzle({ client: pool, schema, mode: 'default' });
      unit = new DrizzleAssessmentUnitOfWork(db, () => AT);
    });

    afterAll(async () => {
      if (created.length > 0) {
        await db
          .delete(assessmentAuditEvents)
          .where(inArray(assessmentAuditEvents.assessmentId, created));
        await db
          .delete(assessmentReleases)
          .where(inArray(assessmentReleases.assessmentId, created));
        await db
          .delete(resultAssessments)
          .where(inArray(resultAssessments.id, created));
      }
      await pool.end();
    });

    /** A pending, marked assessment with no first end. */
    async function seedMarked(offset: number): Promise<number> {
      const [header] = await db.insert(resultAssessments).values({
        timelineResultId: BASE + offset,
        stepPosition: 1,
        roleCode: 'ASSESSOR',
        fieldConfigVersion: 1,
        createdBy: USER_A,
        furtherAssessment: true,
      });
      created.push(header.insertId);
      return header.insertId;
    }

    /** Both callers wait here before they touch the row: overlap is proven, not assumed. */
    function barrier(parties: number) {
      let arrived = 0;
      const waiting: Array<() => void> = [];
      return () =>
        new Promise<void>((resolve) => {
          waiting.push(resolve);
          arrived += 1;
          if (arrived === parties) for (const release of waiting) release();
        });
    }

    const counts = async (assessmentId: number) => {
      const [row] = await db
        .select()
        .from(resultAssessments)
        .where(eq(resultAssessments.id, assessmentId));
      const firstEnds = await db
        .select()
        .from(assessmentAuditEvents)
        .where(
          and(
            eq(assessmentAuditEvents.assessmentId, assessmentId),
            eq(assessmentAuditEvents.action, 'first_end'),
          ),
        );
      const releases = await db
        .select()
        .from(assessmentReleases)
        .where(eq(assessmentReleases.assessmentId, assessmentId));
      return {
        row: row!,
        firstEnds: firstEnds.length,
        releases: releases.length,
      };
    };

    it('two finishes at once behind the row lock: the second sees the first end after the first commits; one first_end row, zero releases', async () => {
      const id = await seedMarked(1);
      const meet = barrier(2);
      const attempt = (actorId: number, requestId: string) =>
        unit.run(async ({ assessments }) => {
          await meet();
          const locked = await assessments.lockAssessment(BASE + 1, 1);
          if (locked === undefined) throw new Error('row missing');
          if (locked.firstEndedBy !== null) return 'taken' as const;
          const ok = await assessments.recordFirstEnd({
            assessmentId: locked.id,
            actorId,
            asAdmin: false,
            outcome: 'returned',
            at: AT,
          });
          if (!ok) return 'taken' as const;
          await assessments.insertAudit({
            assessmentId: locked.id,
            actorId,
            action: 'first_end',
            fieldKeys: null,
            commentId: null,
            requestId,
            at: AT,
          });
          return 'first' as const;
        });

      const results = await Promise.all([
        attempt(USER_A, 'it-a'),
        attempt(USER_B, 'it-b'),
      ]);

      expect([...results].sort()).toEqual(['first', 'taken']);
      const { row, firstEnds, releases } = await counts(id);
      expect(row.status).toBe('pending');
      expect([USER_A, USER_B]).toContain(row.firstEndedBy);
      expect(row.firstEndOutcome).toBe('returned');
      expect(firstEnds).toBe(1);
      expect(releases).toBe(0);
    });

    it('the conditional UPDATE alone decides when nothing locks first: of two simultaneous recordFirstEnd, exactly one matches', async () => {
      const id = await seedMarked(2);
      const meet = barrier(2);
      const attempt = (actorId: number) =>
        unit.run(async ({ assessments }) => {
          await meet();
          return await assessments.recordFirstEnd({
            assessmentId: id,
            actorId,
            asAdmin: false,
            outcome: 'quality_assessed',
            at: AT,
          });
        });

      const results = await Promise.all([attempt(USER_A), attempt(USER_B)]);

      expect(results.filter(Boolean)).toHaveLength(1);
      expect((await counts(id)).row.status).toBe('pending');
    });
  },
);
