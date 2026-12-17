import * as ExcelJS from 'exceljs';

import { applyForecastColumnStyle } from '../excel/excel-column-styles.helper';
import {
  applyStandardExcelReportLayout,
  borderThin,
  initSheetStructure,
  type ExcelReportColumnDef,
} from '../excel/excel-layout.helper';
import { formatDebtExportDate } from './debt-format.helper';
import type { LedgerCategory, LedgerVoucherRow } from './ledger-classifier';

export const CASHFLOW_SHEET = 'Thu chi trong kỳ';

const MONEY = '#,##0';

const CASHFLOW_COLUMNS: ExcelReportColumnDef[] = [
  { header: 'STT', key: 'stt', width: 6, align: 'center' },
  { header: 'Ngày', key: 'transDate', width: 12, align: 'center' },
  { header: 'Mã phiếu', key: 'voucherCode', width: 16 },
  { header: 'Loại', key: 'typeLabel', width: 8, align: 'center' },
  { header: 'Trạng thái', key: 'statusLabel', width: 22, align: 'center' },
  { header: 'Nội dung', key: 'paymentContent', width: 26 },
  { header: 'Đối tác', key: 'partnerName', width: 30 },
  { header: 'Biển số xe', key: 'licensePlate', width: 14 },
  { header: 'Số phiếu dịch vụ', key: 'soChungTu', width: 20 },
  { header: 'Hình thức', key: 'methodLabel', width: 14 },
  { header: 'Ghi chú', key: 'note', width: 30 },
  {
    header: 'Thu',
    key: 'receipt',
    width: 16,
    align: 'right',
    isSum: true,
    style: { numFmt: MONEY },
  },
  {
    header: 'Dự thu',
    key: 'expected',
    width: 16,
    align: 'right',
    isSum: true,
    style: { numFmt: MONEY },
  },
  {
    header: 'Chi',
    key: 'payment',
    width: 16,
    align: 'right',
    isSum: true,
    style: { numFmt: MONEY },
  },
  {
    header: 'Dự chi',
    key: 'planned',
    width: 16,
    align: 'right',
    isSum: true,
    style: { numFmt: MONEY },
  },
];

/** Nhãn trạng thái của một dòng trong sheet Thu chi: thực tế, dự thu hoặc dự chi theo duyệt. */
const STATUS_LABEL: Record<LedgerCategory, string> = {
  ACTUAL_IN: 'Thực tế',
  EXPECTED_IN: 'Dự thu',
  ACTUAL_OUT: 'Thực tế',
  PLANNED_OUT: 'Dự chi',
};

const plannedStatusLabel = (v: LedgerVoucherRow) =>
  v.paymentStatus === 'APPROVED' ? 'Dự chi (Đã duyệt)' : 'Dự chi (Chờ duyệt)';

const METHOD_LABEL: Record<string, string> = {
  CASH: 'Tiền mặt',
  BANK_TRANSFER: 'Chuyển khoản',
  POS: 'Quẹt thẻ',
  OTHER: 'Khác',
};

const num = (value: unknown) => Number(value) || 0;

/** Sheet phiếu thu/chi xưởng trong kỳ: số tiền tách cột Thu và cột Chi để tổng không lẫn. */
export function buildCashflowSheet(
  workbook: ExcelJS.Workbook,
  vouchers: LedgerVoucherRow[],
): void {
  const sheet = workbook.addWorksheet(CASHFLOW_SHEET);
  initSheetStructure(sheet, CASHFLOW_COLUMNS);

  const sums = { receipt: 0, expected: 0, payment: 0, planned: 0 };
  vouchers.forEach((v, index) => {
    // Chi = nhóm chi (đã chi hoặc dự chi); còn lại là Thu
    const isPayment =
      v.category === 'ACTUAL_OUT' || v.category === 'PLANNED_OUT';
    // Mỗi phiếu chỉ rơi vào đúng một cột tiền theo nhóm dòng tiền để tổng không lẫn
    const amountBy = (category: LedgerCategory) =>
      v.category === category ? v.amount : null;
    sums.receipt += amountBy('ACTUAL_IN') ?? 0;
    sums.expected += amountBy('EXPECTED_IN') ?? 0;
    sums.payment += amountBy('ACTUAL_OUT') ?? 0;
    sums.planned += amountBy('PLANNED_OUT') ?? 0;

    const excelRow = sheet.addRow({
      stt: index + 1,
      transDate: formatDebtExportDate(v.transDate),
      voucherCode: v.voucherCode,
      typeLabel: isPayment ? 'Chi' : 'Thu',
      statusLabel:
        v.category === 'PLANNED_OUT'
          ? plannedStatusLabel(v)
          : STATUS_LABEL[v.category],
      paymentContent: v.paymentContent,
      partnerName: v.partnerName,
      licensePlate: v.licensePlate,
      soChungTu: v.soChungTu,
      methodLabel: METHOD_LABEL[v.paymentMethod] ?? v.paymentMethod,
      note: v.note,
      receipt: amountBy('ACTUAL_IN'),
      expected: amountBy('EXPECTED_IN'),
      payment: amountBy('ACTUAL_OUT'),
      planned: amountBy('PLANNED_OUT'),
    });
    CASHFLOW_COLUMNS.forEach((col, i) => {
      const cell = excelRow.getCell(i + 1);
      cell.border = borderThin;
      cell.alignment = { horizontal: col.align || 'left', vertical: 'middle' };
      if (col.style?.numFmt) cell.numFmt = col.style.numFmt;
    });
  });

  applyStandardExcelReportLayout(sheet, CASHFLOW_COLUMNS, 6, sums);
  for (const key of ['expected', 'planned']) {
    applyForecastColumnStyle(
      sheet,
      CASHFLOW_COLUMNS.findIndex((c) => c.key === key) + 1,
    );
  }
}
