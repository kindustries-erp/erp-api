import * as ExcelJS from 'exceljs';

import { AGING_EXCEL_COLOR_MAP } from '@/kgara-api-core/helpers/garage-debts-export.helper';
import {
  COMPLETED_CASES_COLUMN_GROUPS,
  type ColumnGroupPalette,
} from '@/kgara-api-core/helpers/kgara-excel-column-styles.helper';
import type { ExcelReportColumnDef } from '@/kgara-api-core/helpers/kgara-excel-style.helper';

const MONEY = '#,##0';

export const UNIFIED_DEBT_COLUMNS: ExcelReportColumnDef[] = [
  { header: 'STT', key: 'stt', width: 6, align: 'center' },
  { header: 'Số phiếu', key: 'caseCode', width: 17, align: 'left' },
  { header: 'Biển số xe', key: 'licensePlate', width: 14, align: 'center' },
  { header: 'Số khung', key: 'chassisNumber', width: 20, align: 'left' },
  { header: 'Hãng xe', key: 'vehicleBrandName', width: 15, align: 'left' },
  { header: 'Dòng xe', key: 'vehicleModelName', width: 18, align: 'left' },
  { header: 'Khách hàng', key: 'customerName', width: 28, align: 'left' },
  { header: 'Phân loại KH', key: 'customerGroup', width: 15, align: 'center' },
  { header: 'Ngày chứng từ', key: 'dueDate', width: 14, align: 'center' },
  {
    header: 'Phát sinh phải thu',
    key: 'receivableTotal',
    width: 16,
    isSum: true,
    align: 'right',
    style: { numFmt: MONEY },
  },
  {
    header: 'Đã thu',
    key: 'receivablePaid',
    width: 15,
    isSum: true,
    align: 'right',
    style: { numFmt: MONEY },
  },
  {
    header: 'Còn phải thu',
    key: 'receivableBalance',
    width: 16,
    isSum: true,
    align: 'right',
    style: { numFmt: MONEY },
  },
  {
    header: 'PT 0-30 ngày',
    key: 'recAging0_30',
    width: 14,
    isSum: true,
    align: 'right',
    style: { numFmt: MONEY },
  },
  {
    header: 'PT 31-60 ngày',
    key: 'recAging31_60',
    width: 14,
    isSum: true,
    align: 'right',
    style: { numFmt: MONEY },
  },
  {
    header: 'PT 61-90 ngày',
    key: 'recAging61_90',
    width: 14,
    isSum: true,
    align: 'right',
    style: { numFmt: MONEY },
  },
  {
    header: 'PT >90 ngày',
    key: 'recAgingOver90',
    width: 14,
    isSum: true,
    align: 'right',
    style: { numFmt: MONEY },
  },
  {
    header: 'Tuổi nợ PT (ngày)',
    key: 'recMaxAgingDays',
    width: 14,
    align: 'center',
  },
  {
    header: 'Phát sinh phải trả',
    key: 'payableTotal',
    width: 16,
    isSum: true,
    align: 'right',
    style: { numFmt: MONEY },
  },
  {
    header: 'Đã chi',
    key: 'payablePaid',
    width: 15,
    isSum: true,
    align: 'right',
    style: { numFmt: MONEY },
  },
  {
    header: 'Còn phải trả',
    key: 'payableBalance',
    width: 16,
    isSum: true,
    align: 'right',
    style: { numFmt: MONEY },
  },
  {
    header: 'PTr 0-30 ngày',
    key: 'payAging0_30',
    width: 14,
    isSum: true,
    align: 'right',
    style: { numFmt: MONEY },
  },
  {
    header: 'PTr 31-60 ngày',
    key: 'payAging31_60',
    width: 14,
    isSum: true,
    align: 'right',
    style: { numFmt: MONEY },
  },
  {
    header: 'PTr 61-90 ngày',
    key: 'payAging61_90',
    width: 14,
    isSum: true,
    align: 'right',
    style: { numFmt: MONEY },
  },
  {
    header: 'PTr >90 ngày',
    key: 'payAgingOver90',
    width: 14,
    isSum: true,
    align: 'right',
    style: { numFmt: MONEY },
  },
  {
    header: 'Tuổi nợ PTr (ngày)',
    key: 'payMaxAgingDays',
    width: 14,
    align: 'center',
  },
];

export const DEBT_GROUPED_KEYS = new Set([
  'receivableTotal',
  'receivablePaid',
  'recAging0_30',
  'recAging31_60',
  'recAging61_90',
  'recAgingOver90',
  'payableTotal',
  'payablePaid',
  'payAging0_30',
  'payAging31_60',
  'payAging61_90',
  'payAgingOver90',
]);

export const UNIFIED_DEBT_GROUPS: Record<
  string,
  { palette: ColumnGroupPalette; keys: string[] }
