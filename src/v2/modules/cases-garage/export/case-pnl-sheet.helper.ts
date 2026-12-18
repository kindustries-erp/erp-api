import * as ExcelJS from 'exceljs';

import type { PeriodCasePnlRow } from '../dto/period-report.types';
import { formatDebtExportDate } from './period-report/debt-format.helper';
import {
  applyColumnGroupStyles,
  styleMarginCell,
  type ColumnGroupPalette,
} from './excel/excel-column-styles.helper';
import {
  applyStandardExcelReportLayout,
  borderThin,
  getExcelColumnLetter,
  type ExcelReportColumnDef,
} from './excel/excel-layout.helper';
import {
  CASE_PNL_GROUPS,
  PNL_GROUPED_KEYS,
  applyColumnGrouping,
  applyPrefixedAgingStyles,
} from './period-report-workbook.columns';

/**
 * Phần dùng chung của sheet "Chi tiết trong kỳ": giá trị và công thức từng ô, cộng tổng, style ô và
 * layout (SUM/SUBTOTAL, màu nhóm, gom nhóm cột). Báo cáo kỳ và file đối chiếu PDV cùng dùng, mỗi nơi
 * có thứ tự cột riêng nên mọi hàm nhận danh sách cột của sheet đó.
 */

const num = (v: unknown) => Number(v) || 0;

/** Cột in đậm trên dòng dữ liệu (tổng doanh thu, tổng chi phí, còn phải thu, còn phải trả). */
const BOLD_KEYS = new Set([
  'revenue',
  'cost',
  'receivableBalance',
  'payableBalance',
]);

/** Cột có cộng tổng ở dòng SUM/SUBTOTAL (Biên LN tính lại từ tổng). */
const SUM_KEYS = [
  'serviceRevenue',
  'partsRevenue',
  'vatAmount',
  'revenue',
  'partsCost',
  'otherCost',
  'commissionAmount',
  'cost',
  'grossProfit',
  'receivableTotal',
  'receivablePaid',
  'receivableBalance',
  'recAging0_30',
  'recAging31_60',
  'recAging61_90',
  'recAgingOver90',
  'payableTotal',
  'payablePaid',
  'payableBalance',
  'payAging0_30',
  'payAging31_60',
  'payAging61_90',
  'payAgingOver90',
] as const;

/** Chữ cột theo key trong danh sách cột của sheet. */
export function casePnlColumnLetter(
  columns: ExcelReportColumnDef[],
): (key: string) => string {
  return (key) =>
    getExcelColumnLetter(columns.findIndex((c) => c.key === key) + 1);
}

export function createCasePnlSums(): Record<string, number> {
  const sums: Record<string, number> = { marginRate: 0 };
  SUM_KEYS.forEach((k) => (sums[k] = 0));
  return sums;
}

export function addCasePnlSums(
  sums: Record<string, number>,
  item: PeriodCasePnlRow,
): void {
  const record = item as unknown as Record<string, unknown>;
  SUM_KEYS.forEach((k) => (sums[k] += num(record[k])));
}

/** Giá trị từng cột của một PDV; cột tổng là công thức theo chữ cột của sheet đang dựng. */
export function casePnlCellValues(
  item: PeriodCasePnlRow,
  rowIdx: number,
  letter: (key: string) => string,
): Record<string, ExcelJS.CellValue> {
  const at = (key: string) => `${letter(key)}${rowIdx}`;
  return {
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
      formula: `${at('serviceRevenue')}+${at('partsRevenue')}`,
      result: num(item.revenue),
    },
    partsCost: num(item.partsCost),
    otherCost: num(item.otherCost),
    commissionAmount: num(item.commissionAmount),
    cost: {
      formula: `${at('partsCost')}+${at('otherCost')}+${at('commissionAmount')}`,
      result: num(item.cost),
    },
    grossProfit: {
      formula: `${at('revenue')}-${at('cost')}`,
      result: num(item.grossProfit),
    },
    marginRate: {
      formula: `IF(${at('revenue')}>0, ${at('grossProfit')}/${at('revenue')}, 0)`,
      result: num(item.marginRate),
    },
    vatAmount: num(item.vatAmount),
    receivableTotal: num(item.receivableTotal),
    receivablePaid: num(item.receivablePaid),
    receivableBalance: {
      formula: `${at('receivableTotal')}-${at('receivablePaid')}`,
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
      formula: `${at('payableTotal')}-${at('payablePaid')}`,
      result: num(item.payableBalance),
    },
    payAging0_30: num(item.payAging0_30),
    payAging31_60: num(item.payAging31_60),
    payAging61_90: num(item.payAging61_90),
    payAgingOver90: num(item.payAgingOver90),
    payMaxAgingDays: num(item.payMaxAgingDays),
    branchName: item.branchName,
  };
}

/**
 * Style ô của một dòng PDV: viền, căn lề, định dạng số, in đậm cột tổng, dải màu Biên LN.
 * `onlyKeys`: chỉ style các cột này (sheet có thêm cột khác tự style riêng).
 */
export function styleCasePnlCells(
  row: ExcelJS.Row,
  columns: ExcelReportColumnDef[],
  marginRate: unknown,
  onlyKeys?: ReadonlySet<string>,
): void {
  columns.forEach((col, i) => {
    if (onlyKeys && !onlyKeys.has(col.key)) return;
    const cell = row.getCell(i + 1);
    cell.border = borderThin;
    cell.alignment = { horizontal: col.align || 'left', vertical: 'middle' };
    if (col.style?.numFmt) cell.numFmt = col.style.numFmt;
    if (BOLD_KEYS.has(col.key)) {
      cell.font = { name: 'Calibri', size: 10, bold: true };
    }
  });
  const marginIdx = columns.findIndex((c) => c.key === 'marginRate');
  if (marginIdx >= 0 && (!onlyKeys || onlyKeys.has('marginRate'))) {
    styleMarginCell(row.getCell(marginIdx + 1), num(marginRate) * 100);
  }
}

/**
 * Layout sheet "Chi tiết trong kỳ": dòng 1 SUM, dòng 2 SUBTOTAL, dòng 4 tiêu đề, màu theo nhóm cột,
 * màu tuổi nợ, gom nhóm cột chi tiết (+/-). `extraGroups` thêm nhóm màu riêng của sheet gọi.
 */
export function applyCasePnlSheetLayout(
  sheet: ExcelJS.Worksheet,
  columns: ExcelReportColumnDef[],
  labelColIndex: number,
  sums: Record<string, number>,
  extraGroups: Record<
    string,
    { palette: ColumnGroupPalette; keys: string[] }
  > = {},
): void {
  const letter = casePnlColumnLetter(columns);
  const revCol = letter('revenue');
  const profitCol = letter('grossProfit');
  sums.marginRate = sums.revenue > 0 ? sums.grossProfit / sums.revenue : 0;
  applyStandardExcelReportLayout(sheet, columns, labelColIndex, sums, {
    sumRow: {
      marginRate: `IF(${revCol}1>0, (${profitCol}1/${revCol}1), 0)`,
    },
    subtotalRow: {
      marginRate: `IF(${revCol}2>0, (${profitCol}2/${revCol}2), 0)`,
    },
  });
  applyColumnGroupStyles(sheet, columns, 5, {
    ...CASE_PNL_GROUPS,
    ...extraGroups,
  });
  applyPrefixedAgingStyles(sheet, columns, ['recAging', 'payAging']);
  applyColumnGrouping(sheet, columns, PNL_GROUPED_KEYS);
}
