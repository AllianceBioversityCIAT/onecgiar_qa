// @akili-spec changes/round-one-second-assessment (FR-11, NFR-1)
// Opt-in: runs only against a THROWAWAY MySQL test schema named in
// `ASSESSMENT_IT_DATABASE_URL` (migrations applied; the schema name must
// contain "test"). Never in the default run, never against `qadb`. Rows live
// under a high id range and are deleted in `afterAll`; foreign keys are off on
// its own connections, so it needs no cycle, timeline, load or user parents.
//
//   ASSESSMENT_IT_DATABASE_URL=mysql://user:pass@host:3306/qa_test \
//     pnpm exec vitest run src/ingestion/loads.store.expiry-guard.mysql.spec.ts
import { drizzle } from 'drizzle-orm/mysql2';
import { eq, inArray } from 'drizzle-orm';
import { createPool, type Pool } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DrizzleDB } from '../database/drizzle/drizzle.module.js';
import * as schema from '../database/drizzle/schema/index.js';
import { resultAssessments } from '../database/drizzle/schema/result-assessments.js';
import {
  timelineResults,
  type TimelineResultEndReason,
} from '../database/drizzle/schema/timeline-results.js';
import { DrizzleAssessmentUnitOfWork } from '../assessment/assessment.unit-of-work.js';
import { DrizzleLoadsStore } from './loads.store.js';

const url = process.env.ASSESSMENT_IT_DATABASE_URL ?? '';
const enabled = url !== '';
const schemaName = enabled ? new URL(url).pathname.slice(1) : '';
if (enabled && (!/test/i.test(schemaName) || /^qadb$/i.test(schemaName))) {
  throw new Error(`refusing to run against schema "${schemaName}"`);
}

const BASE = 980_000_000 + Math.floor(Math.random() * 1_000_000);
const AT = new Date('2026-12-07T10:00:00Z');
const USER_A = 910_001;

describe.skipIf(!enabled)(
  'the expiry guard against a real MySQL (FR-11)',
  () => {
    let pool: Pool;
    let db: DrizzleDB;
    let store: DrizzleLoadsStore;
    const members: number[] = [];

    beforeAll(() => {
      pool = createPool({ uri: url, connectionLimit: 4 });
      pool.on('connection', (connection) => {
        void connection.query('SET FOREIGN_KEY_CHECKS=0');
      });
      db = drizzle({ client: pool, schema, mode: 'default' });
      store = new DrizzleLoadsStore(db);
    });

    afterAll(async () => {
      if (members.length > 0) {
        await db
          .delete(resultAssessments)
          .where(inArray(resultAssessments.timelineResultId, members));
        await db
          .delete(timelineResults)
          .where(inArray(timelineResults.id, members));
      }
      await pool.end();
    });

    /** An active membership; an assessment with a first end (or none) beside it. */
    async function seed(
      offset: number,
      assessment: 'first_ended' | 'plain' | 'none',
    ): Promise<number> {
      const code = BASE + offset;
      const [header] = await db.insert(timelineResults).values({
        cycleId: BASE,
        timelineId: BASE,
        loadId: BASE,
        resultCode: code,
        resultId: code,
        phaseYear: 2026,
        programClarisaId: 1,
        resultTypeKey: 'it',
        status: 'pending',
        snapshotSk: `SNAP#it#${code}`,
        snapshotHash: 'a'.repeat(64),
        catalogVersion: 'it',
      });
      members.push(header.insertId);
      if (assessment !== 'none') {
        await db.insert(resultAssessments).values({
          timelineResultId: header.insertId,
          stepPosition: 1,
          roleCode: 'ASSESSOR',
          fieldConfigVersion: 1,
          createdBy: USER_A,
          furtherAssessment: assessment === 'first_ended',
          ...(assessment === 'first_ended'
            ? {
                firstEndedBy: USER_A,
                firstEndedAt: AT,
                firstEndOutcome: 'returned' as const,
              }
            : {}),
        });
      }
      return header.insertId;
    }

    const endOf = async (id: number) => {
      const [row] = await db
        .select({ why: timelineResults.endReason })
        .from(timelineResults)
        .where(eq(timelineResults.id, id));
      return row!.why;
    };

    it('timeline_closed leaves a first-ended pending result active and ends a plain pending one; the count is the updated rows', async () => {
      const waiting = await seed(1, 'first_ended');
      const plain = await seed(2, 'plain');
      const bare = await seed(3, 'none');

      expect(
        await store.endMemberships(
          [waiting, plain, bare],
          AT,
          'timeline_closed',
        ),
      ).toBe(2);

      expect(await endOf(waiting)).toBeNull();
      expect(await endOf(plain)).toBe('timeline_closed');
      expect(await endOf(bare)).toBe('timeline_closed');
    });

    it.each(['released_qaed', 'returned'] as const)(
      '%s ends a first-ended pending result: the guard is for the expiry only',
      async (reason: TimelineResultEndReason) => {
        const id = await seed(reason === 'returned' ? 4 : 5, 'first_ended');
        expect(await store.endMemberships([id], AT, reason)).toBe(1);
        expect(await endOf(id)).toBe(reason);
      },
    );

    it('forced interleaving: the expiry commits between the held read and the first end; the membership ends, and the first end still records on it (the state the Admin release repairs)', async () => {
      const id = await seed(6, 'plain');
      const unit = new DrizzleAssessmentUnitOfWork(db, () => AT);

      // The reviewer's read: no first end yet.
      const held = await unit.run(({ assessments }) =>
        assessments.lockAssessment(id, 1),
      );
      expect(held?.firstEndedBy).toBeNull();

      // The expiry commits in its own transaction at that moment.
      expect(await store.endMemberships([id], AT, 'timeline_closed')).toBe(1);

      // The first end lands on the now-ended membership.
      const recorded = await unit.run(({ assessments }) =>
        assessments.recordFirstEnd({
          assessmentId: held!.id,
          actorId: USER_A,
          asAdmin: false,
          outcome: 'returned',
          at: AT,
        }),
      );
      expect(recorded).toBe(true);
      expect(await endOf(id)).toBe('timeline_closed');
      const [row] = await db
        .select()
        .from(resultAssessments)
        .where(eq(resultAssessments.timelineResultId, id));
      expect([row!.status, row!.firstEndedBy]).toEqual(['pending', USER_A]);

      // The repair check of the Admin release (assessment.service.ts, releaseSingleAt,
      // "Repair path"): the real rows the race left must satisfy its exact predicate,
      // read as it reads them (the lock's `membershipEnded` subquery + the membership's end reason).
      const locked = await unit.run(({ assessments }) =>
        assessments.lockAssessment(id, 1),
      );
      expect(locked).toMatchObject({
        status: 'pending',
        firstEndedBy: USER_A,
      });
      expect(Boolean(locked!.membershipEnded)).toBe(true);
      const [membership] = await db
        .select({ endReason: timelineResults.endReason })
        .from(timelineResults)
        .where(eq(timelineResults.id, id));
      const refused =
        locked!.membershipEnded &&
        !(
          membership!.endReason === 'timeline_closed' &&
          locked!.firstEndedBy !== null
        );
      expect(refused).toBe(false); // not 409 ASSESSMENT_FINISHED: the release proceeds
      // The service-level release over this state is
      // test/second-assessment-routes.e2e-spec.ts:337 (in-memory world).
    });
  },
);