> = {
  receivableDetail: {
    palette: COMPLETED_CASES_COLUMN_GROUPS.receivable.palette,
    keys: ['receivableTotal', 'receivablePaid', 'recMaxAgingDays'],
  },
  receivableBalance: {
    palette: { header: 'FF065F46', summary: 'FFA7F3D0', body: 'FFD1FAE5' },
    keys: ['receivableBalance'],
  },
  payableDetail: {
    palette: COMPLETED_CASES_COLUMN_GROUPS.payable.palette,
    keys: ['payableTotal', 'payablePaid', 'payMaxAgingDays'],
  },
  payableBalance: {
    palette: { header: 'FF9F1239', summary: 'FFFECDD3', body: 'FFFFE4E6' },
    keys: ['payableBalance'],
  },
};

export const CASE_PNL_COLUMNS: ExcelReportColumnDef[] = [
  { header: 'STT', key: 'stt', width: 6, align: 'center' },
  { header: 'Số phiếu', key: 'caseCode', width: 17, align: 'left' },
  { header: 'Biển số xe', key: 'licensePlate', width: 14, align: 'center' },
  { header: 'Số khung', key: 'chassisNumber', width: 20, align: 'left' },
  { header: 'Hãng xe', key: 'vehicleBrandName', width: 15, align: 'left' },
  { header: 'Dòng xe', key: 'vehicleModelName', width: 18, align: 'left' },
  { header: 'Tên khách hàng', key: 'customerName', width: 28, align: 'left' },
  { header: 'Phân loại KH', key: 'customerGroup', width: 15, align: 'center' },
  { header: 'Phân loại', key: 'classification', width: 16, align: 'center' },
  {
    header: 'Ngày hoàn thành',
    key: 'completedDate',
    width: 15,
    align: 'center',
  },
  {
    header: 'Doanh thu Công DV',
    key: 'serviceRevenue',
    width: 18,
    isSum: true,
    align: 'right',
    style: { numFmt: MONEY },
  },
  {
    header: 'Doanh thu Phụ tùng',
    key: 'partsRevenue',
    width: 18,
    isSum: true,
    align: 'right',
    style: { numFmt: MONEY },
  },
  {
    header: 'Tổng Doanh thu',
    key: 'revenue',
    width: 18,
    isSum: true,
    align: 'right',
    style: { numFmt: MONEY },
  },
  {
    header: 'Thuế GTGT',
    key: 'vatAmount',
    width: 16,
    isSum: true,
    align: 'right',
    style: { numFmt: MONEY },
  },
  {
    header: 'Phát sinh phải thu',
    key: 'receivableTotal',
    width: 16,
    isSum: true,
    align: 'right',
    style: { numFmt: MONEY },
  },
  {
    header: 'Đã thu',
    key: 'receivablePaid',
    width: 15,
    isSum: true,
    align: 'right',
    style: { numFmt: MONEY },
  },
  {
    header: 'Còn phải thu',
    key: 'receivableBalance',
    width: 16,
    isSum: true,
    align: 'right',
    style: { numFmt: MONEY },
  },
  {
    header: 'PT 0-30 ngày',
    key: 'recAging0_30',
    width: 14,
    isSum: true,
    align: 'right',
    style: { numFmt: MONEY },
  },
  {
    header: 'PT 31-60 ngày',
    key: 'recAging31_60',
    width: 14,
    isSum: true,
    align: 'right',
    style: { numFmt: MONEY },
  },
  {
    header: 'PT 61-90 ngày',
    key: 'recAging61_90',
    width: 14,
    isSum: true,
    align: 'right',
    style: { numFmt: MONEY },
  },
  {
    header: 'PT >90 ngày',
    key: 'recAgingOver90',
    width: 14,
    isSum: true,
    align: 'right',
    style: { numFmt: MONEY },
  },
  {
    header: 'Tuổi nợ PT (ngày)',
    key: 'recMaxAgingDays',
    width: 14,
    align: 'center',
  },
  {
    header: 'Giá vốn Phụ tùng',
    key: 'partsCost',
    width: 18,
    isSum: true,
    align: 'right',
    style: { numFmt: MONEY },
  },
  {
    header: 'Chi phí thợ / Khác',
    key: 'otherCost',
    width: 18,
    isSum: true,
    align: 'right',
    style: { numFmt: MONEY },
  },
  {
    header: 'Hoa hồng chung',
    key: 'commissionAmount',
    width: 16,
    isSum: true,
    align: 'right',
    style: { numFmt: MONEY },
  },
  {
    header: 'Tổng Chi phí',
    key: 'cost',
    width: 18,
    isSum: true,
    align: 'right',
    style: { numFmt: MONEY },
  },
  {
    header: 'Phát sinh phải trả',
    key: 'payableTotal',
    width: 16,
    isSum: true,
    align: 'right',
    style: { numFmt: MONEY },
  },
  {
    header: 'Đã chi',
    key: 'payablePaid',
    width: 15,
    isSum: true,
    align: 'right',
    style: { numFmt: MONEY },
  },
  {
    header: 'Còn phải trả',
    key: 'payableBalance',
    width: 16,
    isSum: true,
    align: 'right',
    style: { numFmt: MONEY },
  },
  {
    header: 'PTr 0-30 ngày',
    key: 'payAging0_30',
    width: 14,
    isSum: true,
    align: 'right',
    style: { numFmt: MONEY },
  },
  {
    header: 'PTr 31-60 ngày',
    key: 'payAging31_60',
    width: 14,
    isSum: true,
    align: 'right',
    style: { numFmt: MONEY },
  },
  {
    header: 'PTr 61-90 ngày',
    key: 'payAging61_90',
    width: 14,
    isSum: true,
    align: 'right',
    style: { numFmt: MONEY },
  },
  {
    header: 'PTr >90 ngày',
    key: 'payAgingOver90',
    width: 14,
    isSum: true,
    align: 'right',
    style: { numFmt: MONEY },
  },
  {
    header: 'Tuổi nợ PTr (ngày)',
    key: 'payMaxAgingDays',
    width: 14,
    align: 'center',
  },
  {
    header: 'Lợi nhuận gộp',
    key: 'grossProfit',
    width: 18,
    isSum: true,
    align: 'right',
    style: { numFmt: MONEY },
  },
  {
    header: 'Biên LN (%)',
    key: 'marginRate',
    width: 13,
    align: 'right',
    style: { numFmt: '0.0%' },
  },
  { header: 'Chi nhánh', key: 'branchName', width: 20, align: 'left' },
];

