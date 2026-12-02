// @akili-spec assessment/ai-suggestions
import { Logger } from '@nestjs/common';
import {
  FakeAiJobsPublisher,
  FakeAiRunStore,
  FakeFieldConfigEffective,
} from '../../test/support/fake-ai-jobs.js';
import type { LoadsStore } from './loads.store.js';
import {
  AiEnqueueService,
  AiTally,
  type AiLotMembership,
} from './ai-enqueue.service.js';
import type {
  EffectiveFieldConfig,
  FieldConfigEffective,
} from '../admin-config/field-config/field-config.module.js';
import type { ConfigItem } from '../admin-config/field-config/field-config-diff.js';
import {
  FieldConfigNoVersionError,
  FieldConfigTypeNotInTimelineError,
  TimelineNotFoundError,
} from '../admin-config/admin-config.errors.js';
import { AiJobsDisabledError } from '../ai-suggestions/ai-errors.js';
import { LoadNotFoundError } from './loads.errors.js';

// Expected values are FR-1, FR-2, FR-3 and NFR-1 of spec
// assessment/ai-suggestions written out as literals.

const LOAD = { id: 7, cycleId: 1, timelineId: 11 };
const SNAP = 'SNAP#2026#000001#00000011#0000000007';
const KEY = '2026#000001#00000011#0000000007';

// The pin fields of `listAiJobMemberships` (null = the result was not started).
type TestMembership = AiLotMembership & {
  pinnedVersion: number | null;
  pinnedVersionId: number | null;
};

const member = (
  resultCode: number,
  resultTypeKey = 'policy_change',
  status = 'pending',
  pin: { pinnedVersion: number | null; pinnedVersionId: number | null } = {
    pinnedVersion: null,
    pinnedVersionId: null,
  },
): TestMembership => ({
  resultCode,
  resultTypeKey,
  snapshotSk: SNAP,
  status,
  ...pin,
});

/**
 * A configuration whose three readers DISAGREE (the bug cannot show on a fake
 * where they agree): `effectiveFor` says "no version" (the timeline opened
 * before every version, S-13), `currentFor` answers the latest version, and
 * `versionItems` answers the items of one pinned version.
 */
class DisagreeingFieldConfig implements FieldConfigEffective {
  readonly effectiveCalls: string[] = [];
  readonly currentCalls: string[] = [];
  readonly versionCalls: string[] = [];
  /** `currentFor` throws this instead of answering. */
  currentError: Error | undefined;
  /** Eligible fields the latest version gives each type. */
  latest: Record<string, string[]> = {
    policy_change: ['general.gender_tag', 'general.poverty_tag'],
  };
  /** Eligible fields per pinned version id and type. */
  versions = new Map<number, Record<string, string[]>>();

  private items(resultTypeKey: string, fields: string[]): ConfigItem[] {
    return [...fields, 'general.title'].map((fieldKey) => ({
      resultTypeKey,
      fieldKey,
      visibility: 'assessed' as const,
      isCore: false,
      isAiInput: true,
    }));
  }

  async effectiveFor(
    _cycleId: number,
    timelineId: number,
    resultTypeKey: string,
  ): Promise<EffectiveFieldConfig> {
    this.effectiveCalls.push(resultTypeKey);
    throw new FieldConfigNoVersionError(timelineId);
  }

  async currentFor(
    _cycleId: number,
    timelineId: number,
    resultTypeKey: string,
  ): Promise<EffectiveFieldConfig> {
    this.currentCalls.push(resultTypeKey);
    if (this.currentError) throw this.currentError;
    return {
      timelineId,
      resultTypeKey,
      version: 2,
      provisional: false,
      items: this.items(resultTypeKey, this.latest[resultTypeKey] ?? []),
    };
  }

  async versionItems(
    versionId: number,
    resultTypeKey: string,
  ): Promise<ConfigItem[]> {
    this.versionCalls.push(`${resultTypeKey}:${versionId}`);
    return this.items(
      resultTypeKey,
      this.versions.get(versionId)?.[resultTypeKey] ?? [],
    );
  }

  async latestVersionItems(): Promise<ConfigItem[] | null> {
    return null;
  }
}

let logged: string[] = [];
beforeEach(() => {
  logged = [];
  for (const level of ['log', 'warn', 'error'] as const) {
    vi.spyOn(Logger.prototype, level).mockImplementation((line: unknown) => {
      logged.push(String(line));
    });
  }
});
afterEach(() => vi.restoreAllMocks());

