// @akili-spec changes/reopen-step-one
import type { ReopenSettledCounts } from '../../src/database/drizzle/schema/timeline-reopens.js';
import { IN_FLIGHT_TOLERANCE_MS } from '../../src/assessment/release.store.js';
import type {
  DueRelock,
  RelockClaim,
  RelockSettle,
  RelockStore,
  RelockWriteStore,
  UnsettledReopen,
} from '../../src/assessment/relock.store.js';
import type {
  FakeRelock,
  InMemoryAssessmentWorld,
} from './in-memory-assessment.js';

// The re-lock outbox over the in-memory assessment world, with the semantics of
// the Drizzle adapters: the claim leases and counts an attempt, the settle is
// conditional on `pending`, the superseded check reads the membership and the
// releases, and the writes of a transaction go through its undo log.

/** The re-lock claim: one phase year, no result id twice, the status of `kind`, a lease that is null or past. */
export class InMemoryRelockStore implements RelockStore {
  constructor(private readonly world: InMemoryAssessmentWorld) {}

  claimDue(
    clock: () => Date,
    leaseMs: number,
    limit: number,
    kind: RelockClaim,
  ): Promise<DueRelock[]> {
    this.world.writeLog.push('claimRelocks');
    const now = clock();
    const leaseUntil = new Date(now.getTime() + leaseMs);
    const horizon = new Date(now.getTime() + leaseMs + IN_FLIGHT_TOLERANCE_MS);
    // An `intake` waits for a release its reopen cancelled in flight: same reopen and result, `cancelled`, a lease in (now, horizon].
    const releaseInFlight = (relock: FakeRelock) =>
      this.world.releases.some((release) => {
        const lease = this.world.metaOf(release).leaseUntil;
        return (
          release.timelineResultId === relock.timelineResultId &&
          release.reopenId === relock.reopenId &&
          release.status === 'cancelled' &&
          lease !== null &&
          lease > now &&
          lease <= horizon
        );
      });
    const due = this.world.relocks
      .filter((relock) => {
        const meta = this.world.relockMetaOf(relock);
        const wanted =
          kind === 'intake'
            ? relock.status === 'pending' && !releaseInFlight(relock)
            : relock.status === 'taken' && meta.changesCheckedAt === null;
        return wanted && (meta.leaseUntil === null || meta.leaseUntil < now);
      })
      .sort(
        (a, b) => this.world.relockMetaOf(a).id - this.world.relockMetaOf(b).id,
      );
    const year = due[0]?.phaseYear;
    const seen = new Set<number>();
    const batch = due
      .filter((relock) => relock.phaseYear === year)
      .slice(0, limit)
      .filter(
        (relock) => !seen.has(relock.resultId) && seen.add(relock.resultId),
      );
    return Promise.resolve(
      batch.map((relock) => {
        const meta = this.world.relockMetaOf(relock);
        meta.leaseUntil = leaseUntil;
        meta.attempts = Math.min(meta.attempts + 1, 255);
        const membership = this.world.memberships.find(
          (m) => m.id === relock.timelineResultId,
        );
        return {
          id: meta.id,
          reopenId: relock.reopenId,
          timelineId: membership?.timelineId ?? 0,
          timelineResultId: relock.timelineResultId,
          resultId: relock.resultId,
          resultCode: membership?.resultCode ?? 0,
          snapshotSk:
            membership?.snapshotSk ?? `SNAP#${membership?.resultCode}`,
          phaseYear: relock.phaseYear,
          attempts: meta.attempts,
          leaseUntil,
        };
      }),
    );
  }

  deferUntil(
    ids: readonly number[],
    until: Date,
    attempts: number,
  ): Promise<void> {
    this.world.writeLog.push('deferRelocks');
    for (const relock of this.world.relocks) {
      const meta = this.world.relockMetaOf(relock);
      if (
        (relock.status === 'pending' || relock.status === 'taken') &&
        meta.attempts === attempts &&
        ids.includes(meta.id)
      ) {
        meta.leaseUntil = until;
      }
    }
    return Promise.resolve();
  }

