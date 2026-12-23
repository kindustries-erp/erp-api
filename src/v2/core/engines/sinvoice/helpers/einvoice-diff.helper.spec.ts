import type { SinvoiceInvoicePayload } from '../sinvoice.types';
import { einvoiceContentChanged } from './einvoice-diff.helper';

const payload = (o: Record<string, unknown> = {}) =>
  ({
    generalInvoiceInfo: { transactionUuid: 'A', templateCode: '1/001' },
    buyerInfo: { buyerName: 'An', buyerTaxCode: '01' },
    itemInfo: [{ lineNumber: 1, itemName: 'Sơn', quantity: 1 }],
    taxBreakdowns: [],
    summarizeInfo: { totalAmountWithTax: 108 },
    ...o,
  }) as unknown as SinvoiceInvoicePayload;

describe('einvoiceContentChanged', () => {
  it('khác thứ tự key, mã giao dịch, mẫu: không coi là đổi', () => {
    const current = payload({
      generalInvoiceInfo: { transactionUuid: 'B', templateCode: '1/999' },
      buyerInfo: { buyerTaxCode: '01', buyerName: 'An', buyerEmail: undefined },
      itemInfo: [{ quantity: 1, itemName: 'Sơn', lineNumber: 1 }],
    });
    expect(einvoiceContentChanged(payload(), current)).toBe(false);
  });

  it.each([
    ['người mua', { buyerInfo: { buyerName: 'Bình', buyerTaxCode: '01' } }],
    ['dòng', { itemInfo: [{ lineNumber: 1, itemName: 'Gò', quantity: 1 }] }],
    ['tổng tiền', { summarizeInfo: { totalAmountWithTax: 216 } }],
  ])('đổi %s: true', (_n, change) => {
    expect(einvoiceContentChanged(payload(), payload(change))).toBe(true);
  });

  it('thiếu một bên: null', () => {
    expect(einvoiceContentChanged(null, payload())).toBeNull();
    expect(einvoiceContentChanged(payload(), null)).toBeNull();
  });
});
