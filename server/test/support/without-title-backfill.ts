// @akili-spec assessment/step-1-assessment
import type { TestingModuleBuilder } from '@nestjs/testing';
import {
  LEAD_CENTER_BACKFILL_STORE,
  type LeadCenterBackfillStore,
} from '../../src/assessment/lead-center-backfill.js';
import {
  TYPE_CHANGE_BACKFILL_STORE,
  type TypeChangeBackfillStore,
} from '../../src/assessment/type-change-backfill.js';
import {
  TITLE_BACKFILL_STORE,
  type TitleBackfillStore,
} from '../../src/assessment/title-backfill.js';
import {
  KP_BACKFILL_STORE,
  type KpBackfillStore,
} from '../../src/assessment/kp-backfill.js';

/** A store with nothing untitled: the backfill reads one empty page and ends. */
export const emptyTitleBackfillStore: TitleBackfillStore = {
  untitledAfter: () => Promise.resolve([]),
  setTitleIfNull: () => Promise.resolve(false),
};

/** The same for the lead center backfill: nothing unread, one empty page. */
export const emptyLeadCenterBackfillStore: LeadCenterBackfillStore = {
  unreadAfter: () => Promise.resolve([]),
  setIfUnread: () => Promise.resolve(false),
};

/** The same for the type change backfill (bugfix/round-two-type-change-updated T-3). */
export const emptyTypeChangeBackfillStore: TypeChangeBackfillStore = {
  markerOnlyAfter: () => Promise.resolve([]),
  setIfMarkerOnly: () => Promise.resolve(false),
};

/** A store with no unfilled KP membership: the KP backfill reads one empty page and ends. */
export const emptyKpBackfillStore: KpBackfillStore = {
  unfilledAfter: () => Promise.resolve([]),
  setIfUnfilled: () => Promise.resolve(false),
};

/**
 * The title backfill (T-13), the lead center backfill (sp-view-filters-export
 * T-2) and the KP backfill (worklist-kp-type-melia) start on `app.init()` and
 * read the relational database. The e2e apps have no database (the pool
 * connects lazily and refuses), so every `Test.createTestingModule` that loads
 * `AppModule` or `AssessmentModule` and calls `init()` wraps its builder in
 * this, which swaps all three stores for empty ones.
 */
export function withoutTitleBackfill(
  builder: TestingModuleBuilder,
): TestingModuleBuilder {
  return builder
    .overrideProvider(TITLE_BACKFILL_STORE)
    .useValue(emptyTitleBackfillStore)
    .overrideProvider(LEAD_CENTER_BACKFILL_STORE)
    .useValue(emptyLeadCenterBackfillStore)
<<<<<<< HEAD
    .overrideProvider(KP_BACKFILL_STORE)
    .useValue(emptyKpBackfillStore);
=======
    .overrideProvider(TYPE_CHANGE_BACKFILL_STORE)
    .useValue(emptyTypeChangeBackfillStore);
>>>>>>> 7ea260d4 (🔧 fix(assessment) [SPEC:bugfix/round-two-type-change-updated]: repair round-2 rows stored with the type-change marker alone, on start (T-3))
}
