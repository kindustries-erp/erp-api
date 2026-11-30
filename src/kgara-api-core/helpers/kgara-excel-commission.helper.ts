/**
 * 3 cột hoa hồng của Excel vụ việc V1: định nghĩa cột và cách tách chi phí thành các cột cộng lại
 * đúng bằng tổng. HH môi giới, HH giám định viên nằm trong chi phí KGara ghi nhận; HH chung được
 * cộng thêm vào tổng.
 */
import {
  COMMISSION_MONEY_TOLERANCE,
  KgaraCommissions,
} from '../utils/kgara-commission.util';
import type { ExcelReportColumnDef } from './kgara-excel-layout.helper';

export const COMMISSION_COLUMN_KEYS = [
  'hhMoiGioi',
  'hhGiamDinh',
  'hhChung',
] as const;

const column = (header: string, key: string): ExcelReportColumnDef => ({
  header,
  key,
  width: 22,
  isSum: true,
  align: 'right',
  style: { numFmt: '#,##0.00' },
});

export const COMMISSION_EXCEL_COLUMNS: ExcelReportColumnDef[] = [
  column('HH môi giới (VNĐ)', 'hhMoiGioi'),
  column('HH giám định viên (VNĐ)', 'hhGiamDinh'),
  column('HH chung, chưa vào phải trả (VNĐ)', 'hhChung'),
];

export function commissionCellValues(commissions: KgaraCommissions) {
  return {
    hhMoiGioi: commissions.broker,
    hhGiamDinh: commissions.assessor,
    hhChung: commissions.general,
  };
}

export interface CaseCostBreakdown {
  /** Nhân công và chi phí khác, đã trừ phụ tùng và 3 loại hoa hồng. */
  other: number;
  /** Các cột thành phần cộng lại đúng bằng tổng; sai thì ô tổng ghi giá trị, không đặt công thức. */
  reconciles: boolean;
}

export function splitCaseCost(
  total: number,
  parts: number,
  commissions: KgaraCommissions,
): CaseCostBreakdown {
  const known =
    parts + commissions.broker + commissions.assessor + commissions.general;
  return {
    other: Math.max(0, total - known),
    reconciles: known - total <= COMMISSION_MONEY_TOLERANCE,
  };
}

/** Công thức cộng các ô: `SUM(a:b)` khi các cột liền nhau, ngược lại ghép `a+b+…`. */
export function sumCellsFormula(
  columns: ExcelReportColumnDef[],
  keys: readonly string[],
  refs: string[],
): string {
  const start = columns.findIndex((c) => c.key === keys[0]);
  const adjacent = keys.every((key, i) => columns[start + i]?.key === key);
  return adjacent ? `SUM(${refs[0]}:${refs[refs.length - 1]})` : refs.join('+');
}
