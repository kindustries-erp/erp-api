import * as ExcelJS from 'exceljs';

import type { InvoiceLineItemDto } from '../dto/invoice-line-item.dto';
import type { InvoiceLineListItemDto } from '../dto/invoice-line-list.dto';
import {
  COUNTED_TEXT,
  ITEM_SHEET_COLUMNS,
  LINE_SHEET_COLUMNS,
  type SheetColumn,
} from './invoice-lines-workbook.columns';

const HEADER_ROW = 3;

interface SheetInput<T> {
  name: string;
  title: string;
  subtitle: string;
  columns: SheetColumn<T>[];
  rows: T[];
  /** Dòng nào được cộng vào tổng; bỏ trống là cộng hết. */
  counted?: { header: string; test: (row: T) => boolean };
}

/** Dòng 1 tiêu đề, dòng 2 mô tả bộ lọc, dòng 3 tiêu đề cột, dữ liệu từ dòng 4, cuối là dòng tổng. */
function addSheet<T>(wb: ExcelJS.Workbook, input: SheetInput<T>): void {
  const { columns, rows, counted } = input;
  const ws = wb.addWorksheet(input.name, {
    views: [{ state: 'frozen', ySplit: HEADER_ROW }],
  });
  ws.columns = columns.map((c) => ({
    width: c.width,
    style: c.format ? { numFmt: c.format } : {},
  }));
  ws.getCell(1, 1).value = input.title;
  ws.getCell(1, 1).font = { bold: true, size: 14 };
  ws.getCell(2, 1).value = input.subtitle;

  const header = ws.getRow(HEADER_ROW);
  columns.forEach((c, i) => {
    const cell = header.getCell(i + 1);
    cell.value = c.header;
    cell.font = { bold: true };
    cell.alignment = {
      vertical: 'middle',
      horizontal: 'center',
      wrapText: true,
    };
  });
  // Chuỗi ghi thẳng là kiểu chữ, nên diễn giải bắt đầu bằng "=" không thành công thức.
  rows.forEach((row, index) => {
    ws.getRow(HEADER_ROW + 1 + index).values = columns.map((c) =>
      c.value(row, index),
    );
  });

  const first = HEADER_ROW + 1;
  const last = HEADER_ROW + rows.length;
  ws.autoFilter = {
    from: { row: HEADER_ROW, column: 1 },
    to: { row: Math.max(HEADER_ROW, last), column: columns.length },
  };
  const range = (column: number) => {
    const { letter } = ws.getColumn(column);
    return `${letter}${first}:${letter}${last}`;
  };
  const flag = counted
    ? columns.findIndex((c) => c.header === counted.header) + 1
    : 0;
  const total = ws.getRow(last + 1);
  total.font = { bold: true };
  total.getCell(1).value = 'Tổng';
  columns.forEach((c, i) => {
    if (!c.total) return;
    const result = rows.reduce(
      (sum, row) =>
        counted && !counted.test(row)
          ? sum
          : sum + Number(c.value(row, 0) ?? 0),
      0,
    );
    const formula = flag
      ? `SUMIF(${range(flag)},"${COUNTED_TEXT}",${range(i + 1)})`
      : `SUM(${range(i + 1)})`;
    total.getCell(i + 1).value = rows.length ? { formula, result } : 0;
  });
}

/** File Excel bảng kê HHDV: sheet gom theo mặt hàng và sheet theo dòng. */
export async function buildInvoiceLinesWorkbook(input: {
  items: InvoiceLineItemDto[];
  lines: InvoiceLineListItemDto[];
  subtitle: string;
}): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  addSheet(wb, {
    name: 'Tổng quan HHDV',
    title: 'TỔNG QUAN HÀNG HÓA, DỊCH VỤ',
    subtitle: input.subtitle,
    columns: ITEM_SHEET_COLUMNS,
    rows: input.items,
  });
  addSheet(wb, {
    name: 'Bảng kê HHDV',
    title: 'BẢNG KÊ HÀNG HÓA, DỊCH VỤ',
    subtitle: input.subtitle,
    columns: LINE_SHEET_COLUMNS,
    rows: input.lines,
    counted: { header: 'Tính vào tổng', test: (row) => row.isCounted },
  });
  return Buffer.from(await wb.xlsx.writeBuffer());
}
