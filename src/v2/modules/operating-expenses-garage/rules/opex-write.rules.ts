import { BadRequestException } from '@nestjs/common';

import { AUTO_COMMISSION_CATEGORY_KEYS } from './cost-group.rules';

/**
 * Khóa ghi của opex garage V2, cùng quy tắc V1 (`garage-opex.service.ts`). Hàm thuần, ném `BadRequestException`.
 */
export const OPEX_WRITE_ERRORS = {
  autoCommission:
    'Hoa hồng Sale và Hoa hồng Dịch vụ do hệ thống tự tính từ P&L, không tạo hay sửa tay được. Dùng mục "Hoa hồng khác" để điều chỉnh.',
  autoDepreciation:
    'Từ tháng 01/2027 khấu hao lấy từ sổ tài sản, không nhập tay được.',
  voucherSourced:
    'Khoản chi này ghi nhận từ phiếu chi garage, vui lòng sửa tại Thu chi garage.',
  ojExceedsAmount: 'Số tiền OJ phải cùng dấu và không lớn hơn số tiền chi phí.',
} as const;

export function isAutoCommissionCategory(categoryKey?: string | null): boolean {
  return !!categoryKey && AUTO_COMMISSION_CATEGORY_KEYS.includes(categoryKey);
}

/** Chặn tạo hoặc chuyển sang/từ loại hoa hồng tự tính. */
export function assertNotAutoCommission(
  ...categoryKeys: Array<string | null | undefined>
): void {
  if (categoryKeys.some(isAutoCommissionCategory)) {
    throw new BadRequestException(OPEX_WRITE_ERRORS.autoCommission);
  }
}

/** Từ kỳ này khấu hao do sổ tài sản tính; các kỳ trước giữ số nhập tay. */
export const AUTO_DEPRECIATION_FROM_YEAR = 2027;
export const DEPRECIATION_KEY = 'KHAU_HAO';

export const isAutoDepreciation = (
  categoryKey: string | null | undefined,
  periodYear: number | string | null | undefined,
): boolean =>
  categoryKey === DEPRECIATION_KEY &&
  Number(periodYear) >= AUTO_DEPRECIATION_FROM_YEAR;

/** Chặn nhập tay khấu hao từ 01/2027 để lãi lỗ không trừ hai lần. */
export function assertNotAutoDepreciation(
  categoryKey: string | null | undefined,
  periodYear: number | string | null | undefined,
): void {
  if (isAutoDepreciation(categoryKey, periodYear)) {
    throw new BadRequestException(OPEX_WRITE_ERRORS.autoDepreciation);
  }
}

/** Dòng sinh từ phiếu chi chỉ sửa/xóa qua phiếu gốc. */
export function assertNotVoucherSourced(row: {
  sourceCashflowVoucherId?: string | null;
}): void {
  if (row.sourceCashflowVoucherId) {
    throw new BadRequestException(OPEX_WRITE_ERRORS.voucherSourced);
  }
}

/**
 * OJ cùng dấu và |OJ| ≤ |số tiền|. Số âm hợp lệ (V1 dùng để điều chỉnh giảm, ví dụ "Hoa hồng khác").
 * Nhận cả chuỗi numeric lẫn số.
 */
export function assertAmounts(
  amount: string | number,
  ojAmount: string | number,
): void {
  const a = Number(amount) || 0;
  const oj = Number(ojAmount) || 0;
  if (oj === 0) return;
  if (Math.sign(oj) !== Math.sign(a) || Math.abs(oj) > Math.abs(a)) {
    throw new BadRequestException(OPEX_WRITE_ERRORS.ojExceedsAmount);
  }
}
