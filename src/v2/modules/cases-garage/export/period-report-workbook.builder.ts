import * as ExcelJS from 'exceljs';

import { createDashboardSheet, injectCharts } from '@/v2/core/engines/xlsx';
import { formatDebtExportDate } from './period-report/debt-format.helper';
import { applyColumnGroupStyles } from './excel/excel-column-styles.helper';
import {
  applyStandardExcelReportLayout,
  borderThin,
  getExcelColumnLetter,
  initSheetStructure,
} from './excel/excel-layout.helper';
import {
  PERIOD_REPORT_COLUMNS,
  PERIOD_REPORT_SHEET,
  buildPeriodDashboard,
} from './period-report/period-dashboard.builder';
import { PNL_SHEET, buildPnlSheet } from './period-report/period-pnl.builder';
import { buildCashflowSheet } from './period-report/cashflow-sheet.builder';
import type {
  PeriodCasePnlRow,
  PeriodReportSectionKey,
  PeriodUnifiedDebtCaseRow,
} from '../dto/period-report.types';
import {
  toPeriodReportData,
  type PeriodWorkbookInput,
} from './period-report/period-workbook.adapter';
import {
  addCasePnlSums,
  applyCasePnlSheetLayout,
  casePnlCellValues,
  casePnlColumnLetter,
  createCasePnlSums,
  styleCasePnlCells,
} from './case-pnl-sheet.helper';
import {
  CASE_PNL_COLUMNS,
  DEBT_GROUPED_KEYS,
  UNIFIED_DEBT_COLUMNS,
  UNIFIED_DEBT_GROUPS,
  applyColumnGrouping,
  applyPrefixedAgingStyles,
} from './period-report-workbook.columns';

export const V2_DEBTS_SHEET = 'Công nợ lũy kế';
export const V2_CASE_PNL_SHEET = 'Chi tiết trong kỳ';

const num = (v: unknown) => Number(v) || 0;

function buildUnifiedDebtSheet(
  workbook: ExcelJS.Workbook,
  rows: PeriodUnifiedDebtCaseRow[],
) {
  const sheet = workbook.addWorksheet(V2_DEBTS_SHEET);
  initSheetStructure(sheet, UNIFIED_DEBT_COLUMNS);

  const letter = (key: string) =>
    getExcelColumnLetter(
      UNIFIED_DEBT_COLUMNS.findIndex((c) => c.key === key) + 1,
    );
  const recTotCol = letter('receivableTotal');
  const recPaidCol = letter('receivablePaid');
  const payTotCol = letter('payableTotal');
  const payPaidCol = letter('payablePaid');

  const sums: Record<string, number> = {};
  UNIFIED_DEBT_COLUMNS.forEach((c) => {
    if (c.isSum) sums[c.key] = 0;
  });

  rows.forEach((item, idx) => {
    const rowIdx = idx + 5;
    const recTot = num(item.receivableTotal);
    const recPaid = num(item.receivablePaid);
    const recBal = num(item.receivableBalance);
    const payTot = num(item.payableTotal);
    const payPaid = num(item.payablePaid);
    const payBal = num(item.payableBalance);

    const numericForSum: Record<string, number> = {
      receivableTotal: recTot,
      receivablePaid: recPaid,
      receivableBalance: recBal,
      recAging0_30: num(item.recAging0_30),
      recAging31_60: num(item.recAging31_60),
      recAging61_90: num(item.recAging61_90),
      recAgingOver90: num(item.recAgingOver90),
      payableTotal: payTot,
      payablePaid: payPaid,
      payableBalance: payBal,
      payAging0_30: num(item.payAging0_30),
      payAging31_60: num(item.payAging31_60),
      payAging61_90: num(item.payAging61_90),
      payAgingOver90: num(item.payAgingOver90),
    };
    Object.keys(sums).forEach((key) => {
      sums[key] += numericForSum[key] ?? 0;
    });

    const excelRow = sheet.addRow({
      stt: idx + 1,
      caseCode: item.caseCode,
      licensePlate: item.licensePlate,
      chassisNumber: item.chassisNumber || '',
      vehicleBrandName: item.vehicleBrandName || '',
      vehicleModelName: item.vehicleModelName || '',
      customerName: item.customerName,
      customerGroup: item.customerGroup,
      dueDate: formatDebtExportDate(item.dueDate) || '',
      receivableTotal: recTot,
      receivablePaid: recPaid,
      receivableBalance: {
        formula: `${recTotCol}${rowIdx}-${recPaidCol}${rowIdx}`,
        result: recBal,
      },
      recAging0_30: num(item.recAging0_30),
      recAging31_60: num(item.recAging31_60),
      recAging61_90: num(item.recAging61_90),
      recAgingOver90: num(item.recAgingOver90),
      recMaxAgingDays: num(item.recMaxAgingDays),
      payableTotal: payTot,
      payablePaid: payPaid,
      payableBalance: {
        formula: `${payTotCol}${rowIdx}-${payPaidCol}${rowIdx}`,
        result: payBal,
      },
      payAging0_30: num(item.payAging0_30),
      payAging31_60: num(item.payAging31_60),
      payAging61_90: num(item.payAging61_90),
      payAgingOver90: num(item.payAgingOver90),
      payMaxAgingDays: num(item.payMaxAgingDays),
    });
    UNIFIED_DEBT_COLUMNS.forEach((col, i) => {
      const cell = excelRow.getCell(i + 1);
      cell.border = borderThin;
      cell.alignment = { horizontal: col.align || 'left', vertical: 'middle' };
      if (col.style?.numFmt) cell.numFmt = col.style.numFmt;
      if (col.key === 'receivableBalance' || col.key === 'payableBalance') {
        cell.font = { name: 'Calibri', size: 10, bold: true };
      }
    });
  });

  applyStandardExcelReportLayout(sheet, UNIFIED_DEBT_COLUMNS, 4, sums);
  applyColumnGroupStyles(sheet, UNIFIED_DEBT_COLUMNS, 5, UNIFIED_DEBT_GROUPS);
  applyPrefixedAgingStyles(sheet, UNIFIED_DEBT_COLUMNS, [
    'recAging',
    'payAging',
  ]);
  applyColumnGrouping(sheet, UNIFIED_DEBT_COLUMNS, DEBT_GROUPED_KEYS);
}

