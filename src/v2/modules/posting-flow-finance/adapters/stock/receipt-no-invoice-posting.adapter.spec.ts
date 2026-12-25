import {
  type ReceiptNoInvoiceRow,
  toReceiptNoInvoiceSource,
} from './receipt-no-invoice-posting.adapter';

const row = (issued = 0): ReceiptNoInvoiceRow => ({
  id: 'n1',
  document_no: 'PN-1',
  entry_date: '2026-12-25',
  receipt_day: '2026-12-25',
  partner_name: 'NCC',
  partner_id: 'p1',
  branch_id: 'b1',
  amount: '500000',
  issued_amount: String(issued),
  inventory_account_id: '156',
  revenue_account_id: null,
  cogs_account_id: '632',
  group_inventory_account_id: null,
  group_revenue_account_id: null,
  group_cogs_account_id: null,
  group_is_active: null,
});
const accounts = { payableId: '331', accrualId: '335', bookTransferId: '1388' };
const linesOf = (issued: number, accrualId: string | null = '335') =>
  toReceiptNoInvoiceSource(row(issued), { ...accounts, accrualId })!.lines!.map(
    (l) => `${l.side} ${l.accountId} ${l.amount} Y${l.invoiceFlag}`,
  );

describe('toReceiptNoInvoiceSource', () => {
  it('hàng còn trong kho: 335 sổ có hóa đơn sang 331 sổ không hóa đơn', () => {
    expect(linesOf(0).sort()).toEqual([
      'CREDIT 156 500000 Y1',
      'CREDIT 331 500000 Y0',
      'DEBIT 156 500000 Y0',
      'DEBIT 335 500000 Y1',
    ]);
    expect(toReceiptNoInvoiceSource(row(), accounts)!.warnings).toEqual([]);
  });

  it('phần đã xuất cân qua TK chuyển giữa sổ, từng sổ tự cân', () => {
    const lines = linesOf(200000);
    expect(lines).toContain('CREDIT 1388 200000 Y1');
    expect(lines).toContain('DEBIT 1388 200000 Y0');
    expect(lines).toContain('CREDIT 156 300000 Y1');
    expect(lines).toContain('DEBIT 156 300000 Y0');
    const source = toReceiptNoInvoiceSource(row(200000), accounts)!;
    for (const flag of [0, 1]) {
      const net = source
        .lines!.filter((l) => l.invoiceFlag === flag)
        .reduce((s, l) => s + (l.side === 'DEBIT' ? l.amount : -l.amount), 0);
      expect(net).toBe(0);
    }
  });

  it('phiếu nhập trước ngày bật: không đảo 335, chỉ bù hàng đã xuất ở sổ có hóa đơn', () => {
    expect(linesOf(0, null)).toEqual([
      'DEBIT 156 500000 Y0',
      'CREDIT 331 500000 Y0',
    ]);
    const lines = linesOf(200000, null);
    expect(lines).toContain('DEBIT 156 200000 Y1');
    expect(lines).toContain('CREDIT 1388 200000 Y1');
    expect(lines.some((l) => l.includes('335'))).toBe(false);
  });
});