export const PNL_GROUPED_KEYS = new Set([
  'serviceRevenue',
  'partsRevenue',
  'receivableTotal',
  'receivablePaid',
  'recAging0_30',
  'recAging31_60',
  'recAging61_90',
  'recAgingOver90',
  'partsCost',
  'otherCost',
  'commissionAmount',
  'payableTotal',
  'payablePaid',
  'payAging0_30',
  'payAging31_60',
  'payAging61_90',
  'payAgingOver90',
]);

export const CASE_PNL_GROUPS: Record<
  string,
  { palette: ColumnGroupPalette; keys: string[] }
> = {
  revenueDetail: {
    palette: COMPLETED_CASES_COLUMN_GROUPS.receivable.palette,
    keys: ['serviceRevenue', 'partsRevenue'],
  },
  revenueTotal: {
    palette: { header: 'FF065F46', summary: 'FFA7F3D0', body: 'FFD1FAE5' },
    keys: ['revenue'],
  },
  costDetail: {
    palette: COMPLETED_CASES_COLUMN_GROUPS.payable.palette,
    keys: ['partsCost', 'otherCost', 'commissionAmount'],
  },
  costTotal: {
    palette: { header: 'FF9F1239', summary: 'FFFECDD3', body: 'FFFFE4E6' },
    keys: ['cost'],
  },
  profit: {
    palette: COMPLETED_CASES_COLUMN_GROUPS.profit.palette,
    keys: ['grossProfit', 'marginRate'],
  },
  ...UNIFIED_DEBT_GROUPS,
};

const AGING_SUFFIXES = [
  ['0_30', 'aging0_30'],
  ['31_60', 'aging31_60'],
  ['61_90', 'aging61_90'],
  ['Over90', 'agingOver90'],
] as const;

export function applyPrefixedAgingStyles(
  sheet: ExcelJS.Worksheet,
  columns: ExcelReportColumnDef[],
  prefixes: readonly string[],
  startDataRow = 5,
) {
  const endRow = Math.max(startDataRow, sheet.rowCount);
  for (const prefix of prefixes) {
    for (const [suffix, specKey] of AGING_SUFFIXES) {
      const colIdx = columns.findIndex((c) => c.key === `${prefix}${suffix}`);
      if (colIdx < 0) continue;
      const excelCol = colIdx + 1;
      const spec = AGING_EXCEL_COLOR_MAP[specKey];

      const headerCell = sheet.getRow(4).getCell(excelCol);
      headerCell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: spec.header.fill },
      };
      headerCell.font = {
        name: 'Calibri',
        size: 10,
        bold: true,
        color: { argb: spec.header.font },
      };

      for (const rNo of [1, 2]) {
        const sc = sheet.getRow(rNo).getCell(excelCol);
        if (sc.font)
          sc.font = { ...sc.font, color: { argb: spec.summaryFont } };
      }

      for (let r = startDataRow; r <= endRow; r++) {
        const cell = sheet.getRow(r).getCell(excelCol);
        if ((Number(cell.value) || 0) > 0) {
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: spec.data.fill },
          };
          cell.font = {
            name: 'Calibri',
            size: 10,
            bold: spec.data.bold ?? false,
            color: { argb: spec.data.font },
          };
        }
      }
    }
  }
}

export function applyColumnGrouping(
  sheet: ExcelJS.Worksheet,
  columns: ExcelReportColumnDef[],
  groupedKeys: Set<string>,
) {
  sheet.properties.outlineLevelCol = 1;
  columns.forEach((col, i) => {
    if (groupedKeys.has(col.key)) {
      sheet.getColumn(i + 1).outlineLevel = 1;
    }
  });
}
