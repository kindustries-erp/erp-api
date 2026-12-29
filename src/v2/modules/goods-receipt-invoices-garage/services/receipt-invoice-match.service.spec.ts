import { ReceiptInvoiceMatchService } from './receipt-invoice-match.service';

type Row = Record<string, any>;

const invoice = (over: Row = {}): Row => ({
  linkId: 'k1',
  invoiceId: 'i1',
  itemCode: 'PT-1',
  qty: 10,
  openQty: 10,
  unitPrice: 50000,
  taxCode: '0100',
  orderIds: [],
  ...over,
});
const receipt = (over: Row = {}): Row => ({
  lineId: 'l1',
  receiptId: 'r1',
  itemCode: 'PT-1',
  qty: 10,
  openQty: 10,
  unitCost: 50000,
  taxCode: '0100',
  orderId: null,
  orderInvoiceId: null,
  ...over,
});

function build(
  data: {
    invoices?: Row[];
    receipts?: Row[];
    pairs?: Row[];
    stale?: Row[];
  } = {},
) {
  const calls: { sql: string; params: any[] }[] = [];
  const query = jest.fn((sql: string, params: any[] = []) => {
    calls.push({ sql, params });
    const clone = (rows: Row[]) => Promise.resolve(rows.map((r) => ({ ...r })));
    if (sql.includes('pg_advisory_xact_lock')) return clone([]);
    if (sql.includes('FOR SHARE') || sql.includes('INSERT INTO'))
      return clone([]);
    if (sql.includes('WITH scope')) return clone(data.stale ?? []);
    if (sql.includes('DISTINCT UPPER')) return clone([{ code: 'PT-1' }]);
    if (sql.includes('DISTINCT "invoice_id"'))
      return clone([{ id: 'i2' }, { id: 'i1' }]);
    if (sql.includes('AS "removed"')) return clone(data.pairs ?? []);
    if (sql.includes('AS "orderIds"'))
      return clone(data.invoices ?? [invoice()]);
    return clone(data.receipts ?? [receipt()]);
  });
  const manager: any = { query };
  const dataSource: any = {
    query,
    manager,
    transaction: (work: (m: unknown) => unknown) => work(manager),
  };
  const inserts = () =>
    calls.filter((c) => c.sql.includes('INSERT INTO')).map((c) => c.params);
  return {
    service: new ReceiptInvoiceMatchService(dataSource),
    manager,
    calls,
    inserts,
  };
}
const pair = (qty: number, over: Row = {}): any => ({
  linkId: 'k1',
  receiptLineId: 'l1',
  qty,
  ...over,
});

