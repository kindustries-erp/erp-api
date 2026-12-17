import * as ExcelJS from 'exceljs';

import {
  ImportReferenceSheet,
  ImportSchema,
  ImportTemplateOptions,
} from './xlsx-import.types';

/** Sheet ẩn chứa danh sách giá trị cho dropdown enum. */
export const IMPORT_TEMPLATE_LIST_SHEET = '_DanhMuc';
const DEFAULT_VALIDATION_ROWS = 1000;
const HEADER_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFE7EEF7' },
};

function colLetter(index: number): string {
  let n = index;
  let s = '';
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function styleHeader(ws: ExcelJS.Worksheet, columnCount: number): void {
  const header = ws.getRow(1);
  header.font = { bold: true };
  header.alignment = {
    horizontal: 'center',
    vertical: 'middle',
    wrapText: true,
  };
  for (let c = 1; c <= columnCount; c++) header.getCell(c).fill = HEADER_FILL;
  ws.views = [{ state: 'frozen', xSplit: 0, ySplit: 1 }];
}

function addReferenceSheet(
  wb: ExcelJS.Workbook,
  ref: ImportReferenceSheet,
): void {
  const ws = wb.addWorksheet(ref.name);
  ws.columns = ref.columns.map((c) => ({
    header: c.header,
    width: c.width ?? 20,
  }));
  ref.rows.forEach((r) => ws.addRow(r));
  styleHeader(ws, ref.columns.length);
  if (ref.columns.length)
    ws.autoFilter = `A1:${colLetter(ref.columns.length)}1`;
}

/**
 * Sinh file template từ schema: header in đậm, cột bắt buộc có `(*)`, cố định dòng đầu,
 * dropdown cho cột enum (qua sheet ẩn), dòng ví dụ và các sheet tra cứu.
 */
export async function buildImportTemplate<T extends object>(
  schema: ImportSchema<T>,
  options: ImportTemplateOptions<T> = {},
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(
    options.sheetName ?? schema.sheetName ?? 'Template',
  );
  ws.columns = schema.columns.map((c) => {
    const header = c.required ? `${c.header} (*)` : c.header;
    return {
      header,
      key: c.key,
      width: c.width ?? Math.max(15, header.length + 4),
    };
  });
  styleHeader(ws, schema.columns.length);

  schema.columns.forEach((c, i) => {
    const cell = ws.getRow(1).getCell(i + 1);
    if (c.note) cell.note = c.note;
    if (c.type === 'date') ws.getColumn(i + 1).numFmt = 'dd/mm/yyyy';
  });

  const hasExample = schema.columns.some((c) => c.example !== undefined);
  const exampleRows =
    options.exampleRows ??
    (hasExample
      ? [
          Object.fromEntries(
            schema.columns.map((c) => [c.key, c.example]),
          ) as Partial<T>,
        ]
      : []);
  exampleRows.forEach((r) => ws.addRow(r));

  const enumColumns = schema.columns
    .map((c, i) => ({ c, col: i + 1 }))
    .filter(({ c }) => c.type === 'enum' && c.enumValues?.length);
  if (enumColumns.length) {
    const lists = wb.addWorksheet(IMPORT_TEMPLATE_LIST_SHEET, {
      state: 'veryHidden',
    });
    const lastRow = (options.validationRows ?? DEFAULT_VALIDATION_ROWS) + 1;
    enumColumns.forEach(({ c, col }, listIdx) => {
      const values = c.enumValues ?? [];
      const listCol = colLetter(listIdx + 1);
      values.forEach((v, i) => (lists.getCell(`${listCol}${i + 1}`).value = v));
      const formula = `'${IMPORT_TEMPLATE_LIST_SHEET}'!$${listCol}$1:$${listCol}$${values.length}`;
      for (let r = 2; r <= lastRow; r++) {
        ws.getCell(r, col).dataValidation = {
          type: 'list',
          allowBlank: !c.required,
          formulae: [formula],
          showErrorMessage: true,
          errorTitle: c.header,
          error: `Chỉ nhận: ${values.join(', ')}`,
        };
      }
    });
  }

  (options.referenceSheets ?? []).forEach((ref) => addReferenceSheet(wb, ref));
  options.decorate?.(wb, ws);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
