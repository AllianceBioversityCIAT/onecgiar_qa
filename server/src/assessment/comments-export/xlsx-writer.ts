// F-061: a one-sheet .xlsx written as a stream (exceljs `WorkbookWriter`), so a
// large timeline never sits whole in memory: each row is committed and flushed
// as it is read. Cells are plain values (text or number), never a formula
// object, so a comment that starts with `=` stays text. exceljs escapes XML and
// drops the control characters XML 1.0 refuses.
import type { Writable } from 'node:stream';
import ExcelJS from 'exceljs';
import type { ExportCell } from './comments-export.rows.js';

export const XLSX_MIME =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Excel's limit on a sheet name. */
const MAX_SHEET_NAME = 31;

/** Column widths (characters): wide for the texts, narrow for codes and dates. */
function widthOf(header: string): number {
  if (/Comment$|text$|answer$|Title|comment$/i.test(header)) return 48;
  if (/date|at$/i.test(header)) return 18;
  if (/code|Round|As Admin|PPU/i.test(header)) return 12;
  return 24;
}

/**
 * Writes the sheet to `out` and ends it. The header row is bold, frozen and
 * filtered. Resolves with the number of data rows once the file is complete;
 * rejects (the zip left without its central directory, so it never opens as
 * if it were whole) when `rows` throws.
 */
export async function writeXlsx(
  out: Writable,
  sheetName: string,
  header: readonly string[],
  rows: AsyncIterable<readonly ExportCell[]>,
): Promise<number> {
  const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({
    stream: out,
    useStyles: true,
    useSharedStrings: false,
  });
  const sheet = workbook.addWorksheet(sheetName.slice(0, MAX_SHEET_NAME), {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  sheet.columns = header.map((name) => ({
    header: name,
    width: widthOf(name),
  }));
  sheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: header.length },
  };
  const top = sheet.getRow(1);
  top.font = { bold: true };
  top.commit();
  let count = 0;
  for await (const cells of rows) {
    sheet.addRow([...cells]).commit();
    count++;
  }
  sheet.commit();
  await workbook.commit();
  return count;
}
