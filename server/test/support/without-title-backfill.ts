// @akili-spec assessment/step-1-assessment
import type { TestingModuleBuilder } from '@nestjs/testing';
import {
  LEAD_CENTER_BACKFILL_STORE,
  type LeadCenterBackfillStore,
} from '../../src/assessment/lead-center-backfill.js';
import {
  TITLE_BACKFILL_STORE,
  type TitleBackfillStore,
} from '../../src/assessment/title-backfill.js';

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

/**
 * It also stops the lead center backfill (sp-view-filters-export T-2) the same way.
 * The title backfill (T-13) starts on `app.init()` and reads the relational
 * database. The e2e apps have no database (the pool connects lazily and
 * refuses), so every `Test.createTestingModule` that loads `AppModule` or
 * `AssessmentModule` and calls `init()` wraps its builder in this.
 */
export function withoutTitleBackfill(
  builder: TestingModuleBuilder,
): TestingModuleBuilder {
  return builder
    .overrideProvider(TITLE_BACKFILL_STORE)
    .useValue(emptyTitleBackfillStore)
    .overrideProvider(LEAD_CENTER_BACKFILL_STORE)
    .useValue(emptyLeadCenterBackfillStore);
}
