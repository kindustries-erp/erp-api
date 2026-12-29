import { ReceiptInvoiceQueryService } from './receipt-invoice-query.service';

type Row = Record<string, any>;
const receipt = (over: Row = {}): Row => ({
  lineId: 'l1',
  receiptId: 'r1',
  receiptNo: 'PN-1',
  receiptDate: '2026-12-20',
  itemCode: 'PT-1',
  itemName: 'Lọc dầu',
  qty: 10,
  openQty: 10,
  unitCost: 50000,
  taxCode: '0100',
  orderInvoiceId: null,
  daysWaiting: 5,
  ...over,
});
const invoice = (over: Row = {}): Row => ({
  linkId: 'k1',
  invoiceId: 'i1',
  invoiceNo: '001',
  invoiceDate: '2026-12-21',
  itemCode: 'pt-1',
  qty: 10,
  openQty: 10,
  unitPrice: 52000,
  taxCode: '0100',
  ...over,
});

function build(data: {
  invoices?: Row[];
  receipts?: Row[];
  orders?: Row[];
  pairs?: Row[];
}) {
  const query = jest.fn((sql: string, _params?: unknown[]) => {
    if (sql.includes('AS "before"')) return Promise.resolve([{ before: 100 }]);
    if (sql.includes('AS "total"'))
      return Promise.resolve([{ total: 3, amount: 900000 }]);
    if (sql.includes('"link_id" = $1 OR'))
      return Promise.resolve(data.pairs ?? []);
    if (sql.includes('AS "remainingQty"'))
      return Promise.resolve(data.orders ?? []);
    if (sql.includes('AS "orderIds"'))
      return Promise.resolve(data.invoices ?? []);
    return Promise.resolve(data.receipts ?? []);
  });
  return { service: new ReceiptInvoiceQueryService({ query } as any), query };
}

describe('ReceiptInvoiceQueryService', () => {
  it('pending: đếm gợi ý cùng nhà cung cấp, tổng theo trang và lũy kế', async () => {
    const { service, query } = build({
      receipts: [receipt()],
      invoices: [invoice(), invoice({ linkId: 'k2', taxCode: '0999' })],
    });
    const result = await service.pending({
      page: 2,
      pageSize: 1,
      search: '50%',
    });
    expect(result.items[0]).toMatchObject({
      suggestionCount: 1,
      openAmount: 500000,
      daysWaiting: 5,
    });
    expect(result.summaries.openAmount).toEqual({
      total: 900000,
      pageSubtotal: 500000,
      cumulative: 500100,
    });
    expect(query.mock.calls[0][1]).toEqual(['%50\\%%']);
  });

  it('theo dòng hóa đơn: cùng nhà cung cấp rồi giá gần, bỏ khác mã số thuế, kèm đơn chờ hàng', async () => {
    const { service } = build({
      invoices: [invoice()],
      receipts: [
        receipt({ lineId: 'none', taxCode: null }),
        receipt({ lineId: 'far', unitCost: 40000 }),
        receipt({ lineId: 'near', unitCost: 52000 }),
        receipt({ lineId: 'other', taxCode: '0999' }),
        receipt({ lineId: 'full', openQty: 0 }),
      ],
      orders: [{ orderId: 'o1' }],
      pairs: [{ linkId: 'k1', receiptLineId: 'near', qty: 4 }],
    });
    const result = await service.candidates({ invoiceItemId: 'x' });
    expect(result.items.map((i) => i.receiptLineId)).toEqual([
      'near',
      'far',
      'none',
    ]);
    expect(result.items.map((i) => i.matchedQty)).toEqual([4, 0, 0]);
    expect(result.openOrders).toEqual([{ orderId: 'o1' }]);
  });

  it('theo dòng phiếu nhập: giá lệch tính theo phiếu nhập', async () => {
    const { service } = build({ invoices: [invoice()], receipts: [receipt()] });
    const result = await service.candidates({ receiptLineId: 'l1' });
    expect(result.openQty).toBe(10);
    expect(result.items[0]).toMatchObject({
      documentNo: '001',
      unitPrice: 52000,
    });
    expect(result.items[0].priceDiff).toBeCloseTo(0.04);
  });

  it('dòng chưa đủ điều kiện trả rỗng; không gửi dòng nào thì từ chối', async () => {
    const { service } = build({});
    await expect(service.candidates({ invoiceItemId: 'x' })).resolves.toEqual({
      openQty: null,
      items: [],
      openOrders: [],
    });
    await expect(service.candidates({})).rejects.toThrow('không gửi cả hai');
  });
});
