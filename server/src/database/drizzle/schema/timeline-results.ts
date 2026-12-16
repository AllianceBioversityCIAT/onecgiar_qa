// @akili-spec ingestion/step-1-loads
// @akili-spec ingestion/timeline-sync
// @akili-spec assessment/step-1-assessment
// @akili-spec escalation/round-2-live-result-list
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  char,
  check,
  customType,
  datetime,
  index,
  int,
  json,
  mysqlEnum,
  mysqlTable,
  smallint,
  tinyint,
  uniqueIndex,
  unique,
  varchar,
  type AnyMySqlColumn,
} from 'drizzle-orm/mysql-core';
import { cycles } from './cycles.js';
import { timelineLoads } from './timeline-loads.js';
import { stepTwoMoves } from './step-two-moves.js';
import { timelines } from './timelines.js';

// The result title copied from its snapshot at load time (step-1-assessment
// FR-24, DD-9). The collation is spelled out like `timelines.name`, so the
// worklist LIKE scan is case-insensitive whatever the database default is.
export const TIMELINE_RESULT_TITLE_COLLATION = 'utf8mb4_0900_ai_ci';
const resultTitle = customType<{ data: string }>({
  dataType() {
    return `varchar(1000) COLLATE ${TIMELINE_RESULT_TITLE_COLLATION}`;
  },
});

// The lead center of the result, copied from its snapshot (sp-view-filters-export
// SVF-R-4, design 5). Same spelled-out collation as the title, so the SP list's
// center filter compares the same way on every database default.
export const TIMELINE_RESULT_CENTER_COLLATION = 'utf8mb4_0900_ai_ci';
const centerCode = customType<{ data: string }>({
  dataType() {
    return `varchar(32) COLLATE ${TIMELINE_RESULT_CENTER_COLLATION}`;
  },
});
const centerLabel = customType<{ data: string }>({
  dataType() {
    return `varchar(255) COLLATE ${TIMELINE_RESULT_CENTER_COLLATION}`;
  },
});

// The KP type text and its key (worklist-kp-type-melia design 5, DD-9). Binary
// collation, spelled out like `title` spells out its own, so the `kpTypes`
// GROUP BY keeps "Journal Article" and "Journal article" apart whatever the
// database default is.
export const TIMELINE_RESULT_KP_COLLATION = 'utf8mb4_bin';
const kpText = (length: number) =>
  customType<{ data: string }>({
    dataType() {
      return `varchar(${length}) COLLATE ${TIMELINE_RESULT_KP_COLLATION}`;
    },
  });
const kpType = kpText(255);
const kpTypeKey = kpText(64);

export const timelineResultStatuses = [
  'pending',
  'auto_validated',
  'not_in_qa',
] as const;
export type TimelineResultStatus = (typeof timelineResultStatuses)[number];

// The Reporting Tool's answer for a returned, not-resubmitted round-1
// membership (round-2-live-result-list DD-2). NULL = served as submitted, or
// never checked.
export const timelineResultReportingStates = [
  'removed',
  'not_submitted',
] as const;
export type TimelineResultReportingState =
  (typeof timelineResultReportingStates)[number];

export const timelineResultKpGroups = [
  'not_in_qa',
  'auto_checked',
  'review',
] as const;
export type TimelineResultKpGroup = (typeof timelineResultKpGroups)[number];

export const timelineResultEndReasons = [
  'timeline_closed',
  'released_qaed',
  // Reserved and unwritten (timeline-sync S-7).
  'released_not_qaed',
  // A round-1 membership the program took back (timeline-sync FR-6).
  'returned',
  // The round-1 close found the result never finished (round-one-shared-assessment FR-6).
  'not_finished',
] as const;
export type TimelineResultEndReason = (typeof timelineResultEndReasons)[number];

// Column names are written unqualified inside the generated column so the
// emitted SQL carries no `table`.`column` prefix there (MySQL rejects it).
const endedAt = sql.identifier('ended_at');
const cycleId = sql.identifier('cycle_id');
const resultCode = sql.identifier('result_code');
const entryRound = sql.identifier('entry_round');
const changedFields = sql.identifier('changed_fields');

