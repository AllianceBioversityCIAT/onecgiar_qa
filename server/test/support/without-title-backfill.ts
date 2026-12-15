// @akili-spec assessment/step-1-assessment
import type { TestingModuleBuilder } from '@nestjs/testing';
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

/** A store with no unfilled KP membership: the KP backfill reads one empty page and ends. */
export const emptyKpBackfillStore: KpBackfillStore = {
  unfilledAfter: () => Promise.resolve([]),
  setIfUnfilled: () => Promise.resolve(false),
};

/**
 * The title backfill (T-13) and the KP backfill (worklist-kp-type-melia)
 * start on `app.init()` and read the relational database. The e2e apps have
 * no database (the pool connects lazily and refuses), so every
 * `Test.createTestingModule` that loads `AppModule` or `AssessmentModule` and
 * calls `init()` wraps its builder in this, which swaps both stores for empty
 * ones.
 */
export function withoutTitleBackfill(
  builder: TestingModuleBuilder,
): TestingModuleBuilder {
  return builder
    .overrideProvider(TITLE_BACKFILL_STORE)
    .useValue(emptyTitleBackfillStore)
    .overrideProvider(KP_BACKFILL_STORE)
    .useValue(emptyKpBackfillStore);
}
