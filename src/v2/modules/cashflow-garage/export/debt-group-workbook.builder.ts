import * as ExcelJS from 'exceljs';

import type { DebtGroupRow } from '../dto/debt-group-row.dto';
import type { DebtDirection, DebtGroupBy } from '../helpers/debt-group.sql';
import { debtExportColumns } from './debt-export.columns';

const MONEY_FMT = '#,##0;[Red]-#,##0';
const HEADER_ROW = 3;

export interface DebtSheetInput {
  direction: DebtDirection;
  groupBy: DebtGroupBy;
  rows: DebtGroupRow[];
  /** Mô tả bộ lọc ở dòng 2. */
  subtitle: string;
  withInvoices?: boolean;
}

const SHEET_NAME: Record<DebtDirection, string> = {
  RECEIVABLE: 'Phai_thu',
  PAYABLE: 'Phai_tra',
};
const SHEET_TITLE: Record<DebtDirection, string> = {
  RECEIVABLE: 'CÔNG NỢ PHẢI THU GARAGE',
  PAYABLE: 'CÔNG NỢ PHẢI TRẢ GARAGE',
};

/** Một sheet: dòng 1 tiêu đề, dòng 2 mô tả bộ lọc, dòng 3 tiêu đề cột, dữ liệu từ dòng 4, dòng tổng SUM. */
function addSheet(wb: ExcelJS.Workbook, input: DebtSheetInput): void {
  const cols = debtExportColumns(
    input.direction,
    input.groupBy,
    input.withInvoices,
  );
  const ws = wb.addWorksheet(SHEET_NAME[input.direction], {
    views: [{ state: 'frozen', ySplit: HEADER_ROW }],
  });
  ws.columns = cols.map((c) => ({ width: c.width }));
  ws.getCell(1, 1).value = SHEET_TITLE[input.direction];
  ws.getCell(1, 1).font = { bold: true, size: 14 };
  ws.getCell(2, 1).value = input.subtitle;

  const header = ws.getRow(HEADER_ROW);
  cols.forEach((c, i) => {
    const cell = header.getCell(i + 1);
    cell.value = c.header;
    cell.font = { bold: true };
    cell.alignment = {
      vertical: 'middle',
      horizontal: 'center',
      wrapText: true,
    };
  });

  input.rows.forEach((row, index) => {
    const excelRow = ws.getRow(HEADER_ROW + 1 + index);
    cols.forEach((c, i) => {
      const cell = excelRow.getCell(i + 1);
      cell.value = c.value(row, index);
      if (c.money) cell.numFmt = MONEY_FMT;
    });
  });

  const first = HEADER_ROW + 1;
  const last = HEADER_ROW + input.rows.length;
  const total = ws.getRow(last + 1);
  total.getCell(1).value = 'Tổng';
  total.font = { bold: true };
  cols.forEach((c, i) => {
    if (!c.money) return;
    const letter = ws.getColumn(i + 1).letter;
    const sum = input.rows.reduce((s, r) => s + Number(c.value(r, 0) ?? 0), 0);
    const cell = total.getCell(i + 1);
    cell.value = input.rows.length
      ? { formula: `SUM(${letter}${first}:${letter}${last})`, result: sum }
      : 0;
    cell.numFmt = MONEY_FMT;
  });
}

/** File Excel công nợ garage V2: một sheet cho mỗi chiều được chọn. */
export async function buildDebtGroupWorkbook(
  sheets: DebtSheetInput[],
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  for (const sheet of sheets) addSheet(wb, sheet);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