describe('ReceiptInvoiceMatchService', () => {
  describe('save', () => {
    it('khóa hóa đơn theo thứ tự rồi dòng phiếu nhập trước khi đọc số còn lại', async () => {
      const { service, manager, calls } = build();
      await service.save(manager, [pair(10)], 'MANUAL', 'u1');
      const locks = calls
        .filter((c) => c.sql.includes('pg_advisory'))
        .map((c) => c.params[0]);
      expect(locks).toEqual([
        'garage-invoice-stock:i1',
        'garage-invoice-stock:i2',
        'garage-receipt-offset:l1',
      ]);
      const lastLock = calls.findIndex((c) => c.sql.includes('FOR SHARE'));
      expect(lastLock).toBeLessThan(
        calls.findIndex((c) => c.sql.includes('"orderIds"')),
      );
    });

    it('chia một dòng hóa đơn cho hai phiếu, trả cả hóa đơn gắn ở đơn mua', async () => {
      const { service, manager, inserts } = build({
        receipts: [
          receipt({ qty: 4, openQty: 4 }),
          receipt({ lineId: 'l2', qty: 6, openQty: 6, orderInvoiceId: 'i9' }),
        ],
      });
      const ids = await service.save(
        manager,
        [pair(4), pair(6, { receiptLineId: 'l2' })],
        'MANUAL',
        'u1',
      );
      expect(ids).toEqual(['i1', 'i9']);
      expect(inserts()).toHaveLength(2);
    });

    it.each<[string, Row, number, RegExp]>([
      [
        'vượt số còn của hóa đơn',
        { invoices: [invoice({ openQty: 3 })] },
        4,
        /Dòng hóa đơn chỉ còn 3/,
      ],
      [
        'vượt số còn của phiếu',
        { receipts: [receipt({ openQty: 3 })] },
        4,
        /Dòng phiếu nhập chỉ còn 3/,
      ],
      [
        'khác mã hàng',
        { receipts: [receipt({ itemCode: 'PT-2' })] },
        1,
        /khác mã/,
      ],
      [
        'khác mã số thuế',
        { receipts: [receipt({ taxCode: '0200' })] },
        1,
        /khác mã số thuế/,
      ],
      ['hóa đơn hết hiệu lực', { invoices: [] }, 1, /không còn hiệu lực/],
      [
        'phiếu không còn chờ',
        { receipts: [] },
        1,
        /không còn ở trạng thái chờ/,
      ],
    ])('từ chối khi %s', async (_name, data, qty, message) => {
      const { service, manager, inserts } = build(data);
      await expect(
        service.save(manager, [pair(qty)], 'MANUAL', null),
      ).rejects.toThrow(message);
      expect(inserts()).toHaveLength(0);
    });

    it('tổng các cặp trong một lệnh không vượt dòng hóa đơn', async () => {
      const { service, manager } = build({
        receipts: [receipt(), receipt({ lineId: 'l2' })],
      });
      await expect(
        service.save(
          manager,
          [pair(6), pair(6, { receiptLineId: 'l2' })],
          'MANUAL',
          null,
        ),
      ).rejects.toThrow('chỉ còn 4');
    });

    it('gửi lại cặp đã có thì thay số cũ, không cộng dồn', async () => {
      const { service, manager, inserts } = build({
        invoices: [invoice({ openQty: 0 })],
        receipts: [receipt({ openQty: 0 })],
        pairs: [{ linkId: 'k1', receiptLineId: 'l1', qty: 10, removed: false }],
      });
      await service.save(manager, [pair(6)], 'MANUAL', 'u1');
      expect(inserts()[0]).toEqual(['l1', 'k1', 6, 'MANUAL', 'u1']);
    });
  });

  describe('autoMatch', () => {
    it('khớp cặp rõ ràng và trả hóa đơn cần làm mới', async () => {
      const { service, inserts } = build();
      await expect(
        service.autoMatch({ invoiceIds: ['i1'] }, null),
      ).resolves.toEqual({
        matched: 1,
        invoiceIds: ['i1'],
      });
      expect(inserts()[0]).toEqual(['l1', 'k1', 10, 'AUTO', null]);
    });

    it('món A trùng hai hóa đơn: khớp cả phiếu với hóa đơn đủ món, trong một transaction', async () => {
      const { service, inserts } = build({
        invoices: [
          invoice({ linkId: 'k1' }),
          invoice({ linkId: 'k2', itemCode: 'PT-2' }),
          invoice({ linkId: 'k9', invoiceId: 'i9' }),
        ],
        receipts: [receipt(), receipt({ lineId: 'l2', itemCode: 'PT-2' })],
      });
      const result = await service.autoMatch({ receiptIds: ['r1'] }, null);
      expect(result).toEqual({ matched: 2, invoiceIds: ['i1'] });
      expect(
        inserts()
          .map(([line, link]) => `${line}=${link}`)
          .sort(),
      ).toEqual(['l1=k1', 'l2=k2']);
    });

    it('cặp kế toán đã gỡ hoặc giá lệch quá 1% thì để yên', async () => {
      const removed = build({
        pairs: [{ linkId: 'k1', receiptLineId: 'l1', qty: 10, removed: true }],
      });
      expect((await removed.service.autoMatch(null, null)).matched).toBe(0);
      const dear = build({ invoices: [invoice({ unitPrice: 52000 })] });
      expect((await dear.service.autoMatch(null, null)).matched).toBe(0);
    });
  });

  it('dropStale trả các hóa đơn có cặp vừa bị bỏ', async () => {
    const { service, calls } = build({ stale: [{ id: 'i1' }] });
    await expect(service.dropStale({ receiptIds: ['r1'] })).resolves.toEqual([
      'i1',
    ]);
    expect(calls[0].params).toEqual([[], ['r1']]);
  });
});
