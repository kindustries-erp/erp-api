import * as ExcelJS from 'exceljs';

import type { CashflowVoucherGarageRow } from '../dto/cashflow-voucher-garage.types';

type Cell = string | number | null;

interface CashflowColumn {
  header: string;
  width: number;
  money?: boolean;
  value: (row: CashflowVoucherGarageRow, index: number) => Cell;
}

const MONEY_FMT = '#,##0;[Red]-#,##0';
const HEADER_ROW = 3;

const STATUS_LABELS: Record<string, [receipt: string, payment: string]> = {
  EXPECTED: ['Dự thu', 'Dự chi'],
  PENDING: ['Chờ duyệt', 'Chờ duyệt'],
  APPROVED: ['Đã duyệt', 'Đã duyệt'],
  PAID: ['Đã thu', 'Đã chi'],
  CANCELLED: ['Đã hủy', 'Đã hủy'],
};

export const cashflowStatusLabel = (r: CashflowVoucherGarageRow): string =>
  STATUS_LABELS[r.status]?.[r.voucherType === 'PAYMENT' ? 1 : 0] ?? r.status;

const isReceipt = (r: CashflowVoucherGarageRow) => r.voucherType === 'RECEIPT';

export const CASHFLOW_EXPORT_COLUMNS: CashflowColumn[] = [
  { header: 'STT', width: 6, value: (_r, i) => i + 1 },
  { header: 'Ngày', width: 12, value: (r) => r.transDate },
  { header: 'Mã phiếu', width: 22, value: (r) => r.voucherCode },
  { header: 'Loại', width: 8, value: (r) => (isReceipt(r) ? 'Thu' : 'Chi') },
  { header: 'Trạng thái', width: 12, value: cashflowStatusLabel },
  {
    header: 'Thu',
    width: 16,
    money: true,
    value: (r) => (isReceipt(r) ? r.amount : 0),
  },
  {
    header: 'Chi',
    width: 16,
    money: true,
    value: (r) => (isReceipt(r) ? 0 : r.amount),
  },
  { header: 'Phương thức', width: 18, value: (r) => r.paymentMethod ?? '' },
  { header: 'Nội dung', width: 24, value: (r) => r.paymentContent ?? '' },
  { header: 'Biển số', width: 12, value: (r) => r.licensePlate ?? '' },
  { header: 'Đối tác', width: 24, value: (r) => r.partnerName ?? '' },
  { header: 'Bên trả', width: 8, value: (r) => r.payerType },
  { header: 'Ghi chú', width: 36, value: (r) => r.note ?? '' },
  { header: 'Nguồn', width: 10, value: (r) => r.source },
];

export interface CashflowWorkbookMeta {
  title: string;
  /** Mô tả bộ lọc, in ở dòng 2. */
  subtitle?: string;
}

/**
 * Bảng kê thu chi garage: dòng 1 tiêu đề, dòng 2 bộ lọc, dòng 3 tiêu đề cột, dữ liệu từ dòng 4,
 * dòng cuối là tổng Thu, Chi (công thức SUM). Phiếu đã hủy vẫn liệt kê nếu bộ lọc có.
 */
export async function buildCashflowWorkbook(
  rows: CashflowVoucherGarageRow[],
  meta: CashflowWorkbookMeta,
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Bang_ke_thu_chi', {
    views: [{ state: 'frozen', ySplit: HEADER_ROW }],
  });
  ws.columns = CASHFLOW_EXPORT_COLUMNS.map((c) => ({ width: c.width }));
  ws.getCell(1, 1).value = meta.title;
  ws.getCell(1, 1).font = { bold: true, size: 14 };
  if (meta.subtitle) ws.getCell(2, 1).value = meta.subtitle;

  const header = ws.getRow(HEADER_ROW);
  CASHFLOW_EXPORT_COLUMNS.forEach((c, i) => {
    const cell = header.getCell(i + 1);
    cell.value = c.header;
    cell.font = { bold: true };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
  });

  rows.forEach((row, index) => {
    const excelRow = ws.getRow(HEADER_ROW + 1 + index);
    CASHFLOW_EXPORT_COLUMNS.forEach((c, i) => {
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
  CASHFLOW_EXPORT_COLUMNS.forEach((c, i) => {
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
