import { InvoiceRelationQueryService } from './invoice-relation-query.service';

const invoice = (over: object = {}) =>
  ({
    id: 'a',
    direction: 'OUT',
    invoiceNo: '0012',
    serialNo: 'C26TGA',
    sellerTaxCode: null,
    relatedInvoiceNo: '007',
    ...over,
  }) as any;

describe('InvoiceRelationQueryService', () => {
  it('hai query cho cả trang, khóa là số đã chuẩn hóa và id', async () => {
    const query = jest.fn(async (..._args: unknown[]) => []);
    const service = new InvoiceRelationQueryService({ query } as any);
    await service.findFor([
      invoice(),
      invoice({ id: 'b', invoiceNo: '9', relatedInvoiceNo: null }),
    ]);
    expect(query).toHaveBeenCalledTimes(2);
    expect(query.mock.calls[0][1]).toEqual([
      ['OUT', 'OUT', 'OUT'],
      ['', '', ''],
      ['12', '7', '9'],
      ['a', 'b'],
    ]);
    expect(query.mock.calls[1][1]).toEqual([['a', 'b']]);
  });

  it('trang rỗng thì không gọi DB', async () => {
    const query = jest.fn();
    const service = new InvoiceRelationQueryService({ query } as any);
    expect((await service.findFor([])).size).toBe(0);
    expect(query).not.toHaveBeenCalled();
  });
});
