import { ReceiptInvoiceDocumentService } from './receipt-invoice-document.service';

type Row = Record<string, any>;

const receipt = (lineId: string, over: Row = {}): Row => ({
  lineId,
  receiptId: 'r1',
  receiptDate: '2026-12-25',
  supplierName: 'NCC A',
  itemCode: `PT-${lineId}`,
  itemName: `Món ${lineId}`,
  unit: 'Cái',
  qty: 10,
  openQty: 10,
  unitCost: 100,
  taxCode: '0100',
  orderInvoiceId: null,
  ...over,
});
const header = (invoiceId: string, over: Row = {}): Row => ({
  invoiceId,
  invoiceNo: `HD-${invoiceId}`,
  invoiceDate: '2026-12-25',
  supplierName: 'NCC A',
  taxCode: '0100',
  amount: 2000,
  ...over,
});
const line = (invoiceId: string, invoiceItemId: string, over: Row = {}) => ({
  invoiceId,
  invoiceItemId,
  name: `Dòng ${invoiceItemId}`,
  unit: 'Cái',
  printedCode: null,
  itemCode: null,
  qty: 10,
  rawPrice: '100',
  rawAmount: '1000',
  openQty: 10,
  ...over,
});

function build(
  data: {
    receipts?: Row[];
    headers?: Row[];
    lines?: Row[];
    owned?: string[];
    linked?: Row[];
    pairs?: Row[];
    known?: Record<string, string>;
  } = {},
) {
  const order: string[] = [];
  const query = jest.fn(async (sql: string, params: any[] = []) => {
    if (sql.includes('pg_advisory_xact_lock')) {
      order.push(String(params[0]).split(':')[0]);
      return [];
    }
    if (sql.includes('FOR SHARE')) return [];
    if (sql.includes('AS "orderInvoiceId"'))
      return data.receipts ?? [receipt('a'), receipt('b')];
    if (sql.includes('AS "printedCode"')) return data.lines ?? [];
    if (sql.includes('SELECT "id" FROM "finance_invoice_items"'))
      return (data.owned ?? params[1]).map((id: string) => ({ id }));
    if (sql.includes('LEFT JOIN "goods_receipt_invoice_matches_garage" x'))
      return data.linked ?? [];
    if (sql.includes('SELECT x."id"')) return data.pairs ?? [];
    return data.headers ?? [header('i1')];
  });
  const manager: any = { query };
  const matches = {
    save: jest.fn(async (..._args: any[]) => ['i1']),
    remove: jest.fn(async (_m: unknown, id: string) => ['i1', `o-${id}`]),
  };
  const links = {
    assignCode: jest.fn(async (..._args: any[]) => {
      order.push('assign');
    }),
  };
  const matcher = {
    knownCodes: jest.fn(async () => new Map(Object.entries(data.known ?? {}))),
  };
  const service = new ReceiptInvoiceDocumentService(
    { query, manager } as never,
    matches as never,
    links as never,
    matcher as never,
  );
  return { service, manager, query, matches, links, order };
}

