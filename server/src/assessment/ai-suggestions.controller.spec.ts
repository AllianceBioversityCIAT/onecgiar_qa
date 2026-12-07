// @akili-spec bugfix/ai-events-acting-admin
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../users/current-user.cache.js';
import { AiSuggestionsController } from './ai-suggestions.controller.js';
import type { AiSuggestionsService } from './ai-suggestions.service.js';

// The AI routes hand the service the caller WITH the role an Admin acts as
// (FR-1, FR-2); the access rules themselves are the service's and are covered
// over HTTP in test/ai-suggestions.e2e-spec.ts.

const user = { id: 7 } as AuthenticatedUser;

describe('AiSuggestionsController acting role (bugfix/ai-events-acting-admin)', () => {
  const build = () => {
    const service = {
      list: vi.fn().mockResolvedValue([]),
      record: vi.fn().mockResolvedValue(undefined),
    };
    return {
      service,
      controller: new AiSuggestionsController(
        service as unknown as AiSuggestionsService,
      ),
    };
  };

  it('list passes the user with the acting role', async () => {
    const { controller, service } = build();
    await controller.list(user, 'TPB', { timelineId: 1, resultCode: 9 });
    expect(service.list).toHaveBeenCalledWith(
      { id: 7, actingRole: 'TPB' },
      1,
      9,
    );
  });

  it('record passes the user with the acting role', async () => {
    const { controller, service } = build();
    const body = { action: 'copied' } as never;
    await controller.record(
      user,
      'ASSESSOR',
      { timelineId: 1, resultCode: 9, suggestionId: 'a'.repeat(32) },
      body,
    );
    expect(service.record).toHaveBeenCalledWith(
      { id: 7, actingRole: 'ASSESSOR' },
      1,
      9,
      'a'.repeat(32),
      body,
    );
  });

  it('without the header the caller carries no acting role', async () => {
    const { controller, service } = build();
    await controller.list(user, undefined, { timelineId: 1, resultCode: 9 });
    expect(service.list.mock.calls[0]![0].actingRole).toBeUndefined();
  });
});
