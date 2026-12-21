import { NotFoundException } from '@nestjs/common';

import { InvoiceAdjustedLinesService } from './invoice-adjusted-lines.service';

const item = (over: object) => ({
  id: 'l1',
  invoiceId: 'o',
  description: 'Công tháo lắp',
  unit: 'CÔNG',
  quantity: '2',
  unitPrice: '500',
  preVatAmount: '1000',
  vatRate: '0.08',
  vatAmount: '0',
  discountAmount: '0',
  totalAmount: '0',
  extraData: {},
  ...over,
});

function setup(invoice: object | null, adjustments: object[]) {
  const invoices = {
    findById: jest.fn().mockResolvedValue(invoice),
    findItems: jest.fn().mockResolvedValue([item({})]),
  };
  const items = {
    query: jest.fn().mockResolvedValue(adjustments),
    find: jest.fn().mockResolvedValue([
      item({
        id: 'x1',
        invoiceId: 'a',
        description:
          'Điều chỉnh giảm đơn giá của hàng hóa dịch vụ: Công tháo lắp',
        unitPrice: '-100',
        preVatAmount: '-200',
      }),
    ]),
  };
  return {
    items,
    service: new InvoiceAdjustedLinesService(invoices as any, items as any),
  };
}

describe('InvoiceAdjustedLinesService', () => {
  it('dòng thiếu thuế và tổng tiền được tính trước khi cộng trừ', async () => {
    const { service } = setup({ preVatAmount: '1000' }, [
      {
        id: 'a',
        invoice_no: '2146',
        serial_no: null,
        invoice_date: '2026-10-01',
        pre_vat_amount: '-200',
        total_amount: '-216',
      },
    ]);
    const out = await service.find('o');
    expect(out.lines[0]).toEqual({
      lineId: 'l1',
      adjustment: { quantity: 0, preVatAmount: -200, totalAmount: -216 },
      effective: { quantity: 2, preVatAmount: 800, totalAmount: 864 },
    });
    expect(out.adjustments[0]).toMatchObject({
      invoiceId: 'a',
      unspecifiedAmount: 0,
    });
  });

  it('chưa có điều chỉnh thì trả rỗng và không đọc dòng hàng', async () => {
    const { service, items } = setup({ preVatAmount: '0' }, []);
    expect((await service.find('o')).lines).toEqual([]);
    expect(items.find).not.toHaveBeenCalled();
  });

  it('không có hóa đơn: 404', async () => {
    await expect(setup(null, []).service.find('o')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
