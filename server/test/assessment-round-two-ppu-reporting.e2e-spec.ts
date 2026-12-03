// @akili-spec escalation/round-2-ppu
import {
  bearer,
  buildAssessmentApp,
  type AssessmentApp,
} from './support/assessment-app.js';
import { ASSESSED, resultPath } from './support/assessment-seed.js';
import { IN_PPU_STEP, seedPpuWorld } from './support/round-two-fixture.js';
import type {
  FeedDetails,
  FeedDetailsQuery,
  FeedRelease,
  FeedReleaseQuery,
} from '../src/ingestion/results-feed.port.js';

// P2-3917 AC6 over real HTTP (FR-9, DD-P6): when the PPU opens a result with
// open cases, the case fields are read from Reporting and compared with the
// round-2 snapshot; the first date a difference is seen is stored and shown as
// `changedInReporting`. A Reporting failure never breaks the view (NFR-4).

const SECOND = ASSESSED[2]!;
const FIRST = ASSESSED[3]!;
const ppu = () => bearer('sub-ppu');
const tpb = () => bearer('sub-tpb');
/** What the round-2 snapshot holds for the first case field (the loaded fixture carries only a title). */
const SNAPSHOT_VALUE = 'Original in snapshot';

describe('Changed in Reporting Tool (e2e, P2-3917 AC6)', () => {
  let a: AssessmentApp;
  let code: number;
  let roundTwoId: number;

  const seed = async () => {
    a = await buildAssessmentApp(IN_PPU_STEP);
    const built = await seedPpuWorld(a, {
      core: [SECOND, FIRST],
      decided: [
        { id: 7001, fieldKey: FIRST },
        { id: 7002, fieldKey: SECOND },
      ],
    });
    code = built.code;
    roundTwoId = built.roundTwoId;
    // The loaded snapshot holds no value for the case field: give it one, so "back to the snapshot" is a real state.
    const readSnapshot = a.snapshots.get.bind(a.snapshots);
    vi.spyOn(a.snapshots, 'get').mockImplementation(async (resultCode, sk) => {
      const found = await readSnapshot(resultCode, sk);
      return found === null
        ? null
        : { ...found, values: { ...found.values, [FIRST]: SNAPSHOT_VALUE } };
    });
  };
  /** Reporting answers the case fields with `values` (the snapshot holds neither key). */
  const reportingHas = (
    values: Record<string, unknown>,
    labels?: Record<string, Record<string, string | null>>,
  ) =>
    a.feed.script('details', (q: FeedDetailsQuery): FeedDetails => ({
      phase: q.phaseYear,
      catalogVersion: '1',
      results: q.resultIds.map((resultId) => ({
        resultId,
        resultCode: code,
        resultTypeKey: 'policy_change',
        values,
        ...(labels === undefined ? {} : { labels }),
      })),
      notEligible: [],
    }));
  const fieldOf = (data: any, key: string) =>
    data.sections
      .flatMap((s: { fields: Array<{ key: string }> }) => s.fields)
      .find((f: { key: string }) => f.key === key);
  const open = async (token = ppu()) =>
    (await a.send('get', resultPath('', code), { token })).body.data;

  afterEach(async () => {
    await a.app.close();
  });

  it('marks the changed case field with the date first seen, and keeps that date on a later open', async () => {
    await seed();
    reportingHas({ [FIRST]: 'Corrected in Reporting' });

    const first = await open();
    // @akili-spec bugfix/round-2-review-labels (FR-7): the PPU read carries the raw current value; the field's own value stays the snapshot.
    expect(fieldOf(first, FIRST).changedInReporting).toEqual({
      detectedAt: '2026-12-04T10:00:00.000Z',
      value: 'Corrected in Reporting',
    });
    expect(fieldOf(first, FIRST).value).toBe(SNAPSHOT_VALUE);
    expect(fieldOf(first, SECOND).changedInReporting).toBeUndefined();
    // One details call, for this result and the open cases' fields only.
    expect(a.feed.callsOf('details')).toEqual([
      {
        phaseYear: expect.any(Number),
        resultIds: [expect.any(Number)],
        fieldKeys: [SECOND, FIRST].sort(),
      },
    ]);
    expect(a.world.reportingChanges).toEqual([
      {
        timelineResultId: roundTwoId,
        fieldKey: FIRST,
        detectedAt: new Date('2026-12-04T10:00:00.000Z'),
      },
    ]);

    a.setClock(new Date('2026-12-05T09:00:00Z'));
    const later = await open();
    expect(fieldOf(later, FIRST).changedInReporting).toEqual({
      detectedAt: '2026-12-04T10:00:00.000Z',
      value: 'Corrected in Reporting',
    });
    // Other readers of a result in step 5 see the mark too, without asking Reporting.
    const calls = a.feed.callsOf('details').length;
    // The TPB reader does not read Reporting: the date, no value (FR-7 BUT).
    const tpbMark = fieldOf(await open(tpb()), FIRST).changedInReporting;
    expect(tpbMark).toEqual({ detectedAt: '2026-12-04T10:00:00.000Z' });
    expect(tpbMark).not.toHaveProperty('value');
    expect(a.feed.callsOf('details')).toHaveLength(calls);
  });

  it('shows the current value when Reporting went back to the snapshot after the date was stored (FR-7)', async () => {
    await seed();
    // One scripted answer (the fake feed keeps its last one), read live: the test edits what Reporting holds.
    const held: Record<string, unknown> = { [FIRST]: 'Corrected in Reporting' };
    reportingHas(held);
    await open();
    // Reporting now holds the snapshot value again: nothing differs, the read still succeeds.
    held[FIRST] = SNAPSHOT_VALUE;
    const calls = a.feed.callsOf('details').length;
    const mark = fieldOf(await open(), FIRST).changedInReporting;
    expect(a.feed.callsOf('details')).toHaveLength(calls + 1);
    expect(mark).toEqual({
      detectedAt: '2026-12-04T10:00:00.000Z',
      value: SNAPSHOT_VALUE,
    });
  });

  it('keeps the stored date without a value when the later Reporting read fails (FR-7)', async () => {
    await seed();
    // The fake feed answers its queue in order: the first open reads the value, the next fails.
    reportingHas({ [FIRST]: 'Corrected in Reporting' });
    a.feed.script('details', new Error('reporting down'));
    await open();
    const calls = a.feed.callsOf('details').length;
    const mark = fieldOf(await open(), FIRST).changedInReporting;
    // The failing read ran (one more details call) and left no value.
    expect(a.feed.callsOf('details')).toHaveLength(calls + 1);
    expect(mark).toEqual({ detectedAt: '2026-12-04T10:00:00.000Z' });
    expect(mark).not.toHaveProperty('value');
  });

  // @akili-spec bugfix/round-2-review-labels (FR-7, DD-5): the labels of the same read, cut to the field's lists.
  it('carries the Reporting labels of the field lists next to the value, and only those (FR-7)', async () => {
    await seed();
    // SECOND names the `initiatives` list; FIRST (the title) names none.
    reportingHas(
      { [SECOND]: 22 },
      {
        initiatives: { '21': 'Not Targeted', '22': 'Significant' },
        unrelated_list: { '1': 'Never shown' },
      },
    );
    const mark = fieldOf(await open(), SECOND).changedInReporting;
    expect(mark).toEqual({
      detectedAt: '2026-12-04T10:00:00.000Z',
      value: 22,
      labels: { initiatives: { '21': 'Not Targeted', '22': 'Significant' } },
    });
    expect(mark.labels).not.toHaveProperty('unrelated_list');
  });

  it('leaves labels out when Reporting sent none for the field lists (FR-7)', async () => {
    await seed();
    reportingHas(
      { [FIRST]: 'Corrected in Reporting', [SECOND]: 22 },
      { unrelated_list: { '1': 'Never shown' } },
    );
    const opened = await open();
    for (const key of [FIRST, SECOND]) {
      const mark = fieldOf(opened, key).changedInReporting;
      expect(mark.value).toBeDefined();
      expect(mark).not.toHaveProperty('labels');
    }
  });

  it('leaves labels out with the value when the later read fails, and for the TPB (FR-7)', async () => {
    await seed();
    reportingHas({ [SECOND]: 22 }, { initiatives: { '22': 'Significant' } });
    a.feed.script('details', new Error('reporting down'));
    await open();
    const mark = fieldOf(await open(), SECOND).changedInReporting;
    expect(mark).toEqual({ detectedAt: '2026-12-04T10:00:00.000Z' });
    expect(mark).not.toHaveProperty('labels');
    const tpbMark = fieldOf(await open(tpb()), SECOND).changedInReporting;
    expect(tpbMark).not.toHaveProperty('labels');
  });

  it('marks nothing when Reporting holds the snapshot values', async () => {
    await seed();
    // A first open with Reporting down shows the snapshot values the TPB judged.
    a.feed.script('details', new Error('reporting down'));
    const before = await open();
    const snapshotValues = Object.fromEntries(
      [FIRST, SECOND]
        .filter((key) => !fieldOf(before, key).notApplicable)
        .map((key) => [key, fieldOf(before, key).value]),
    );
    a.feed.calls.length = 0;
    reportingHas(snapshotValues);
    const opened = await open();
    expect(a.feed.callsOf('details')).toHaveLength(1);
    expect(fieldOf(opened, FIRST).changedInReporting).toBeUndefined();
    expect(fieldOf(opened, SECOND).changedInReporting).toBeUndefined();
    expect(a.world.reportingChanges).toEqual([]);
  });

  it('opens the view when Reporting fails, with no mark', async () => {
    await seed();
    a.feed.script('details', new Error('reporting down'));
    const res = await a.send('get', resultPath('', code), { token: ppu() });
    expect(res.status).toBe(200);
    expect(fieldOf(res.body.data, FIRST).changedInReporting).toBeUndefined();
  });

  it('stops asking Reporting once the result is Quality Assessed, and keeps the marks', async () => {
    await seed();
    reportingHas({ [FIRST]: 'Corrected' });
    a.feed.script('release', (q: FeedReleaseQuery): FeedRelease => ({
      phaseYear: q.phaseYear,
      released: [],
      notReleased: [],
    }));
    await open();
    for (const id of [7001, 7002]) {
      await a.send('put', resultPath(`/decisions/${id}`, code), {
        token: ppu(),
        body: { decision: 'ppu_done' },
      });
    }
    const calls = a.feed.callsOf('details').length;
    const after = await open();
    expect(after.header.status).toBe('quality_assessed');
    expect(a.feed.callsOf('details')).toHaveLength(calls);
    const kept = fieldOf(after, FIRST).changedInReporting;
    expect(kept).toEqual({ detectedAt: '2026-12-04T10:00:00.000Z' });
    expect(kept).not.toHaveProperty('value');
  });
});
