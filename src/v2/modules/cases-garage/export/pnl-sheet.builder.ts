import type * as ExcelJS from 'exceljs';
import type { CaseExportRow } from './case-export.types';
import { CASE_SHEET_DEFAULT_COLUMNS } from './cases-sheet.columns';
import { cancelledOutOfTotal, styleRows } from './cases-sheet.builder';
import { GROUP_PALETTE, paintColumnGroups } from './excel-styles';
import { type ExcelColumn, money, writeTable } from './excel-table';

export const PNL_SHEET_NAME = 'Theo dõi lãi lỗ';

/** Cột dùng chung với bảng kê, để hai sheet không lệch cách lấy số. */
const shared = (key: string): ExcelColumn<CaseExportRow> => {
  const column = CASE_SHEET_DEFAULT_COLUMNS.find((c) => c.key === key);
  if (!column) throw new Error(`Thiếu cột bảng kê: ${key}`);
  return column;
};

export const PNL_COLUMNS: ExcelColumn<CaseExportRow>[] = [
  ...[
    'index',
    'caseCode',
    'licensePlate',
    'accountKey',
    'customerName',
    'voucherCustomerName',
    'classification',
    'completedAt',
  ].map(shared),
  money(
    'revenueService',
    'Doanh thu dịch vụ (VNĐ)',
    (r) => r.revenueSplit.service,
    24,
  ),
  money(
    'revenueParts',
    'Doanh thu phụ tùng (VNĐ)',
    (r) => r.revenueSplit.parts,
    24,
  ),
  money('discount', 'Chiết khấu (VNĐ)', (r) => r.revenueSplit.discount),
  money(
    'revenueDifference',
    'Chênh lệch doanh thu (VNĐ)',
    (r) => r.revenueSplit.difference,
    24,
  ),
  ...[
    'revenue',
    'vatAmount',
    'costParts',
    'costOutsource',
    'costBrokerCommission',
    'costAssessorCommission',
    'costCommission',
    'costGeneralCommission',
    'costOther',
    'costUnreconciled',
    'cost',
    'profit',
    'margin',
    'branchName',
  ].map(shared),
];

const GROUPS = [
  {
    ...GROUP_PALETTE.receivable,
    keys: [
      'revenueService',
      'revenueParts',
      'discount',
      'revenueDifference',
      'revenue',
      'vatAmount',
    ],
  },
  {
    ...GROUP_PALETTE.payable,
    keys: [
      'costParts',
      'costOutsource',
      'costBrokerCommission',
      'costAssessorCommission',
      'costCommission',
      'costGeneralCommission',
      'costOther',
      'costUnreconciled',
      'cost',
    ],
  },
  { ...GROUP_PALETTE.profit, keys: ['profit', 'margin'] },
];

export function buildPnlSheet(
  workbook: ExcelJS.Workbook,
  rows: CaseExportRow[],
  skipCancelled = false,
): void {
  const sheet = workbook.addWorksheet(PNL_SHEET_NAME);
  const { placed } = writeTable(sheet, PNL_COLUMNS, rows, {
    labelKey: 'customerName',
    margin: { key: 'margin', revenueKey: 'revenue', profitKey: 'profit' },
    ...cancelledOutOfTotal(skipCancelled),
  });
  styleRows(sheet, PNL_COLUMNS, placed);
  paintColumnGroups(sheet, PNL_COLUMNS, GROUPS);
}
