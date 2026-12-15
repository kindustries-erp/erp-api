import * as ExcelJS from 'exceljs';

import { createDashboardSheet, injectCharts } from '@/v2/core/xlsx-core';
import { formatDebtExportDate } from '@/kgara-api-core/helpers/garage-debts-export.helper';
import { applyColumnGroupStyles } from '@/kgara-api-core/helpers/kgara-excel-column-styles.helper';
import {
  applyStandardExcelReportLayout,
  borderThin,
  getExcelColumnLetter,
  initSheetStructure,
  styleMarginCell,
} from '@/kgara-api-core/helpers/kgara-excel-style.helper';
import {
  PERIOD_REPORT_COLUMNS,
  PERIOD_REPORT_SHEET,
  buildPeriodDashboard,
} from '@/kgara-api-core/helpers/garage-period-dashboard.builder';
import {
  PNL_SHEET,
  buildPnlSheet,
} from '@/kgara-api-core/helpers/garage-period-pnl.builder';
import { buildCashflowSheet } from '@/kgara-api-core/helpers/garage-period-report.helper';
import type {
  PeriodCasePnlRow,
  PeriodReportSectionKey,
  PeriodUnifiedDebtCaseRow,
} from '../dto/period-report.types';
import {
  toLegacyPeriodReportData,
  type PeriodWorkbookInput,
} from '../legacy-source/legacy-period-workbook.port';
import {
  CASE_PNL_COLUMNS,
  CASE_PNL_GROUPS,
  DEBT_GROUPED_KEYS,
  PNL_GROUPED_KEYS,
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

  const letter = (key: string) =>
    getExcelColumnLetter(CASE_PNL_COLUMNS.findIndex((c) => c.key === key) + 1);
  const dvCol = letter('serviceRevenue');
  const ptCol = letter('partsRevenue');
  const revCol = letter('revenue');
  const pcCol = letter('partsCost');
  const ocCol = letter('otherCost');
  const cmCol = letter('commissionAmount');
  const costCol = letter('cost');
  const profitCol = letter('grossProfit');
  const recTotCol = letter('receivableTotal');
  const recPaidCol = letter('receivablePaid');
  const payTotCol = letter('payableTotal');
  const payPaidCol = letter('payablePaid');

  const sums: Record<string, number> = {
    serviceRevenue: 0,
    partsRevenue: 0,
    vatAmount: 0,
    revenue: 0,
    partsCost: 0,
    otherCost: 0,
    commissionAmount: 0,
    cost: 0,
    grossProfit: 0,
    marginRate: 0,
    receivableTotal: 0,
    receivablePaid: 0,
    receivableBalance: 0,
    recAging0_30: 0,
    recAging31_60: 0,
    recAging61_90: 0,
    recAgingOver90: 0,
    payableTotal: 0,
    payablePaid: 0,
    payableBalance: 0,
    payAging0_30: 0,
    payAging31_60: 0,
    payAging61_90: 0,
    payAgingOver90: 0,
  };

  rows.forEach((item, idx) => {
    const rowIdx = idx + 5;
    sums.serviceRevenue += num(item.serviceRevenue);
    sums.partsRevenue += num(item.partsRevenue);
    sums.vatAmount += num(item.vatAmount);
    sums.revenue += num(item.revenue);
    sums.partsCost += num(item.partsCost);
    sums.otherCost += num(item.otherCost);
    sums.commissionAmount += num(item.commissionAmount);
    sums.cost += num(item.cost);
    sums.grossProfit += num(item.grossProfit);
    sums.receivableTotal += num(item.receivableTotal);
    sums.receivablePaid += num(item.receivablePaid);
    sums.receivableBalance += num(item.receivableBalance);
    sums.recAging0_30 += num(item.recAging0_30);
    sums.recAging31_60 += num(item.recAging31_60);
    sums.recAging61_90 += num(item.recAging61_90);
    sums.recAgingOver90 += num(item.recAgingOver90);
    sums.payableTotal += num(item.payableTotal);
    sums.payablePaid += num(item.payablePaid);
    sums.payableBalance += num(item.payableBalance);
    sums.payAging0_30 += num(item.payAging0_30);
    sums.payAging31_60 += num(item.payAging31_60);
    sums.payAging61_90 += num(item.payAging61_90);
    sums.payAgingOver90 += num(item.payAgingOver90);

    const excelRow = sheet.addRow({
      stt: idx + 1,
      caseCode: item.caseCode,
      licensePlate: item.licensePlate,
      chassisNumber: item.chassisNumber || '',
      vehicleBrandName: item.vehicleBrandName || '',
      vehicleModelName: item.vehicleModelName || '',
      customerName: item.customerName,
      customerGroup: item.customerGroup || '—',
      classification: item.classification,
      completedDate: formatDebtExportDate(item.completedDate) || '',
      serviceRevenue: num(item.serviceRevenue),
      partsRevenue: num(item.partsRevenue),
      revenue: {
        formula: `${dvCol}${rowIdx}+${ptCol}${rowIdx}`,
        result: num(item.revenue),
      },
      partsCost: num(item.partsCost),
      otherCost: num(item.otherCost),
      commissionAmount: num(item.commissionAmount),
      cost: {
        formula: `${pcCol}${rowIdx}+${ocCol}${rowIdx}+${cmCol}${rowIdx}`,
        result: num(item.cost),
      },
      grossProfit: {
        formula: `${revCol}${rowIdx}-${costCol}${rowIdx}`,
        result: num(item.grossProfit),
      },
      marginRate: {
        formula: `IF(${revCol}${rowIdx}>0, ${profitCol}${rowIdx}/${revCol}${rowIdx}, 0)`,
        result: num(item.marginRate),
      },
      vatAmount: num(item.vatAmount),
      receivableTotal: num(item.receivableTotal),
      receivablePaid: num(item.receivablePaid),
      receivableBalance: {
        formula: `${recTotCol}${rowIdx}-${recPaidCol}${rowIdx}`,
        result: num(item.receivableBalance),
      },
      recAging0_30: num(item.recAging0_30),
      recAging31_60: num(item.recAging31_60),
      recAging61_90: num(item.recAging61_90),
      recAgingOver90: num(item.recAgingOver90),
      recMaxAgingDays: num(item.recMaxAgingDays),
      payableTotal: num(item.payableTotal),
      payablePaid: num(item.payablePaid),
      payableBalance: {
        formula: `${payTotCol}${rowIdx}-${payPaidCol}${rowIdx}`,
        result: num(item.payableBalance),
      },
      payAging0_30: num(item.payAging0_30),
      payAging31_60: num(item.payAging31_60),
      payAging61_90: num(item.payAging61_90),
      payAgingOver90: num(item.payAgingOver90),
      payMaxAgingDays: num(item.payMaxAgingDays),
      branchName: item.branchName,
    });

    CASE_PNL_COLUMNS.forEach((col, i) => {
      const cell = excelRow.getCell(i + 1);
      cell.border = borderThin;
      cell.alignment = { horizontal: col.align || 'left', vertical: 'middle' };
      if (col.style?.numFmt) cell.numFmt = col.style.numFmt;
      if (
        col.key === 'revenue' ||
        col.key === 'cost' ||
        col.key === 'receivableBalance' ||
        col.key === 'payableBalance'
      ) {
        cell.font = { name: 'Calibri', size: 10, bold: true };
      }
    });
    styleMarginCell(excelRow.getCell('marginRate'), num(item.marginRate) * 100);
  });

  sums.marginRate = sums.revenue > 0 ? sums.grossProfit / sums.revenue : 0;
  applyStandardExcelReportLayout(sheet, CASE_PNL_COLUMNS, 4, sums, {
    sumRow: {
      marginRate: `IF(${revCol}1>0, (${profitCol}1/${revCol}1), 0)`,
    },
    subtotalRow: {
      marginRate: `IF(${revCol}2>0, (${profitCol}2/${revCol}2), 0)`,
    },
  });
  applyColumnGroupStyles(sheet, CASE_PNL_COLUMNS, 5, CASE_PNL_GROUPS);
  applyPrefixedAgingStyles(sheet, CASE_PNL_COLUMNS, ['recAging', 'payAging']);
  applyColumnGrouping(sheet, CASE_PNL_COLUMNS, PNL_GROUPED_KEYS);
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
  const legacyData = toLegacyPeriodReportData(input);

  const dashboard = has('overview')
    ? createDashboardSheet(workbook, PERIOD_REPORT_SHEET, PERIOD_REPORT_COLUMNS)
    : null;

  const pnlCharts = has('pnl')
    ? buildPnlSheet(workbook, legacyData.pnlMonths, {
        periodSize: legacyData.pnlPeriodSize ?? 1,
      })
    : null;

  if (has('casePnl')) {
    buildCasePnlSheet(workbook, input.casePnlRows ?? []);
  }
  if (has('debts') || has('receivables') || has('payables') || has('overdue')) {
    buildUnifiedDebtSheet(workbook, input.unifiedDebtRows ?? []);
  }
  if (has('cashflow')) {
    buildCashflowSheet(workbook, legacyData.vouchers);
  }

  const dashboardCharts = dashboard
    ? buildPeriodDashboard(dashboard, legacyData)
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
