import { PassThrough } from 'node:stream';
import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import type { ExportCell } from './comments-export.rows.js';
import { writeXlsx } from './xlsx-writer.js';

// F-061: the streamed .xlsx opens, keeps text as text and refuses to look whole
// when the rows fail half way.

async function* from(rows: readonly ExportCell[][]) {
  for (const row of rows) yield row;
}

async function collect(
  write: (out: PassThrough) => Promise<number>,
): Promise<{ bytes: Buffer; count: number }> {
  const out = new PassThrough();
  const chunks: Buffer[] = [];
  out.on('data', (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<void>((resolve) => out.on('end', resolve));
  const count = await write(out);
  await done;
  return { bytes: Buffer.concat(chunks), count };
}

describe('writeXlsx (F-061)', () => {
  it('writes a sheet Excel can open: header, rows, frozen top row, filter', async () => {
    const { bytes, count } = await collect((out) =>
      writeXlsx(
        out,
        'Comments',
        ['Result code', 'Comment'],
        from([
          [4512, 'Tom & Jerry <b>"quoted"</b>'],
          [4513, 'control\u0001char'],
          [4514, '=HYPERLINK("http://evil")'],
          [4515, null],
        ]),
      ),
    );
    expect(count).toBe(4);
    // A zip: local file header magic.
    expect(bytes.subarray(0, 2).toString()).toBe('PK');

    const book = new ExcelJS.Workbook();
    await book.xlsx.load(bytes);
    const sheet = book.getWorksheet('Comments')!;
    expect(sheet).toBeDefined();
    expect(sheet.getRow(1).values).toEqual([
      undefined,
      'Result code',
      'Comment',
    ]);
    expect(sheet.getRow(1).font?.bold).toBe(true);
    expect(sheet.getCell('A2').value).toBe(4512);
    expect(sheet.getCell('B2').value).toBe('Tom & Jerry <b>"quoted"</b>');
    expect(sheet.getCell('B3').value).toBe('controlchar');
    // Text, not a formula.
    expect(sheet.getCell('B4').value).toBe('=HYPERLINK("http://evil")');
    expect(sheet.getCell('B4').type).toBe(ExcelJS.ValueType.String);
    expect(sheet.views[0]).toMatchObject({ state: 'frozen', ySplit: 1 });
    expect(sheet.autoFilter).toBeDefined();
    expect(sheet.rowCount).toBe(5);
  });

  it('cuts the sheet name to 31 characters', async () => {
    const { bytes } = await collect((out) =>
      writeXlsx(out, 'x'.repeat(40), ['A'], from([])),
    );
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(bytes);
    expect(book.worksheets[0].name).toBe('x'.repeat(31));
  });

  it('rejects when the rows fail, and never ends the file', async () => {
    const out = new PassThrough();
    let ended = false;
    out.on('end', () => (ended = true));
    out.resume();
    async function* failing() {
      yield [1] as ExportCell[];
      throw new Error('db down');
    }
    await expect(writeXlsx(out, 'Comments', ['A'], failing())).rejects.toThrow(
      'db down',
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(ended).toBe(false);
  });
});