// A result's membership of a timeline (step-1-loads design 5.2, FR-4, FR-5).
// Rows are never deleted; the only update is ending the membership
// (`ended_at`, `end_reason`). Migration `0008` (timeline-sync design 5.1) adds
// the round, so a result can hold one membership per round in one timeline.
export const timelineResults = mysqlTable(
  'timeline_results',
  {
    id: bigint('id', { mode: 'number', unsigned: true })
      .autoincrement()
      .primaryKey(),
    cycleId: int('cycle_id', { unsigned: true })
      .notNull()
      .references(() => cycles.id),
    timelineId: int('timeline_id', { unsigned: true })
      .notNull()
      .references(() => timelines.id),
    loadId: int('load_id', { unsigned: true })
      .notNull()
      .references(() => timelineLoads.id),
    // Identity across phases (S-2) and the phase's own id (FR-5).
    resultCode: int('result_code', { unsigned: true }).notNull(),
    resultId: int('result_id', { unsigned: true }).notNull(),
    phaseYear: smallint('phase_year', { unsigned: true }).notNull(),
    // Lead program.
    programClarisaId: int('program_clarisa_id', { unsigned: true }).notNull(),
    resultTypeKey: varchar('result_type_key', { length: 64 }).notNull(),
    status: mysqlEnum('status', timelineResultStatuses).notNull(),
    // NULL for a non-KP result.
    kpGroup: mysqlEnum('kp_group', timelineResultKpGroups),
    // 3 for a KP result that waits for review (S-9).
    awaitsStep: tinyint('awaits_step', { unsigned: true }),
    // The DynamoDB sort key; the partition key derives from `result_code`.
    snapshotSk: varchar('snapshot_sk', { length: 160 }).notNull(),
    snapshotHash: char('snapshot_hash', { length: 64 }).notNull(),
    catalogVersion: varchar('catalog_version', { length: 32 }).notNull(),
    createdAt: datetime('created_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    endedAt: datetime('ended_at'),
    endReason: mysqlEnum('end_reason', timelineResultEndReasons),
    // `cycle#result_code` while the membership is active, NULL once it ended:
    // a unique index over it makes a second active membership of one result in
    // a cycle impossible, even under a race (FR-4, NFR-6, DD-2).
    activeKey: varchar('active_key', { length: 32 }).generatedAlwaysAs(
      sql`IF(${endedAt} IS NULL, CONCAT(${cycleId}, '#', ${resultCode}), NULL)`,
      { mode: 'stored' },
    ),
    // The columns below are last, where migration 0008 adds them.
    // The round of the sync that wrote the row (FR-2); rows from before 0008
    // are round 1.
    entryRound: tinyint('entry_round', { unsigned: true }).notNull().default(1),
    // The membership whose snapshot this one was compared with; NULL when the
    // cycle holds no earlier snapshot of the result (FR-8, DD-5).
    previousMembershipId: bigint('previous_membership_id', {
      mode: 'number',
      unsigned: true,
    }).references((): AnyMySqlColumn => timelineResults.id),
    // Catalog keys whose value changed since `previous_membership_id`: NULL
    // when there is no earlier snapshot, `[]` when nothing changed (FR-8).
    changedFields: json('changed_fields').$type<string[]>(),
    // Added by migration 0009 (step-1-assessment FR-24); NULL for a load from
    // before it until the backfill fills it.
    title: resultTitle('title'),
    // Added by migration 0016 (escalation/round-2-live-result-list DD-2): the
    // last answer of the Reporting-state check and when it was last obtained.
    reportingState: mysqlEnum('reporting_state', timelineResultReportingStates),
    reportingCheckedAt: datetime('reporting_checked_at'),
    // Added by migration 0019 (round-one-shared-assessment FR-6, FR-9, FR-12):
    // when the round-1 close found the result not finished, and the Assessed
    // fields nobody reviewed, kept at the round-1 end and never recomputed.
    roundOneUnfinishedAt: datetime('round_one_unfinished_at'),
    roundOneUnreviewedKeys: json('round_one_unreviewed_keys').$type<string[]>(),
    // Added by migration 0023 (move-ahead-early MAE-NFR-4): when an early move
    // created this round-2 membership. NULL = not moved early; no default, so
    // existing rows never read as moved.
    movedEarlyAt: datetime('moved_early_at'),
    // Added by migration 0024 (changes/result-origin-new-updated ROU-R-2):
    // Reporting's is_replicated at load; NULL = unknown. No default, so existing
    // rows never read as new or updated; written once at insert, never updated.
    isReplicated: boolean('is_replicated'),
    // Added by migration 0025 (move-ahead-early-step-two MAS-NFR-3): when a
    // move ended this round-1 membership early, and which move (its row holds
    // who). NULL = not moved; no default, so existing rows never read as moved.
    movedToStepTwoAt: datetime('moved_to_step_two_at'),
    stepTwoMoveId: int('step_two_move_id', { unsigned: true }).references(
      () => stepTwoMoves.id,
    ),
    // Added by migration 0027 (worklist-kp-type-melia KPM-NFR-3): the KP type as
    // read, its derived key, and whether it is MELIA. NULL = unknown or not a KP;
    // no default, so existing rows read null.
    kpType: kpType('kp_type'),
    kpTypeKey: kpTypeKey('kp_type_key'),
    kpIsMelia: boolean('kp_is_melia'),
    // Added by migration 0028 (sp-view-filters-export SVF-R-4, SVF-R-5): the
    // CLARISA code and label of `contributors.lead_center` as the load (or the
    // startup backfill) read them. NULL code = none; `lead_center_read_at` NULL
    // = never read, which is the backfill's queue. No default, no index.
    leadCenterId: centerCode('lead_center_id'),
    leadCenterLabel: centerLabel('lead_center_label'),
    leadCenterReadAt: datetime('lead_center_read_at'),
  },
  (t) => [
    uniqueIndex('uq_timeline_results_active_key').on(t.activeKey),
    // One membership per result, timeline and round, active or ended: a result
    // re-enters a timeline at most once, in round 2 (FR-5, DD-2). It also
    // covers the `timeline_id` lookups and its foreign key.
    unique('uq_timeline_results_timeline_code_round').on(
      t.timelineId,
      t.resultCode,
      t.entryRound,
    ),
    // History of a result across timelines.
    index('idx_timeline_results_result_code').on(t.resultCode),
    check('chk_timeline_results_entry_round', sql`${entryRound} IN (1, 2)`),
    // 96 = the largest catalog type (70 top-level fields, P-9) rounded up to
    // the next multiple of 32 (NFR-3).
    check(
      'chk_timeline_results_changed_fields',
      sql`${changedFields} IS NULL OR JSON_LENGTH(${changedFields}) <= 96`,
    ),
  ],
);

export type TimelineResult = typeof timelineResults.$inferSelect;
export type NewTimelineResult = typeof timelineResults.$inferInsert;
