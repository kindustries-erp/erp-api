import type * as ExcelJS from 'exceljs';
import type { CaseExportRow } from './case-export.types';
import { resolveCaseSheetColumns } from './cases-sheet.columns';
import {
  GROUP_PALETTE,
  paintColumnGroups,
  styleMarginCell,
  styleStatusCell,
} from './excel-styles';
import { type ExcelColumn, FIRST_DATA_ROW, writeTable } from './excel-table';

export const CASES_SHEET_NAME = 'Bảng kê phiếu dịch vụ';

const GROUPS = [
  {
    ...GROUP_PALETTE.receivable,
    keys: [
      'insurerReceivableAmount',
      'customerReceivableAmount',
      'insurerPaidAmount',
      'insurerOutstandingAmount',
      'customerPaidAmount',
      'customerOutstandingAmount',
      'unassignedCommissionAmount',
      'totalAmountWithTax',
      'paidAmount',
      'outstandingAmount',
      'overCollectedAmount',
      'receiptNote',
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
      'payableAmount',
      'paidOutAmount',
      'remainingPayable',
      'overPaidAmount',
      'paymentNote',
    ],
  },
  {
    ...GROUP_PALETTE.profit,
    keys: ['vatAmount', 'revenue', 'cost', 'profit', 'margin'],
  },
  { ...GROUP_PALETTE.forecast, keys: ['expectedIn', 'plannedOut'] },
];

export interface CasesSheetSummary {
  columns: ExcelColumn<CaseExportRow>[];
  sums: Record<string, number>;
  lastRow: number;
}

/** Tô màu theo biên lãi và trạng thái cho cột đang được xuất. */
export function styleRows(
  sheet: ExcelJS.Worksheet,
  columns: ExcelColumn<CaseExportRow>[],
  rows: CaseExportRow[],
): void {
  const margin = columns.findIndex((c) => c.key === 'margin') + 1;
  const status = columns.findIndex((c) => c.key === 'statusName') + 1;
  rows.forEach((r, i) => {
    const row = sheet.getRow(FIRST_DATA_ROW + i);
    if (margin && r.item.margin !== null) {
      styleMarginCell(row.getCell(margin), r.item.margin);
    }
    if (status) styleStatusCell(row.getCell(status), r.item.status);
  });
}

export function buildCasesSheet(
  workbook: ExcelJS.Workbook,
  rows: CaseExportRow[],
  selectedColumns?: string[],
): CasesSheetSummary {
  const sheet = workbook.addWorksheet(CASES_SHEET_NAME);
  const columns = resolveCaseSheetColumns(selectedColumns);
  const labelKey =
    columns.find((c) => c.key === 'customerName')?.key ?? columns[0].key;
  const table = writeTable(sheet, columns, rows, {
    labelKey,
    margin: { key: 'margin', revenueKey: 'revenue', profitKey: 'profit' },
  });
  styleRows(sheet, columns, rows);
  paintColumnGroups(sheet, columns, GROUPS);
  return { columns, ...table };
}
