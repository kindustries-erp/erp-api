import { FlowEventBus } from '@/v2/core/platform/flow-events';
import { ReceiptInvoiceListenerService } from './receipt-invoice-listener.service';

function build(
  first: { matched: number; invoiceIds: string[] },
  dropped: string[] = [],
) {
  const bus = new FlowEventBus();
  const matches = {
    dropStale: jest.fn().mockResolvedValueOnce(dropped).mockResolvedValue([]),
    autoMatch: jest
      .fn()
      .mockResolvedValueOnce(first)
      .mockResolvedValue({ matched: 0, invoiceIds: [] }),
  };
  new ReceiptInvoiceListenerService(bus, matches as never).onModuleInit();
  const seen: string[] = [];
  bus.subscribe('DOCUMENT_CHANGED', 'posting', (event) => {
    seen.push(`${event.scope}:${event.ids.join(',')}`);
    return Promise.resolve();
  });
  const publish = (scope: 'STOCK' | 'INVOICE' | 'CASHFLOW', ids: string[]) =>
    bus.publish([{ type: 'DOCUMENT_CHANGED', scope, ids, actorId: 'u1' }]);
  return { matches, seen, publish };
}

describe('ReceiptInvoiceListenerService', () => {
  it('phiếu nhập ghi sổ: tự khớp rồi báo làm mới bút toán hóa đơn, không lặp vô hạn', async () => {
    const { matches, seen, publish } = build({
      matched: 1,
      invoiceIds: ['i1'],
    });
    await publish('STOCK', ['r1']);
    expect(matches.autoMatch).toHaveBeenNthCalledWith(
      1,
      { receiptIds: ['r1'] },
      'u1',
    );
    expect(matches.autoMatch).toHaveBeenCalledTimes(2);
    expect(seen).toEqual(['INVOICE:i1', 'STOCK:r1']);
  });

  it('phiếu nhập hủy: hóa đơn mất cặp cũng được làm mới', async () => {
    const { seen, publish } = build({ matched: 0, invoiceIds: [] }, ['i2']);
    await publish('STOCK', ['r1']);
    expect(seen).toContain('INVOICE:i2');
  });

  it('dòng tiền đổi thì không làm gì', async () => {
    const { matches, publish } = build({ matched: 0, invoiceIds: [] });
    await publish('CASHFLOW', ['c1']);
    expect(matches.autoMatch).not.toHaveBeenCalled();
  });
});