function buildCasePnlSheet(
  workbook: ExcelJS.Workbook,
  rows: PeriodCasePnlRow[],
) {
  const sheet = workbook.addWorksheet(V2_CASE_PNL_SHEET);
  initSheetStructure(sheet, CASE_PNL_COLUMNS);
  const letter = casePnlColumnLetter(CASE_PNL_COLUMNS);
  const sums = createCasePnlSums();

  rows.forEach((item, idx) => {
    addCasePnlSums(sums, item);
    const excelRow = sheet.addRow({
      stt: idx + 1,
      ...casePnlCellValues(item, idx + 5, letter),
    });
    styleCasePnlCells(excelRow, CASE_PNL_COLUMNS, item.marginRate);
  });

  applyCasePnlSheetLayout(sheet, CASE_PNL_COLUMNS, 4, sums);
}

export interface V2PeriodWorkbookInput extends PeriodWorkbookInput {
  unifiedDebtRows?: PeriodUnifiedDebtCaseRow[];
  casePnlRows?: PeriodCasePnlRow[];
}

/**
 * Dựng file Excel báo cáo kỳ Garage V2 (tối đa 5 sheet khớp 1–1 với 5 mục chọn):
 * Báo cáo → Báo cáo lợi nhuận → Theo dõi lãi lỗ → Công nợ (gộp Phải thu + Phải trả + Tuổi nợ) → Thu chi trong kỳ.
 */
export async function buildV2PeriodWorkbook(
  input: V2PeriodWorkbookInput,
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'ERP';
  workbook.lastModifiedBy = 'ERP';
  workbook.created = new Date();

  const has = (k: PeriodReportSectionKey) => input.sections.includes(k);
  const reportData = toPeriodReportData(input);

  const dashboard = has('overview')
    ? createDashboardSheet(workbook, PERIOD_REPORT_SHEET, PERIOD_REPORT_COLUMNS)
    : null;

  const pnlCharts = has('pnl')
    ? buildPnlSheet(workbook, reportData.pnlMonths, {
        periodSize: reportData.pnlPeriodSize ?? 1,
      })
    : null;

  if (has('casePnl')) {
    buildCasePnlSheet(workbook, input.casePnlRows ?? []);
  }
  if (has('debts') || has('receivables') || has('payables') || has('overdue')) {
    buildUnifiedDebtSheet(workbook, input.unifiedDebtRows ?? []);
  }
  if (has('cashflow')) {
    buildCashflowSheet(workbook, reportData.vouchers);
  }

  const dashboardCharts = dashboard
    ? buildPeriodDashboard(dashboard, reportData)
    : [];
  const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
  const withDashboard = await injectCharts(
    buffer,
    PERIOD_REPORT_SHEET,
    dashboardCharts,
  );
  return pnlCharts
    ? injectCharts(withDashboard, PNL_SHEET, pnlCharts)
    : withDashboard;
}
