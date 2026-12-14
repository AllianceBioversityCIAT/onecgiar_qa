// @akili-spec changes/move-ahead-early
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { toFieldErrors } from '../../common/validation.js';
import { StartLoadDto } from './start-load.dto.js';

// The same options as the global ValidationPipe (configure-app.ts).
async function fieldsOf(body: Record<string, unknown>) {
  const errors = await validate(plainToInstance(StartLoadDto, body), {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  return toFieldErrors(errors).map(({ field, code }) => ({ field, code }));
}

const cell = (programId: unknown, resultTypeKey: unknown) => ({
  programId,
  resultTypeKey,
});

describe('StartLoadDto (the pipe judges the shape only, move-ahead-early MAE-R-2)', () => {
  it('the empty body {} is still valid: today\'s load', async () => {
    expect(await fieldsOf({})).toEqual([]);
  });

  it('accepts one well-formed cell', async () => {
    expect(
      await fieldsOf({ earlyCells: [cell(3, 'innovation_development')] }),
    ).toEqual([]);
  });

  it('accepts 200 distinct cells and refuses 201 naming earlyCells', async () => {
    const many = (count: number) =>
      Array.from({ length: count }, (_, n) => cell(n + 1, 'kp'));
    expect(await fieldsOf({ earlyCells: many(200) })).toEqual([]);
    expect(await fieldsOf({ earlyCells: many(201) })).toEqual([
      { field: 'earlyCells', code: 'INVALID' },
    ]);
  });

  it('an empty list is refused naming earlyCells', async () => {
    expect(await fieldsOf({ earlyCells: [] })).toEqual([
      { field: 'earlyCells', code: 'INVALID' },
    ]);
  });

  it('a duplicated cell is refused naming earlyCells, while the same program with another type is not a duplicate', async () => {
    expect(
      await fieldsOf({ earlyCells: [cell(3, 'kp'), cell(3, 'kp')] }),
    ).toEqual([{ field: 'earlyCells', code: 'INVALID' }]);
    expect(
      await fieldsOf({ earlyCells: [cell(3, 'kp'), cell(3, 'policy')] }),
    ).toEqual([]);
  });

  it.each([
    ['a program id of 0', cell(0, 'kp'), 'earlyCells[0].programId'],
    ['a negative program id', cell(-4, 'kp'), 'earlyCells[0].programId'],
    ['a fractional program id', cell(1.5, 'kp'), 'earlyCells[0].programId'],
    ['a program id as text', cell('3', 'kp'), 'earlyCells[0].programId'],
    ['a missing program id', { resultTypeKey: 'kp' }, 'earlyCells[0].programId'],
    ['an empty type key', cell(3, ''), 'earlyCells[0].resultTypeKey'],
    ['a type key over 64', cell(3, 'k'.repeat(65)), 'earlyCells[0].resultTypeKey'],
    ['a type key as a number', cell(3, 7), 'earlyCells[0].resultTypeKey'],
    ['a missing type key', { programId: 3 }, 'earlyCells[0].resultTypeKey'],
  ])('a malformed cell (%s) is refused naming its field', async (_name, bad, field) => {
    const fields = await fieldsOf({ earlyCells: [bad] });
    expect(fields.map((f) => f.field)).toEqual([field]);
  });

  it('a cell that is not an object is refused naming the item', async () => {
    const fields = await fieldsOf({ earlyCells: [7] });
    expect(fields.length).toBeGreaterThan(0);
    expect(fields.every((f) => f.field.startsWith('earlyCells'))).toBe(true);
  });

  it('earlyCells that is not a list, or is null, is refused naming earlyCells', async () => {
    expect(await fieldsOf({ earlyCells: 'SP03' })).toEqual([
      { field: 'earlyCells', code: 'INVALID' },
    ]);
    expect(await fieldsOf({ earlyCells: null })).toEqual([
      { field: 'earlyCells', code: 'REQUIRED' },
    ]);
  });

  it('any other key is still refused (the body keeps refusing unknown keys)', async () => {
    expect(await fieldsOf({ timelineId: 12 })).toEqual([
      { field: 'timelineId', code: 'UNKNOWN_FIELD' },
    ]);
    expect(
      await fieldsOf({ earlyCells: [cell(3, 'kp')], extra: true }),
    ).toEqual([{ field: 'extra', code: 'UNKNOWN_FIELD' }]);
  });
});
