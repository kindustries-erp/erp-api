import {
  lineInvoiceStatus,
  receiptInvoiceStatus,
} from './receipt-invoice-status';

const line = (
  matchedQty = 0,
  noInvoiceQty = 0,
  hasInvoice: boolean | null = true,
) => lineInvoiceStatus({ qty: 10, hasInvoice, matchedQty, noInvoiceQty });

describe('lineInvoiceStatus', () => {
  it('chờ tới khi đủ số lượng', () => {
    expect(line()).toBe('PENDING');
    expect(line(6)).toBe('PENDING');
    expect(line(10)).toBe('INVOICED');
  });

  it('chốt không hóa đơn: cả dòng, hoặc phần còn lại sau khi đã khớp một phần', () => {
    expect(line(0, 10)).toBe('NO_INVOICE');
    expect(line(6, 4)).toBe('INVOICED');
  });

  it('phiếu cũ khai Không giữ nguyên, được hóa đơn thay thế bù đủ thì đã có hóa đơn', () => {
    expect(line(0, 0, false)).toBe('NO_INVOICE');
    expect(line(4, 0, false)).toBe('NO_INVOICE');
    expect(line(10, 0, false)).toBe('INVOICED');
    expect(line(0, 0, null)).toBe('PENDING');
  });
});

describe('receiptInvoiceStatus', () => {
  it('còn dòng chờ thì cả phiếu chờ', () => {
    expect(receiptInvoiceStatus(['INVOICED', 'PENDING'])).toBe('PENDING');
    expect(receiptInvoiceStatus(['INVOICED', 'NO_INVOICE'])).toBe('INVOICED');
    expect(receiptInvoiceStatus(['NO_INVOICE'])).toBe('NO_INVOICE');
    expect(receiptInvoiceStatus([])).toBeNull();
  });
});