function build(
  memberships: TestMembership[] = [],
  loadExists = true,
  fieldConfig: FieldConfigEffective = new FakeFieldConfigEffective(),
) {
  const publisher = new FakeAiJobsPublisher();
  const runs = new FakeAiRunStore();
  const loads = {
    findLoad: vi.fn(async (timelineId: number, loadId: number) =>
      loadExists && timelineId === 11 && loadId === 7
        ? {
            load: { id: 7, cycleId: 1, timelineId: 11 },
            startedBy: { id: 1, nickname: null },
          }
        : undefined,
    ),
    listAiJobMemberships: vi.fn(async () =>
      memberships.filter((m) => m.status === 'pending'),
    ),
  } as unknown as LoadsStore;
  const service = new AiEnqueueService(
    publisher,
    runs,
    fieldConfig,
    loads,
    () => new Date('2026-11-20T10:00:00Z'),
  );
  return {
    service,
    publisher,
    runs,
    fieldConfig: fieldConfig as FakeFieldConfigEffective,
  };
}

const aiLines = () =>
  logged
    .filter((l) => l.includes('"ai_enqueue"'))
    .map((l) => JSON.parse(l) as Record<string, unknown>);

describe('enqueueLot (FR-2)', () => {
  it('sends one job per pending membership and eligible field, then SETs expected', async () => {
    const { service, publisher, runs } = build();
    await service.enqueueLot(
      LOAD,
      [
        member(1001),
        member(1002, 'innovation_development'),
        member(1003, 'knowledge_product', 'not_in_qa'),
        member(1004, 'knowledge_product', 'auto_validated'),
      ],
      new AiTally(),
    );
    expect(publisher.sent).toEqual([
      {
        runId: 'load-7',
        resultCode: '1001',
        snapKey: KEY,
        fieldKey: 'general.gender_tag',
        promptVersion: 'v2-1.0.0',
      },
      {
        runId: 'load-7',
        resultCode: '1001',
        snapKey: KEY,
        fieldKey: 'general.poverty_tag',
        promptVersion: 'v2-1.0.0',
      },
      {
        runId: 'load-7',
        resultCode: '1002',
        snapKey: KEY,
        fieldKey: 'general.gender_tag',
        promptVersion: 'v2-1.0.0',
      },
      {
        runId: 'load-7',
        resultCode: '1002',
        snapKey: KEY,
        fieldKey: 'general.climate_tag',
        promptVersion: 'v2-1.0.0',
      },
      {
        runId: 'load-7',
        resultCode: '1002',
        snapKey: KEY,
        fieldKey: 'innovation_dev.readiness_level',
        promptVersion: 'v2-1.0.0',
      },
    ]);
    expect(runs.writes).toEqual([{ runId: 'load-7', expected: 5 }]);
    expect(aiLines()).toEqual([
      expect.objectContaining({
        event: 'ai_enqueue',
        route: 'lot',
        loadId: 7,
        outcome: 'ok',
        jobs: 5,
        sent: 5,
        expected: 5,
      }),
    ]);
  });

  it('adds lots up and does not double a lot sent twice (SET, DD-1)', async () => {
    const { service, publisher, runs } = build();
    const tally = new AiTally();
    await service.enqueueLot(LOAD, [member(1001), member(1002)], tally);
    await service.enqueueLot(LOAD, [member(1003)], tally);
    // The same lot again (a retried lot): same bodies, expected unchanged.
    await service.enqueueLot(LOAD, [member(1003)], tally);
    expect(runs.writes.map((w) => w.expected)).toEqual([4, 6, 6]);
    expect(runs.expected.get('load-7')).toBe(6);
    expect(publisher.sent.slice(4, 6)).toEqual(publisher.sent.slice(6));
  });

  it('reads the configuration once per result type and load', async () => {
    const { service, fieldConfig } = build();
    const tally = new AiTally();
    await service.enqueueLot(LOAD, [member(1001), member(1002)], tally);
    await service.enqueueLot(LOAD, [member(1003)], tally);
    expect(fieldConfig.calls).toEqual(['policy_change']);
  });

  it('a type whose configuration cannot be read gets no job; the rest go and the lot is not failed', async () => {
    const { service, publisher, fieldConfig } = build();
    fieldConfig.failing.add('innovation_development');
    await expect(
      service.enqueueLot(
        LOAD,
        [member(1001), member(1002, 'innovation_development')],
        new AiTally(),
      ),
    ).resolves.toBeUndefined();
    expect(publisher.sent.map((j) => j.resultCode)).toEqual(['1001', '1001']);
    expect(aiLines()).toEqual([
      expect.objectContaining({ outcome: 'failed', skippedTypes: 1, jobs: 2 }),
    ]);
  });

  it('never throws when SQS or DynamoDB fail (NFR-1): one failed line, ids and counts only', async () => {
    const { service, publisher, runs } = build();
    publisher.throwing = true;
    await expect(
      service.enqueueLot(LOAD, [member(1001)], new AiTally()),
    ).resolves.toBeUndefined();
    publisher.throwing = false;
    runs.throwing = true;
    await expect(
      service.enqueueLot(LOAD, [member(1002)], new AiTally()),
    ).resolves.toBeUndefined();
    const lines = aiLines();
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ outcome: 'failed', error: 'Error' });
    expect(lines[1]).toMatchObject({
      outcome: 'failed',
      counterFailed: 1,
      sent: 2,
    });
  });

  it('counts the jobs SQS refused as failed', async () => {
    const { service, publisher } = build();
    publisher.failPerCall = 1;
    await service.enqueueLot(LOAD, [member(1001)], new AiTally());
    expect(aiLines()).toEqual([
      expect.objectContaining({ outcome: 'failed', sent: 1, failed: 1 }),
    ]);
  });

  it('disabled: sends nothing, writes no counter, reads no configuration, logs `disabled`', async () => {
    const { service, publisher, runs, fieldConfig } = build();
    publisher.enabled = false;
    await service.enqueueLot(LOAD, [member(1001)], new AiTally());
    expect(publisher.sent).toEqual([]);
    expect(runs.writes).toEqual([]);
    expect(fieldConfig.calls).toEqual([]);
    expect(aiLines()).toEqual([
      expect.objectContaining({ route: 'lot', outcome: 'disabled' }),
    ]);
  });
});

