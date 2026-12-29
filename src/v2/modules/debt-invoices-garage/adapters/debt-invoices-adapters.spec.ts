import type { NetoffInvoiceRow } from '@/v2/modules/netoff-flow-finance/adapters/invoice-netoff-target.adapter';

import { type LockedDebtRow, toDebtTarget } from './garage-debt-target.adapter';
import { toInvoiceSource } from './invoice-source.adapter';

const invoice = (over: Partial<NetoffInvoiceRow> = {}): NetoffInvoiceRow => ({
  id: 'i1',
  code: 'C26-1',
  cash_direction: 'IN',
  total_amount: '10000000',
  tax_invoice_status: 1,
  is_deleted: false,
  adjustment_amount: 0,
  linked_cash: 0,
  original_code: null,
  original_found: false,
  ...over,
});
const debt = (over: Partial<LockedDebtRow> = {}): LockedDebtRow => ({
  id: 'd1',
  direction: 'RECEIVABLE',
  partyType: 'INSURER',
  partyKey: '',
  partyLabel: 'BH X',
  originalAmount: 500,
  active: true,
  ...over,
});

describe('toInvoiceSource', () => {
  it('sức chứa cộng hóa đơn điều chỉnh, không trừ tiền đã thu qua sao kê', () => {
    expect(
      toInvoiceSource(
        invoice({ adjustment_amount: '-1000000.5', linked_cash: 400 }),
      ),
    ).toEqual({
      id: 'i1',
      code: 'C26-1',
      direction: 'IN',
      amount: 8_999_999.5,
      blockedReason: null,
    });
  });

  it.each([
    [{ is_deleted: true }, 'đã xóa'],
    [{ tax_invoice_status: 4 }, 'thay thế'],
    [{ tax_invoice_status: 6 }, 'hủy'],
    [{ total_amount: -5 }, 'điều chỉnh'],
  ])('chặn hóa đơn không dùng được %j', (over, text) => {
    expect(toInvoiceSource(invoice(over)).blockedReason).toContain(text);
  });
});

describe('toDebtTarget', () => {
  it('khoản thu nhận tiền vào, khoản chi nhận tiền ra', () => {
    expect(toDebtTarget(debt())).toEqual({
      id: 'd1',
      code: 'Bảo hiểm BH X',
      direction: 'IN',
      payable: 500,
      blockedReason: null,
    });
    expect(
      toDebtTarget(
        debt({ direction: 'PAYABLE', partyType: 'SUPPLIER', partyKey: 'A' }),
      ),
    ).toMatchObject({ direction: 'OUT', blockedReason: null });
  });

  it('chặn vật tư kho và khoản hết hiệu lực', () => {
    const stock = debt({ direction: 'PAYABLE', partyType: 'SUPPLIER' });
    expect(toDebtTarget(stock).blockedReason).toContain('đơn mua');
    expect(toDebtTarget(debt({ active: false })).blockedReason).toBeTruthy();
  });
});
