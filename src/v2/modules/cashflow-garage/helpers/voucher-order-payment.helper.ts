import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

import {
  assertGarageOrderPayable,
  type GarageOrderPaymentSummary,
} from '../../procurement-orders-garage/helpers/garage-order-payment.helper';
import { getOpexCategoryForContent } from '../rules/cashflow-payment.rules';

export interface OrderPaymentVoucherInput {
  procurementOrderId?: string | null;
  voucherType?: string | null;
  amount?: number | string | null;
  caseId?: string | null;
  caseSplits?: unknown[] | null;
  paymentContent?: string | null;
}

/**
 * Phiếu chi gắn đơn mua Garage: chỉ là phiếu chi, không gắn phiếu dịch vụ (công nợ NCC của phiếu
 * dịch vụ đi đường riêng) và không dùng nội dung tự ghi chi phí vận hành (chi phí của hàng dùng ngay
 * đã ghi lúc xác nhận nhận hàng, ghi nữa là trùng). Trả đơn để điền nhà cung cấp và chi nhánh;
 * phiếu không gắn đơn thì trả null.
 */
export async function planOrderPayment(
  manager: EntityManager,
  input: OrderPaymentVoucherInput,
  excludeVoucherId?: string,
): Promise<GarageOrderPaymentSummary | null> {
  if (!input.procurementOrderId) return null;
  if (input.voucherType !== 'PAYMENT') {
    throw new BadRequestException('Chỉ phiếu chi mới gắn được đơn mua.');
  }
  if (input.caseId || input.caseSplits?.length) {
    throw new BadRequestException(
      'Phiếu chi cho đơn mua không gắn phiếu dịch vụ.',
    );
  }
  if (getOpexCategoryForContent(input.paymentContent)) {
    throw new BadRequestException(
      `Nội dung "${input.paymentContent}" tự ghi chi phí vận hành, không dùng cho phiếu chi của đơn mua.`,
    );
  }
  return assertGarageOrderPayable(
    manager,
    input.procurementOrderId,
    Number(input.amount),
    excludeVoucherId,
  );
}
