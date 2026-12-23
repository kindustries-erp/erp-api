import { BadRequestException, NotFoundException } from '@nestjs/common';
import {
  assertPurchaseInvoice,
  setGarageOrderSupplierInvoice,
} from './garage-order-invoice-link.helper';

const managerOf = (...results: unknown[][]) => {
  const query = jest.fn();
  for (const rows of results) query.mockResolvedValueOnce(rows);
  return { query } as any;
};

describe('gắn hóa đơn mua vào đơn mua Garage', () => {
  it('chỉ nhận hóa đơn mua vào còn hiệu lực', async () => {
    await expect(assertPurchaseInvoice(managerOf([]), 'i1')).rejects.toThrow(
      NotFoundException,
    );
    await expect(
      assertPurchaseInvoice(
        managerOf([{ id: 'i1', direction: 'OUT', invoice_no: '1' }]),
        'i1',
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('gắn: lưu id và điền số hóa đơn, trả hóa đơn cũ và mới', async () => {
    const manager = managerOf(
      [{ id: 'o1', supplier_invoice_id: 'old' }],
      [{ id: 'new', direction: 'IN', invoice_no: '0000123' }],
      [],
    );
    await expect(
      setGarageOrderSupplierInvoice(manager, 'o1', 'new'),
    ).resolves.toEqual({ previousId: 'old', currentId: 'new' });
    expect(manager.query.mock.calls[2][1]).toEqual(['o1', 'new', '0000123']);
  });

  it('gỡ: xóa liên kết; không đổi thì không ghi', async () => {
    const manager = managerOf([{ id: 'o1', supplier_invoice_id: 'old' }], []);
    await setGarageOrderSupplierInvoice(manager, 'o1', null);
    expect(manager.query.mock.calls[1][0]).toContain(
      'supplier_invoice_id = NULL',
    );
    const same = managerOf([{ id: 'o1', supplier_invoice_id: 'old' }]);
    await setGarageOrderSupplierInvoice(same, 'o1', 'old');
    expect(same.query).toHaveBeenCalledTimes(1);
  });

  it('không có đơn thì báo không tìm thấy', async () => {
    await expect(
      setGarageOrderSupplierInvoice(managerOf([]), 'o1', 'i1'),
    ).rejects.toThrow(NotFoundException);
  });
});
