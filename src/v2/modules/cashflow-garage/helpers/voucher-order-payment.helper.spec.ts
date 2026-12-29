import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

import { planOrderPayment } from './voucher-order-payment.helper';

const manager = (total = '1000.00', vouchers: unknown[] = []) =>
  ({
    query: jest.fn(async (sql: string) =>
      sql.includes('FROM proc_orders_garage')
        ? [
            {
              id: 'o1',
              order_no: 'PO-1',
              supplier_name: 'NCC A',
              branch_id: 'b1',
              status: 'ISSUED',
              total_amount: total,
            },
          ]
        : vouchers,
    ),
  }) as unknown as EntityManager;

describe('planOrderPayment', () => {
  it('phiếu không gắn đơn mua thì bỏ qua, không truy vấn', async () => {
    const m = manager();
    await expect(
      planOrderPayment(m, { voucherType: 'PAYMENT', amount: 1 }),
    ).resolves.toBeNull();
    expect(m.query).not.toHaveBeenCalled();
  });

  it('chỉ phiếu chi, không gắn phiếu dịch vụ, không dùng nội dung tự ghi chi phí vận hành', async () => {
    const base = { procurementOrderId: 'o1', amount: 100 };
    await expect(
      planOrderPayment(manager(), { ...base, voucherType: 'RECEIPT' }),
    ).rejects.toThrow(BadRequestException);
    await expect(
      planOrderPayment(manager(), {
        ...base,
        voucherType: 'PAYMENT',
        caseId: 'c1',
      }),
    ).rejects.toThrow(/không gắn phiếu dịch vụ/);
    await expect(
      planOrderPayment(manager(), {
        ...base,
        voucherType: 'PAYMENT',
        paymentContent: '10. Vật tư tiêu hao',
      }),
    ).rejects.toThrow(/chi phí vận hành/);
  });

  it('hợp lệ thì trả đơn để điền nhà cung cấp, chi nhánh; vượt phần còn lại thì chặn', async () => {
    const ok = await planOrderPayment(manager(), {
      procurementOrderId: 'o1',
      voucherType: 'PAYMENT',
      amount: 1000,
      paymentContent: '9. Phụ tùng / vật tư',
    });
    expect(ok).toMatchObject({ supplierName: 'NCC A', branchId: 'b1' });
    await expect(
      planOrderPayment(manager(), {
        procurementOrderId: 'o1',
        voucherType: 'PAYMENT',
        amount: 1000.5,
      }),
    ).rejects.toThrow(/vượt phần còn phải trả/);
  });
});
