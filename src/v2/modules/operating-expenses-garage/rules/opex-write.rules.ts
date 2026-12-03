import { BadRequestException } from '@nestjs/common';

import { AUTO_COMMISSION_CATEGORY_KEYS } from './cost-group.rules';

/**
 * Khóa ghi của opex garage V2, cùng quy tắc V1 (`garage-opex.service.ts`). Hàm thuần, ném `BadRequestException`.
 * Không áp cho projector V1 → V2: dòng chiếu chép nguyên trạng từ V1.
 */
export const OPEX_WRITE_ERRORS = {
  autoCommission:
    'Hoa hồng Sale và Hoa hồng Dịch vụ do hệ thống tự tính từ P&L, không tạo hay sửa tay được. Dùng mục "Hoa hồng khác" để điều chỉnh.',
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
