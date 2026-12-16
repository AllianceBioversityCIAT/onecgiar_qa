import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The ESM boot evaluates decorators in import order: a model file that imports a
// file which imports it back reads a class before it exists (TDZ) and the server
// does not start. Vitest's transform does not reproduce that order, so this pins
// the imports themselves. (dev deploys 196-199, 2026-12-15.)
const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), 'utf8');

describe('model files: no import cycle between the assessment and SP view models', () => {
  it('assessment.model.ts imports sp-view.model.ts, so sp-view.model.ts never imports assessment.model.ts', () => {
    expect(read('./assessment.model.ts')).toMatch(
      /from '\.\.\/sp-view\/models\/sp-view\.model\.js'/,
    );
    expect(read('../sp-view/models/sp-view.model.ts')).not.toMatch(
      /from '\.\.\/\.\.\/models\/assessment\.model\.js'/,
    );
  });

  it('the reporting-change model imports no other model file', () => {
    expect(read('./reporting-change.model.ts')).not.toMatch(
      /from '\.\.?\/.*model\.js'/,
    );
  });
});