// Spec bugfix/ai-enqueue-field-version: fields resolve by what the reviewer sees.
describe('field resolution (bugfix/ai-enqueue-field-version FR-1, FR-2)', () => {
  const fieldsOfJobs = (
    jobs: Array<{ resultCode: string; fieldKey: string }>,
  ) => jobs.map((j) => `${j.resultCode}:${j.fieldKey}`);

  it('regression: a timeline opened before every version still gets its jobs (lot and requeue)', async () => {
    const fieldConfig = new DisagreeingFieldConfig();
    const pending = [member(1001), member(1002), member(1003)];
    const { service, publisher } = build(pending, true, fieldConfig);
    await service.enqueueLot(LOAD, pending, new AiTally());
    expect(publisher.sent).toHaveLength(6);
    expect(fieldsOfJobs(publisher.sent)).toEqual([
      '1001:general.gender_tag',
      '1001:general.poverty_tag',
      '1002:general.gender_tag',
      '1002:general.poverty_tag',
      '1003:general.gender_tag',
      '1003:general.poverty_tag',
    ]);
    expect(aiLines()).toEqual([
      expect.objectContaining({
        route: 'lot',
        outcome: 'ok',
        jobs: 6,
        skippedTypes: 0,
      }),
    ]);
    expect(aiLines()[0]).not.toHaveProperty('skipReasons');

    publisher.sent.length = 0;
    expect(await service.requeue(11, 7)).toEqual({
      expected: 6,
      sent: 6,
      failed: 0,
    });
    expect(publisher.sent).toHaveLength(6);
    // akili-test: the requeue sends the same keys as the lot, and its line is clean.
    expect(fieldsOfJobs(publisher.sent)).toEqual([
      '1001:general.gender_tag',
      '1001:general.poverty_tag',
      '1002:general.gender_tag',
      '1002:general.poverty_tag',
      '1003:general.gender_tag',
      '1003:general.poverty_tag',
    ]);
    expect(aiLines()[1]).toMatchObject({
      route: 'requeue',
      outcome: 'ok',
      skippedTypes: 0,
    });
    expect(aiLines()[1]).not.toHaveProperty('skipReasons');
  });

  it('a pinned membership keeps its version N; an unstarted one gets the latest N+1', async () => {
    const fieldConfig = new DisagreeingFieldConfig();
    // N (id 40): gender and poverty. N+1 (latest): adds climate.
    fieldConfig.versions.set(40, {
      policy_change: ['general.gender_tag', 'general.poverty_tag'],
    });
    fieldConfig.latest = {
      policy_change: [
        'general.gender_tag',
        'general.climate_tag',
        'general.poverty_tag',
      ],
    };
    const pending = [
      member(1001, 'policy_change', 'pending', {
        pinnedVersion: 3,
        pinnedVersionId: 40,
      }),
      member(1002),
    ];
    const { service, publisher } = build(pending, true, fieldConfig);
    await service.requeue(11, 7);
    expect(fieldsOfJobs(publisher.sent)).toEqual([
      '1001:general.gender_tag',
      '1001:general.poverty_tag',
      '1002:general.gender_tag',
      '1002:general.climate_tag',
      '1002:general.poverty_tag',
    ]);
    expect(fieldConfig.versionCalls).toEqual(['policy_change:40']);
    expect(fieldConfig.currentCalls).toEqual(['policy_change']);
  });

  it('a pin whose version row is missing gets no job, no read and no fallback', async () => {
    const fieldConfig = new DisagreeingFieldConfig();
    const pending = [
      member(1001, 'policy_change', 'pending', {
        pinnedVersion: 3,
        pinnedVersionId: null,
      }),
      member(1002, 'policy_change', 'pending', {
        pinnedVersion: 3,
        pinnedVersionId: null,
      }),
    ];
    const { service, publisher } = build(pending, true, fieldConfig);
    await expect(service.requeue(11, 7)).resolves.toEqual({
      expected: 0,
      sent: 0,
      failed: 0,
    });
    expect(publisher.sent).toEqual([]);
    expect(fieldConfig.currentCalls).toEqual([]);
    expect(fieldConfig.versionCalls).toEqual([]);
    expect(fieldConfig.effectiveCalls).toEqual([]);
    expect(aiLines()).toEqual([
      expect.objectContaining({
        route: 'requeue',
        outcome: 'failed',
        skippedTypes: 1,
        skipReasons: 'pinned_version_missing=1',
      }),
    ]);
  });

  it('a cycle with no version: every lot of the load carries its reason, never a code or a message', async () => {
    const fieldConfig = new DisagreeingFieldConfig();
    fieldConfig.currentError = new FieldConfigNoVersionError(11);
    const { service, publisher } = build([], true, fieldConfig);
    const tally = new AiTally();
    await expect(
      service.enqueueLot(LOAD, [member(1001), member(1002)], tally),
    ).resolves.toBeUndefined();
    await expect(
      service.enqueueLot(LOAD, [member(1003)], tally),
    ).resolves.toBeUndefined();
    expect(publisher.sent).toEqual([]);
    expect(aiLines()).toEqual([
      expect.objectContaining({
        outcome: 'failed',
        skippedTypes: 1,
        skipReasons: 'no_version=1',
      }),
      expect.objectContaining({
        outcome: 'failed',
        skippedTypes: 1,
        skipReasons: 'no_version=1',
      }),
    ]);
    for (const line of logged) {
      expect(line).not.toMatch(/100[123]/);
      expect(line).not.toContain('resolves to no field configuration');
    }
    // One read for the type, across both lots.
    expect(fieldConfig.currentCalls).toEqual(['policy_change']);
  });

  it('maps each error to its own reason and adds them up to skippedTypes', async () => {
    const fieldConfig = new DisagreeingFieldConfig();
    fieldConfig.currentError = new TimelineNotFoundError(11);
    const { service } = build([], true, fieldConfig);
    await service.enqueueLot(
      LOAD,
      [member(1001), member(1002, 'knowledge_product')],
      new AiTally(),
    );
    expect(aiLines()[0]).toMatchObject({
      skippedTypes: 2,
      skipReasons: 'timeline_not_found=2',
    });
    fieldConfig.currentError = new Error('db_down');
    await service.enqueueLot(LOAD, [member(1004)], new AiTally());
    expect(aiLines()[1]).toMatchObject({
      skippedTypes: 1,
      skipReasons: 'error=1',
    });
  });

  // akili-test (FR-2): `type_not_in_timeline` and mixed reasons in ONE line add
  // up to skippedTypes; a readable pinned resolution beside them still sends.
  it('mixed skips in one requeue: each reason counted once, summing to skippedTypes, the readable pin still sends', async () => {
    const fieldConfig = new DisagreeingFieldConfig();
    fieldConfig.currentError = new FieldConfigTypeNotInTimelineError(
      11,
      'policy_change',
    );
    fieldConfig.versions.set(40, { policy_change: ['general.gender_tag'] });
    const pending = [
      member(1001),
      member(1002),
      member(1003, 'policy_change', 'pending', {
        pinnedVersion: 5,
        pinnedVersionId: null,
      }),
      member(1004, 'policy_change', 'pending', {
        pinnedVersion: 3,
        pinnedVersionId: 40,
      }),
    ];
    const { service, publisher } = build(pending, true, fieldConfig);
    await expect(service.requeue(11, 7)).resolves.toEqual({
      expected: 1,
      sent: 1,
      failed: 0,
    });
    expect(fieldsOfJobs(publisher.sent)).toEqual(['1004:general.gender_tag']);
    const line = aiLines()[0];
    expect(line).toMatchObject({
      route: 'requeue',
      outcome: 'failed',
      skippedTypes: 2,
    });
    expect(String(line.skipReasons).split(',').sort()).toEqual([
      'pinned_version_missing=1',
      'type_not_in_timeline=1',
    ]);
    expect(JSON.stringify(line)).not.toMatch(/100[1-4]|does not cover/);
  });

  it('reads once per resolution per load: currentFor per type, versionItems per (type, pin), effectiveFor never', async () => {
    const fieldConfig = new DisagreeingFieldConfig();
    fieldConfig.versions.set(40, { policy_change: ['general.gender_tag'] });
    fieldConfig.versions.set(41, { policy_change: ['general.poverty_tag'] });
    const lotA = [member(1001), member(1002, 'knowledge_product')];
    const lotB = [member(1003), member(1004, 'knowledge_product')];
    const { service } = build([], true, fieldConfig);
    const tally = new AiTally();
    await service.enqueueLot(LOAD, lotA, tally);
    await service.enqueueLot(LOAD, lotB, tally);
    expect(fieldConfig.currentCalls).toEqual([
      'policy_change',
      'knowledge_product',
    ]);

    const pinned = [
      member(2001, 'policy_change', 'pending', {
        pinnedVersion: 3,
        pinnedVersionId: 40,
      }),
      member(2002, 'policy_change', 'pending', {
        pinnedVersion: 3,
        pinnedVersionId: 40,
      }),
      member(2003, 'policy_change', 'pending', {
        pinnedVersion: 4,
        pinnedVersionId: 41,
      }),
    ];
    const second = build(pinned, true, fieldConfig);
    await second.service.requeue(11, 7);
    expect(fieldConfig.versionCalls).toEqual([
      'policy_change:40',
      'policy_change:41',
    ]);
    expect(fieldConfig.effectiveCalls).toEqual([]);
  });
});

