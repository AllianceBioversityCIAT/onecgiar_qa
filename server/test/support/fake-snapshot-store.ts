import { snapshotSortSuffix } from '../../src/database/dynamodb/entities/result-snapshot.entity.js';
import {
  SnapshotConflictError,
  type ResultSnapshotRecord,
  type SnapshotStore,
} from '../../src/ingestion/snapshot-store.port.js';
import type { FakeMembership } from './in-memory-assessment.js';

/**
 * The empty snapshot of a fake membership (no value, no label). Lives here, not in
 * `assessment-app.ts`: that module loads `AppModule`, which a unit spec importing a seed
 * helper must not pull in (env validation runs at import).
 */
export const emptySnapshotOf = (
  m: Pick<
    FakeMembership,
    'resultCode' | 'resultId' | 'phaseYear' | 'timelineId' | 'resultTypeKey'
  >,
): ResultSnapshotRecord => ({
  resultCode: m.resultCode,
  resultId: m.resultId ?? m.resultCode,
  phaseYear: m.phaseYear ?? 2026,
  cycleId: 1,
  timelineId: m.timelineId,
  loadId: 1,
  resultTypeKey: m.resultTypeKey,
  programClarisaId: 1,
  catalogVersion: 'fixture',
  hash: `empty-${m.resultCode}`,
  loadedAt: '2026-11-01T00:00:00.000Z',
  values: {},
});

/** In-memory `SnapshotStore` with the same idempotency and ordering rules. */
export class FakeSnapshotStore implements SnapshotStore {
  private readonly items = new Map<string, ResultSnapshotRecord>();

  put(s: ResultSnapshotRecord): Promise<void> {
    const key = `${s.resultCode}|${snapshotSortSuffix(s)}`;
    const existing = this.items.get(key);
    if (existing)
      return existing.hash === s.hash
        ? Promise.resolve()
        : Promise.reject(new SnapshotConflictError());
    this.items.set(key, structuredClone(s));
    return Promise.resolve();
  }

  /**
   * A snapshot at an explicit key (`sk` as `SnapshotStore.get` wants it): for a fixture whose
   * membership names its `snapshotSk` by hand instead of going through the load runner.
   */
  putAt(resultCode: number, sk: string, snapshot: ResultSnapshotRecord): void {
    this.items.set(`${resultCode}|${sk}`, structuredClone(snapshot));
  }

  get(resultCode: number, sk: string): Promise<ResultSnapshotRecord | null> {
    const found = this.items.get(`${resultCode}|${sk}`);
    return Promise.resolve(found ? structuredClone(found) : null);
  }

  history(resultCode: number): Promise<ResultSnapshotRecord[]> {
    const rows = [...this.items.entries()]
      .filter(([k]) => k.startsWith(`${resultCode}|`))
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([, v]) => structuredClone(v));
    return Promise.resolve(rows);
  }

  get size(): number {
    return this.items.size;
  }
}