describe('ReceiptInvoiceDocumentService', () => {
  describe('list', () => {
    it('hóa đơn hợp nhiều món nhất đứng đầu và được đề xuất', async () => {
      const { service } = build({
        headers: [header('i1'), header('i2')],
        lines: [
          line('i1', 'x1', { itemCode: 'PT-a' }),
          line('i2', 'y1', { itemCode: 'PT-a' }),
          line('i2', 'y2'),
        ],
        known: { y2: 'PT-b' },
      });
      const result = await service.list('r1');
      expect(result).toMatchObject({ openLines: 2, openAmount: 2000 });
      expect(
        result.items.map((r) => [r.invoiceId, r.matchedLines, r.recommended]),
      ).toEqual([
        ['i2', 2, true],
        ['i1', 1, false],
      ]);
    });

    it('hóa đơn gắn ở đơn mua đứng đầu dù chưa xếp được món nào', async () => {
      const { service } = build({
        receipts: [receipt('a', { orderInvoiceId: 'i9' })],
        headers: [header('i1'), header('i9')],
        lines: [
          line('i1', 'x1', { itemCode: 'PT-a' }),
          line('i9', 'z1', { rawPrice: '999' }),
        ],
      });
      const [first] = (await service.list('r1')).items;
      expect(first).toMatchObject({
        invoiceId: 'i9',
        linkedToOrder: true,
        recommended: true,
      });
    });

    it('không món nào hợp thì không đề xuất; hóa đơn đã khớp hết thì ẩn', async () => {
      const { service } = build({
        headers: [header('i1'), header('i2')],
        lines: [
          line('i1', 'x1', { rawPrice: '999' }),
          line('i2', 'y1', { openQty: 0 }),
        ],
      });
      const { items } = await service.list('r1');
      expect(items.map((r) => [r.invoiceId, r.recommended])).toEqual([
        ['i1', false],
      ]);
    });

    it('phiếu không còn món chờ: trả rỗng, không đọc hóa đơn', async () => {
      const { service, query } = build({
        receipts: [receipt('a', { openQty: 0 })],
      });
      expect((await service.list('r1')).items).toEqual([]);
      expect(query).toHaveBeenCalledTimes(1);
    });

    it('ký tự đại diện trong ô tìm được thoát', async () => {
      const { service, query } = build();
      await service.list('r1', ' 10% ');
      expect(query.mock.calls[1][1]![3]).toBe('%10\\%%');
    });
  });

  it('proposal: xếp sẵn món rõ, món còn lại để trống', async () => {
    const { service } = build({
      lines: [line('i1', 'x1', { itemCode: 'PT-a', openQty: 6 })],
    });
    const result = await service.proposal('r1', 'i1');
    expect(
      result.lines.map((l) => [l.receiptLineId, l.invoiceItemId, l.qty]),
    ).toEqual([
      ['a', 'x1', 6],
      ['b', null, 0],
    ]);
    expect(result.invoiceLines).toHaveLength(1);
  });

  it('proposal: hóa đơn hết hiệu lực thì 400', async () => {
    const { service } = build({ headers: [] });
    await expect(service.proposal('r1', 'i1')).rejects.toThrow(
      'không còn hiệu lực',
    );
  });

  describe('match', () => {
    const items = [
      { receiptLineId: 'a', invoiceItemId: 'x1', qty: 4 },
      { receiptLineId: 'b', invoiceItemId: 'x2', qty: 10 },
    ];
    const linked = [
      { linkId: 'k1', invoiceItemId: 'x1', receiptLineId: 'a', qty: 6 },
      { linkId: 'k2', invoiceItemId: 'x2', receiptLineId: null, qty: null },
    ];

    it('khóa hóa đơn trước dòng phiếu nhập, gắn mã, rồi lưu số cộng dồn', async () => {
      const { service, manager, matches, links, order } = build({ linked });
      const ids = await service.match(manager, 'r1', 'i1', items, 'u1');
      expect(ids).toEqual(['i1']);
      expect(order).toEqual([
        'garage-invoice-stock',
        'garage-receipt-offset',
        'garage-receipt-offset',
        'assign',
        'assign',
      ]);
      expect(links.assignCode).toHaveBeenCalledWith(
        manager,
        'x1',
        'PT-a',
        'u1',
      );
      expect(matches.save).toHaveBeenCalledWith(
        manager,
        [
          { linkId: 'k1', receiptLineId: 'a', qty: 10 },
          { linkId: 'k2', receiptLineId: 'b', qty: 10 },
        ],
        'MANUAL',
        'u1',
      );
    });

    it('món của phiếu khác, hoặc dòng của hóa đơn khác: 400 trước khi gắn mã', async () => {
      const other = build({ receipts: [receipt('a')] });
      await expect(
        other.service.match(other.manager, 'r1', 'i1', items, null),
      ).rejects.toThrow('không còn chờ hóa đơn');
      const foreign = build({ owned: ['x1'] });
      await expect(
        foreign.service.match(foreign.manager, 'r1', 'i1', items, null),
      ).rejects.toThrow('không thuộc hóa đơn');
      expect(foreign.links.assignCode).not.toHaveBeenCalled();
    });

    it('một dòng không gắn được mã: lỗi ra ngoài để hủy transaction, không lưu cặp nào', async () => {
      const { service, manager, links, matches } = build({ linked });
      links.assignCode.mockRejectedValueOnce(new Error('đã gắn mã PT-Z'));
      await expect(
        service.match(manager, 'r1', 'i1', items, null),
      ).rejects.toThrow('PT-Z');
      expect(matches.save).not.toHaveBeenCalled();
    });
  });

  it('remove: gỡ mọi cặp giữa hai chứng từ; không còn cặp nào thì 400', async () => {
    const { service, manager, matches } = build({
      pairs: [{ id: 'p1' }, { id: 'p2' }],
    });
    expect(await service.remove(manager, 'r1', 'i1', 'u1')).toEqual([
      'i1',
      'o-p1',
      'o-p2',
    ]);
    expect(matches.remove).toHaveBeenCalledTimes(2);
    const none = build();
    await expect(
      none.service.remove(none.manager, 'r1', 'i1', null),
    ).rejects.toThrow('đã được gỡ');
  });
});
