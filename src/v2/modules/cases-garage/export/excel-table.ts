import type * as ExcelJS from 'exceljs';

/** Bảng chuẩn của file xuất: dòng 1 tổng, dòng 2 tổng theo bộ lọc, dòng 4 tiêu đề, dữ liệu từ dòng 5. */

export const FIRST_DATA_ROW = 5;
const HEADER_ROW = 4;
const FONT = 'Calibri';

export type ExcelCell = string | number | Date | null;

export interface ExcelColumn<T> {
  key: string;
  header: string;
  width: number;
  align?: 'left' | 'center' | 'right';
  numFmt?: string;
  /** Có dòng SUM và SUBTOTAL. */
  sum?: boolean;
  value: (row: T, index: number) => ExcelCell;
}

export const borderThin: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
  bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
  left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
  right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
};

export const solid = (argb: string): ExcelJS.Fill => ({
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb },
});

/** Số thứ tự cột (từ 1) → chữ cột: 1 → A, 27 → AA. */
export function columnLetterOf(index: number): string {
  let rest = index;
  let letter = '';
  while (rest > 0) {
    const mod = (rest - 1) % 26;
    letter = String.fromCharCode(65 + mod) + letter;
    rest = Math.floor((rest - mod) / 26);
  }
  return letter;
}

export const money = <T>(
  key: string,
  header: string,
  value: (row: T) => number | null,
  width = 20,
): ExcelColumn<T> => ({
  key,
  header,
  width,
  align: 'right',
  numFmt: '#,##0.00',
  sum: true,
  value,
});

export interface WriteTableOptions {
  /** Cột đặt nhãn tổng. */
  labelKey: string;
  /** Cột biên lãi: dòng tổng chia tổng lãi cho tổng doanh thu. */
  margin?: { key: string; revenueKey: string; profitKey: string };
}

export interface WrittenTable {
  /** Tổng các ô số của cột `sum`; ô trống không tính. */
  sums: Record<string, number>;
  lastRow: number;
}

export function writeTable<T>(
  sheet: ExcelJS.Worksheet,
  columns: ExcelColumn<T>[],
  rows: T[],
  options: WriteTableOptions,
): WrittenTable {
  sheet.columns = columns.map((c) => ({ key: c.key, width: c.width }));
  for (let i = 0; i < HEADER_ROW; i++) sheet.addRow([]);

  const sums: Record<string, number> = {};
  for (const c of columns) if (c.sum) sums[c.key] = 0;

  rows.forEach((data, index) => {
    const values = columns.map((c) => c.value(data, index));
    const row = sheet.addRow(values);
    row.height = 20;
    columns.forEach((c, i) => {
      const cell = row.getCell(i + 1);
      cell.font = { name: FONT, size: 10 };
      cell.border = borderThin;
      cell.alignment = { horizontal: c.align, vertical: 'middle' };
      if (c.numFmt) cell.numFmt = c.numFmt;
      const v = values[i];
      if (c.sum && typeof v === 'number') sums[c.key] += v;
    });
  });

  const lastRow = Math.max(FIRST_DATA_ROW, sheet.rowCount);
  writeHeader(sheet, columns);
  writeTotals(sheet, columns, sums, lastRow, options);
  sheet.views = [{ state: 'frozen', ySplit: HEADER_ROW }];
  sheet.autoFilter = {
    from: { row: HEADER_ROW, column: 1 },
    to: { row: lastRow, column: columns.length },
  };
  return { sums, lastRow };
}

function writeHeader<T>(
  sheet: ExcelJS.Worksheet,
  columns: ExcelColumn<T>[],
): void {
  const header = sheet.getRow(HEADER_ROW);
  header.height = 28;
  columns.forEach((c, i) => {
    const cell = header.getCell(i + 1);
    cell.value = c.header;
    cell.font = {
      name: FONT,
      size: 11,
      bold: true,
      color: { argb: 'FFFFFFFF' },
    };
    cell.fill = solid('FF334155');
    cell.border = borderThin;
    cell.alignment = {
      horizontal: 'center',
      vertical: 'middle',
      wrapText: true,
    };
  });
  sheet.getRow(3).height = 10;
}

function writeTotals<T>(
  sheet: ExcelJS.Worksheet,
  columns: ExcelColumn<T>[],
  sums: Record<string, number>,
  lastRow: number,
  { labelKey, margin }: WriteTableOptions,
): void {
  const letterOf = (key: string) => {
    const i = columns.findIndex((c) => c.key === key);
    return i < 0 ? null : columnLetterOf(i + 1);
  };
  const totals = [
    { row: 1, label: 'TỔNG CỘNG (SUM)', fill: 'FFF1F5F9', fn: 'SUM(' },
    {
      row: 2,
      label: 'TỔNG THEO BỘ LỌC (SUBTOTAL)',
      fill: 'FFEFF6FF',
      fn: 'SUBTOTAL(9,',
    },
  ];
  for (const total of totals) {
    const row = sheet.getRow(total.row);
    row.height = 22;
    columns.forEach((c, i) => {
      const cell = row.getCell(i + 1);
      cell.font = { name: FONT, size: 10.5, bold: true };
      cell.fill = solid(total.fill);
      cell.border = borderThin;
      cell.alignment = { horizontal: c.align, vertical: 'middle' };
      if (c.key === labelKey) cell.value = total.label;
      if (c.sum) {
        const letter = columnLetterOf(i + 1);
        cell.value = {
          formula: `${total.fn}${letter}${FIRST_DATA_ROW}:${letter}${lastRow})`,
          result: sums[c.key],
        };
        cell.numFmt = c.numFmt ?? '#,##0';
      }
      if (margin?.key === c.key) {
        const revenue = letterOf(margin.revenueKey);
        const profit = letterOf(margin.profitKey);
        if (!revenue || !profit) return;
        const base = sums[margin.revenueKey] ?? 0;
        cell.value = {
          formula: `IF(${revenue}${total.row}>0,${profit}${total.row}/${revenue}${total.row},0)`,
          result: base > 0 ? (sums[margin.profitKey] ?? 0) / base : 0,
        };
        cell.numFmt = '0.0%';
      }
    });
  }
}
