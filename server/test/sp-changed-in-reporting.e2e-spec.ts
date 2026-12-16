// @akili-spec changes/sp-changed-in-reporting (CIR-R-1, CIR-R-3, CIR-NFR-3)
import type { FeedDetailsQuery } from '../src/ingestion/results-feed.port.js';
import {
  buildAssessmentApp,
  type AssessmentApp,
} from './support/assessment-app.js';
import { FIELD_B, IN_STEP_2, seedSpWorld } from './support/sp-seed.js';

type Field = { key: string; changedInReporting?: Record<string, unknown> };

const fieldsOf = (data: {
  sections: Array<{ fields: Field[] }>;
  other: Field[];
}): Field[] => [...data.sections.flatMap((s) => s.fields), ...data.other];

// The seed holds an accepted, program-visible comment on FIELD_B and the
// programs step is in progress.
describe('SP view: accepted field changed in Reporting (e2e)', () => {
  let a: AssessmentApp;
  let path: string;
  let token: string;

  beforeEach(async () => {
    a = await buildAssessmentApp(IN_STEP_2);
    const w = await seedSpWorld(a);
    path = `/sp/timelines/1/results/${w.codeA}`;
    token = await a.spLogin();
  });
  afterEach(async () => {
    await a.app.close();
  });

  const open = async () =>
    fieldsOf((await a.spSend('get', path, token).expect(200)).body.data);

  it('marks the changed accepted field with the date and the value, and no other field', async () => {
    a.feed.script('details', (q: FeedDetailsQuery) => ({
      phase: q.phaseYear,
      catalogVersion: '1',
      results: q.resultIds.map((resultId) => ({
        resultId,
        resultCode: 0,
        resultTypeKey: 'policy_change',
        values: { [FIELD_B]: 'Changed in Reporting' },
      })),
      notEligible: [],
    }));

    const fields = await open();

    const mark = fields.find((f) => f.key === FIELD_B)?.changedInReporting;
    expect(mark).toEqual({
      detectedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/),
      value: 'Changed in Reporting',
    });
    expect(
      fields.filter((f) => f.key !== FIELD_B && 'changedInReporting' in f),
    ).toEqual([]);
  });

  it('keeps the date and drops the value when Reporting is down on the next open', async () => {
    a.feed.script(
      'details',
      (q: FeedDetailsQuery) => ({
        phase: q.phaseYear,
        catalogVersion: '1',
        results: q.resultIds.map((resultId) => ({
          resultId,
          resultCode: 0,
          resultTypeKey: 'policy_change',
          values: { [FIELD_B]: 'Changed in Reporting' },
        })),
        notEligible: [],
      }),
      new Error('Reporting down'),
    );
    const first = (await open()).find((f) => f.key === FIELD_B);

    const second = (await open()).find((f) => f.key === FIELD_B);

    expect(second?.changedInReporting).toEqual({
      detectedAt: first?.changedInReporting?.['detectedAt'],
    });
  });
});