describe('requeue and status (FR-3)', () => {
  it('resends the jobs of the pending memberships and SETs expected', async () => {
    const { service, publisher, runs } = build([
      member(1001),
      member(1002, 'policy_change', 'auto_validated'),
    ]);
    expect(await service.requeue(11, 7)).toEqual({
      expected: 2,
      sent: 2,
      failed: 0,
    });
    expect(await service.requeue(11, 7)).toEqual({
      expected: 2,
      sent: 2,
      failed: 0,
    });
    expect(publisher.sent).toHaveLength(4);
    expect(runs.expected.get('load-7')).toBe(2);
  });

  it('404 for a load not of the timeline, before anything else', async () => {
    const { service } = build();
    await expect(service.requeue(12, 7)).rejects.toBeInstanceOf(
      LoadNotFoundError,
    );
    await expect(service.status(11, 8)).rejects.toBeInstanceOf(
      LoadNotFoundError,
    );
  });

  it('409 AI_JOBS_DISABLED when no queue is configured, for both routes', async () => {
    const { service, publisher } = build([member(1001)]);
    publisher.enabled = false;
    await expect(service.requeue(11, 7)).rejects.toBeInstanceOf(
      AiJobsDisabledError,
    );
    await expect(service.status(11, 7)).rejects.toBeInstanceOf(
      AiJobsDisabledError,
    );
    expect(publisher.sent).toEqual([]);
  });

  it('status: complete only when produced + unavailable == expected and none failed', async () => {
    const { service, runs } = build();
    expect(await service.status(11, 7)).toEqual({
      runId: 'load-7',
      expected: 0,
      produced: 0,
      unavailable: 0,
      failed: 0,
      complete: false,
    });
    runs.expected.set('load-7', 5);
    runs.worker.set('load-7', { produced: 3, unavailable: 1, failed: 1 });
    expect((await service.status(11, 7)).complete).toBe(false);
    runs.worker.set('load-7', { produced: 3, unavailable: 2, failed: 0 });
    expect(await service.status(11, 7)).toEqual({
      runId: 'load-7',
      expected: 5,
      produced: 3,
      unavailable: 2,
      failed: 0,
      complete: true,
    });
  });
});
