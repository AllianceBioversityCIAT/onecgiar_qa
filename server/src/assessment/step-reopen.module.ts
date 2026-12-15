// @akili-spec changes/reopen-step-one
import { Module } from '@nestjs/common';
import { ADMIN_CONFIG_CLOCK } from '../admin-config/admin-config.clock.js';
import { TimelinesModule } from '../admin-config/timelines/timelines.module.js';
import { TimelinesService } from '../admin-config/timelines/timelines.service.js';
import {
  IDEMPOTENCY_REPLAY_READER,
  type IdempotencyReplayReader,
} from '../common/idempotency/idempotency.interceptor.js';
import {
  DrizzleIdempotencyStore,
  IDEMPOTENCY_CLOCK,
  IDEMPOTENCY_STORE,
} from '../common/idempotency/idempotency.store.js';
import { DrizzleModule } from '../database/drizzle/drizzle.module.js';
import { StepReopenController } from './step-reopen.controller.js';
import { StepReopenService } from './step-reopen.service.js';
import {
  DrizzleStepReopenStore,
  DrizzleStepReopenUnitOfWork,
  STEP_REOPEN_STORE,
  STEP_REOPEN_UNIT_OF_WORK,
} from './step-reopen.store.js';

/**
 * The step-1 reopen API (changes/reopen-step-one T-8). Its own Nest module, as
 * `TimelinesModule` is: a module has ONE idempotency replay reader, and
 * `AssessmentModule`'s answers a comment id, so a key of the reopen needs a
 * reader that answers a reopen id (P-19). `TimelinesModule` exports
 * `TimelinesService` so the answer carries the timeline as the edit reads it.
 */
@Module({
  imports: [DrizzleModule, TimelinesModule],
  controllers: [StepReopenController],
  providers: [
    { provide: STEP_REOPEN_STORE, useClass: DrizzleStepReopenStore },
    {
      provide: STEP_REOPEN_UNIT_OF_WORK,
      useClass: DrizzleStepReopenUnitOfWork,
    },
    StepReopenService,
    { provide: ADMIN_CONFIG_CLOCK, useValue: () => new Date() },
    { provide: IDEMPOTENCY_STORE, useClass: DrizzleIdempotencyStore },
    { provide: IDEMPOTENCY_CLOCK, useValue: () => new Date() },
    {
      // The crash window: a key left `executed` without a stored answer is
      // replayed from the recorded reopen. The stored target id is a reopen id.
      provide: IDEMPOTENCY_REPLAY_READER,
      useFactory: (
        reopens: StepReopenService,
        timelines: TimelinesService,
      ): IdempotencyReplayReader => ({
        read: async (reopenId) => {
          const row = await reopens.recorded(reopenId);
          return {
            reopenId: row.id,
            counts: row.counts,
            timeline: await timelines.get(row.timelineId),
          };
        },
      }),
      inject: [StepReopenService, TimelinesService],
    },
  ],
})
export class StepReopenModule {}
