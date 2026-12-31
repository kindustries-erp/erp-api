/**
 * Nội bộ thanh toán (field `generalCommissionAmount`, trước đây là Hoa hồng KH): tiền xưởng chịu thay khách.
 * Trừ vào phần khách trả trước thuế rồi mới tính thuế; bản thân khoản này không có thuế, ghi vào chi phí và không
 * vào phải trả. Cột tổng của phiếu (`total_amount_with_tax`) là số phải thu, không gồm khoản này.
 *
 * Phiếu cũ chỉ theo cách tính này sau khi người dùng lưu lại báo giá: cờ `internalPaymentApplied` trên
 * `quote_detail`. Chưa có cờ thì giữ số cũ, kể cả khi đổi trạng thái.
 */
import { BadRequestException } from '@nestjs/common';

export interface InternalPaymentQuote {
  generalCommissionAmount?: number | string | null;
  internalPaymentApplied?: boolean;
}

type MaybeQuote = InternalPaymentQuote | null | undefined;

export const isInternalPaymentApplied = (quote: MaybeQuote): boolean =>
  quote?.internalPaymentApplied === true;

/** Số nội bộ thanh toán đang trừ vào phần khách trả; phiếu chưa lưu lại theo cách mới thì 0. */
export const internalPaidOf = (quote: MaybeQuote): number =>
  isInternalPaymentApplied(quote)
    ? Number(quote?.generalCommissionAmount ?? 0) || 0
    : 0;

/** Bản SQL của `isInternalPaymentApplied`; `alias` là bí danh của `cases_garage`. */
export const internalPaymentAppliedSql = (alias: string): string =>
  `COALESCE(${alias}."quote_detail" ->> 'internalPaymentApplied' = 'true', false)`;

/** Khách không còn phần nào để trừ thì không cho nhập. */
export function assertInternalPaymentWithinCustomer(
  internalPaid: number,
  customerPreTax: number,
): void {
  if (internalPaid <= customerPreTax) return;
  throw new BadRequestException(
    `Nội bộ thanh toán không được lớn hơn phần khách trả trước thuế (${customerPreTax.toLocaleString('vi-VN')} đ).`,
  );
}
