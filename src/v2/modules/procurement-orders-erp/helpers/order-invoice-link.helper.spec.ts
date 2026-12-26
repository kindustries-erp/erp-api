import type { EntityManager } from 'typeorm';
import { setOrderSupplierInvoice } from './order-invoice-link.helper';

const managerOf = (...results: unknown[][]) => {
  const query = jest.fn();
  results.forEach((r) => query.mockResolvedValueOnce(r));
  query.mockResolvedValue([]);
  return { query, m: { query } as unknown as EntityManager };
};
const order = { supplier_invoice_id: null, branch_id: 'pq' };
const invoice = {
  direction: 'IN',
  invoice_no: '123',
  branch_id: null,
  branch_ids: null,
};
const free = { no_invoice: false, taken: false };

describe('setOrderSupplierInvoice', () => {
  it('gắn hóa đơn mua còn hiệu lực, lưu số hóa đơn', async () => {
    const { m, query } = managerOf([order], [invoice], [free]);
    await expect(setOrderSupplierInvoice(m, 'o1', 'i1')).resolves.toEqual({
      previousId: null,
      currentId: 'i1',
    });
    expect(query.mock.calls[3][1]).toEqual(['o1', 'i1', '123']);
  });

  it('chặn hóa đơn bán, khác chi nhánh, đã gắn đơn khác, đơn đã nhận không hóa đơn', async () => {
    const attempt = (...results: unknown[][]) =>
      setOrderSupplierInvoice(managerOf([order], ...results).m, 'o1', 'i1');
    await expect(attempt([{ ...invoice, direction: 'OUT' }])).rejects.toThrow(
      'mua vào',
    );
    await expect(attempt([{ ...invoice, branch_id: 'dt' }])).rejects.toThrow(
      'chi nhánh khác',
    );
    await expect(
      attempt([invoice], [{ ...free, taken: true }]),
    ).rejects.toThrow('đơn mua khác');
    await expect(
      attempt([invoice], [{ ...free, no_invoice: true }]),
    ).rejects.toThrow('không có hóa đơn');
  });

  it('gỡ hóa đơn trả lại hóa đơn cũ để dựng lại bút toán', async () => {
    const { m } = managerOf([{ ...order, supplier_invoice_id: 'i0' }]);
    await expect(setOrderSupplierInvoice(m, 'o1', null)).resolves.toEqual({
      previousId: 'i0',
      currentId: null,
    });
  });
});
