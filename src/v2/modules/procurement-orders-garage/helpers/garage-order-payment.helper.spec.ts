import { BadRequestException, ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

import {
  assertGarageOrderPayable,
  garageOrderPaymentStatusOf,
  readGarageOrderPayments,
  syncGarageOrderPaymentStatus,
} from './garage-order-payment.helper';

const order = (over: Record<string, unknown> = {}) => ({
  id: 'o1',
  order_no: 'PO-1',
  supplier_name: 'NCC A',
  branch_id: 'b1',
  status: 'ISSUED',
  total_amount: '1000.00',
  ...over,
});
const voucher = (id: string, amount: string, status: string) => ({
  id,
  voucher_code: `PC-${id}`,
  trans_date: '2026-12-23',
  amount,
  status,
  payment_method: 'Tiền mặt',
});

function manager(orderRow: unknown, vouchers: unknown[]) {
  const query = jest.fn(async (sql: string) => {
    if (sql.includes('FROM proc_orders_garage'))
      return orderRow ? [orderRow] : [];
    if (sql.includes('FROM cashflow_vouchers_garage')) return vouchers;
    return [];
  });
  return { m: { query } as unknown as EntityManager, query };
}

describe('garage-order-payment.helper', () => {
  it('trạng thái thanh toán theo tổng đã chi', () => {
    expect(garageOrderPaymentStatusOf(1000, 0)).toBe('UNPAID');
    expect(garageOrderPaymentStatusOf(1000, 400)).toBe('PARTIAL');
    expect(garageOrderPaymentStatusOf(1000, 1000)).toBe('PAID');
    expect(garageOrderPaymentStatusOf(1000, 999.999)).toBe('PAID');
  });

  it('tổng hợp: đã chi chỉ tính phiếu PAID, còn lại trừ mọi phiếu còn hiệu lực', async () => {
    const { m } = manager(order(), [
      voucher('v1', '300.00', 'PAID'),
      voucher('v2', '200.00', 'PENDING'),
    ]);
    const out = await readGarageOrderPayments(m, 'o1');
    expect(out).toMatchObject({
      orderNo: 'PO-1',
      totalAmount: 1000,
      paidAmount: 300,
      committedAmount: 500,
      remainingAmount: 500,
    });
    expect(out.vouchers).toHaveLength(2);
  });

  it('chặn phiếu chi khi đơn chưa phát hành hoặc vượt phần còn lại', async () => {
    const draft = manager(order({ status: 'DRAFT' }), []);
    await expect(assertGarageOrderPayable(draft.m, 'o1', 1)).rejects.toThrow(
      ConflictException,
    );
    const { m } = manager(order(), [voucher('v1', '700.00', 'PENDING')]);
    await expect(assertGarageOrderPayable(m, 'o1', 301)).rejects.toThrow(
      BadRequestException,
    );
    await expect(assertGarageOrderPayable(m, 'o1', 300)).resolves.toBeDefined();
    // Sửa chính phiếu v1: không tính số cũ của nó.
    await expect(
      assertGarageOrderPayable(m, 'o1', 1000, 'v1'),
    ).resolves.toBeDefined();
  });

  it('đồng bộ: ghi trạng thái theo phiếu đã chi; không có đơn thì bỏ qua', async () => {
    const { m, query } = manager(order(), [voucher('v1', '1000.00', 'PAID')]);
    await syncGarageOrderPaymentStatus(m, 'o1');
    const update = query.mock.calls.find(([sql]) =>
      String(sql).includes('UPDATE proc_orders_garage'),
    ) as unknown as [string, unknown[]];
    expect(update[1]).toEqual(['o1', 'PAID']);

    const none = manager(order(), []);
    await syncGarageOrderPaymentStatus(none.m, null);
    expect(none.query).not.toHaveBeenCalled();
  });
});