  supersedeStale(ids: readonly number[], at: Date): Promise<number[]> {
    this.world.writeLog.push('supersedeRelocks');
    const stale: number[] = [];
    for (const relock of this.world.relocks) {
      const meta = this.world.relockMetaOf(relock);
      if (relock.status !== 'pending' || !ids.includes(meta.id)) continue;
      const ended =
        this.world.memberships.find((m) => m.id === relock.timelineResultId)
          ?.ended === true;
      const laterRelease = this.world.releases.some(
        (release) =>
          release.timelineResultId === relock.timelineResultId &&
          release.status === 'sent' &&
          (release.supersededAt ?? null) === null,
      );
      if (!ended && !laterRelease) continue;
      relock.status = 'superseded';
      relock.answeredAt = at;
      meta.leaseUntil = null;
      stale.push(meta.id);
    }
    return Promise.resolve(stale);
  }

  findUnsettled(): Promise<UnsettledReopen[]> {
    return Promise.resolve(
      this.world.reopens
        .filter(
          (reopen) =>
            reopen.settledAt === null &&
            !this.world.relocks.some(
              (r) => r.reopenId === reopen.id && r.status === 'pending',
            ),
        )
        .map((reopen) => ({
          reopenId: reopen.id,
          timelineId: reopen.timelineId ?? 1,
        })),
    );
  }

  hasTakenRelock(timelineResultId: number): Promise<boolean> {
    return Promise.resolve(
      this.world.relocks.some(
        (r) => r.timelineResultId === timelineResultId && r.status === 'taken',
      ),
    );
  }
}

/** The statements of one re-lock transaction, with the undo log of its unit of work. */
export class InMemoryRelockWriteStore implements RelockWriteStore {
  constructor(
    private readonly world: InMemoryAssessmentWorld,
    private readonly undo: Array<() => void>,
  ) {}

  settle(settle: RelockSettle): Promise<boolean> {
    this.world.writeLog.push('settleRelock');
    const relock = this.world.relocks.find(
      (r) => this.world.relockMetaOf(r).id === settle.id,
    );
    // The conditional UPDATE: it matches the row only while it is `pending`.
    if (relock === undefined || relock.status !== 'pending') {
      return Promise.resolve(false);
    }
    const meta = this.world.relockMetaOf(relock);
    const before = { relock: { ...relock }, meta: { ...meta } };
    relock.status = settle.status;
    relock.reason = settle.reason;
    relock.answeredAt = settle.at;
    meta.changesCheckedAt = settle.changesChecked ? settle.at : null;
    meta.leaseUntil = null;
    this.undo.push(() => {
      Object.assign(relock, before.relock);
      Object.assign(meta, before.meta);
    });
    return Promise.resolve(true);
  }

  markChangesChecked(ids: readonly number[], at: Date): Promise<void> {
    this.world.writeLog.push('markChangesChecked');
    for (const relock of this.world.relocks) {
      const meta = this.world.relockMetaOf(relock);
      if (
        ids.includes(meta.id) &&
        relock.status === 'taken' &&
        meta.changesCheckedAt === null
      ) {
        meta.changesCheckedAt = at;
        this.undo.push(() => {
          meta.changesCheckedAt = null;
        });
      }
    }
    return Promise.resolve();
  }

  /** In the transaction (changes/round-one-finish-all-fields): one counted statement, logged in the order the sign-off reads it. */
  hasTakenRelock(timelineResultId: number): Promise<boolean> {
    this.world.statements += 1;
    this.world.writeLog.push('hasTakenRelock');
    return new InMemoryRelockStore(this.world).hasTakenRelock(
      timelineResultId,
    );
  }

  lockReopen(reopenId: number): Promise<boolean> {
    this.world.writeLog.push('lockReopen');
    return Promise.resolve(this.world.reopens.some((r) => r.id === reopenId));
  }

  settleReopen(
    reopenId: number,
    at: Date,
  ): Promise<ReopenSettledCounts | undefined> {
    this.world.writeLog.push('settleReopen');
    const reopen = this.world.reopens.find((r) => r.id === reopenId);
    const rows = this.world.relocks.filter((r) => r.reopenId === reopenId);
    if (
      reopen === undefined ||
      reopen.settledAt !== null ||
      rows.some((r) => r.status === 'pending')
    ) {
      return Promise.resolve(undefined);
    }
    const count = (status: string) =>
      rows.filter((r) => r.status === status).length;
    const counts = {
      relocked: count('taken'),
      notRelocked: count('not_taken'),
      relockSuperseded: count('superseded'),
    };
    const { settledAt, settledCounts } = reopen;
    reopen.settledAt = at;
    reopen.settledCounts = counts;
    this.undo.push(() => {
      reopen.settledAt = settledAt;
      reopen.settledCounts = settledCounts;
    });
    return Promise.resolve(counts);
  }
}
