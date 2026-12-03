import * as ExcelJS from 'exceljs';

import type { OperatingExpenseGarageResponseDto } from '../dto/operating-expense-garage-response.dto';
import { COST_GROUP_LABELS, SOURCE_LABELS } from './opex-export.labels';

type Cell = string | number | null;

interface OpexColumn {
  header: string;
  width: number;
  money?: boolean;
  value: (row: OperatingExpenseGarageResponseDto, index: number) => Cell;
}

const MONEY_FMT = '#,##0;[Red]-#,##0';
const HEADER_ROW = 3;

export const OPEX_EXPORT_COLUMNS: OpexColumn[] = [
  { header: 'STT', width: 6, value: (_r, i) => i + 1 },
  { header: 'Kỳ', width: 10, value: (r) => r.period },
  {
    header: 'Nhóm',
    width: 18,
    value: (r) => COST_GROUP_LABELS[r.costGroup] ?? r.costGroup,
  },
  { header: 'Mã loại', width: 24, value: (r) => r.categoryKey },
  { header: 'Loại chi phí', width: 32, value: (r) => r.categoryName },
  { header: 'Số tiền', width: 16, money: true, value: (r) => Number(r.amount) },
  { header: 'OJ', width: 16, money: true, value: (r) => Number(r.ojAmount) },
  {
    header: 'Lặp',
    width: 10,
    value: (r) => (r.recurrenceType ? 'Hằng tháng' : ''),
  },
  {
    header: 'Lặp đến',
    width: 10,
    value: (r) =>
      r.recurrenceUntilYear && r.recurrenceUntilMonth
        ? `${String(r.recurrenceUntilMonth).padStart(2, '0')}/${r.recurrenceUntilYear}`
        : '',
  },
  {
    header: 'Chi nhánh',
    width: 18,
    value: (r) => r.branches.map((b) => b.code).join(', '),
  },
  {
    header: 'Nguồn',
    width: 14,
    value: (r) => SOURCE_LABELS[r.source] ?? r.source,
  },
  {
    header: 'Từ phiếu chi',
    width: 12,
    value: (r) => (r.isReadOnly ? 'Có' : ''),
  },
  { header: 'Ghi chú', width: 40, value: (r) => r.note ?? '' },
];

export interface OpexWorkbookMeta {
  title: string;
  /** Mô tả bộ lọc, in ở dòng 2. */
  subtitle?: string;
}

/**
 * Bảng kê opex garage: dòng 1 tiêu đề, dòng 2 mô tả bộ lọc, dòng 3 tiêu đề cột, dữ liệu từ dòng 4,
 * dòng cuối là tổng (công thức SUM để người dùng sửa số vẫn đúng).
 */
export async function buildOpexWorkbook(
  rows: OperatingExpenseGarageResponseDto[],
  meta: OpexWorkbookMeta,
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Bang_ke_chi_phi', {
    views: [{ state: 'frozen', ySplit: HEADER_ROW }],
  });
  ws.columns = OPEX_EXPORT_COLUMNS.map((c) => ({ width: c.width }));

  ws.getCell(1, 1).value = meta.title;
  ws.getCell(1, 1).font = { bold: true, size: 14 };
  if (meta.subtitle) ws.getCell(2, 1).value = meta.subtitle;

  const header = ws.getRow(HEADER_ROW);
  OPEX_EXPORT_COLUMNS.forEach((c, i) => {
    const cell = header.getCell(i + 1);
    cell.value = c.header;
    cell.font = { bold: true };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
  });

  rows.forEach((row, index) => {
    const excelRow = ws.getRow(HEADER_ROW + 1 + index);
    OPEX_EXPORT_COLUMNS.forEach((c, i) => {
      const cell = excelRow.getCell(i + 1);
      cell.value = c.value(row, index);
      if (c.money) cell.numFmt = MONEY_FMT;
    });
  });

  const first = HEADER_ROW + 1;
  const last = HEADER_ROW + rows.length;
  const total = ws.getRow(last + 1);
  total.getCell(1).value = 'Tổng';
  total.font = { bold: true };
  OPEX_EXPORT_COLUMNS.forEach((c, i) => {
    if (!c.money) return;
    const letter = ws.getColumn(i + 1).letter;
    const cell = total.getCell(i + 1);
    const sum = rows.reduce((s, r) => s + Number(c.value(r, 0) ?? 0), 0);
    cell.value = rows.length
      ? { formula: `SUM(${letter}${first}:${letter}${last})`, result: sum }
      : 0;
    cell.numFmt = MONEY_FMT;
  });

  return Buffer.from(await wb.xlsx.writeBuffer());
}
