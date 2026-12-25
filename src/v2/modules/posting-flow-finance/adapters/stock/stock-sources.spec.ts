import type { StockLedgerRow } from '../../helpers/stock-ledger-lines.helper';
import { toGoodsReceiptSource } from './goods-receipt-posting.adapter';
import { toServiceCaseSource } from './service-case-posting.adapter';
import { toStockIssueSource } from './stock-issue-posting.adapter';
import { toStockVoucherSource } from './stock-voucher-posting.adapters';

const header = {
  id: 'd1',
  document_no: 'CT-1',
  entry_date: '2026-12-21',
  partner_name: ' Khách A ',
  branch_id: 'pq',
};

const row = (patch: Partial<StockLedgerRow> = {}): StockLedgerRow => ({
  document_id: 'd1',
  item_code: 'PT-1',
  invoice_flag: 0,
  is_in: false,
  amount: '160000.00',
  inventory_account_id: null,
  revenue_account_id: null,
  cogs_account_id: null,
  group_inventory_account_id: '156',
  group_revenue_account_id: '511',
  group_cogs_account_id: '632',
  group_is_active: true,
  ...patch,
});

const issue = { ...header, case_code: 'GR-1', has_invoice: false };

describe('toStockIssueSource', () => {
  it('mua không hóa đơn, bán có hóa đơn: 632 cờ 1, 156 cờ 0', () => {
    const source = toStockIssueSource({ ...issue, has_invoice: true }, [
      row(),
    ])!;
    expect(source.lines).toEqual([
      { side: 'DEBIT', accountId: '632', amount: 160000, invoiceFlag: 1 },
      { side: 'CREDIT', accountId: '156', amount: 160000, invoiceFlag: 0 },
    ]);
    expect(source).toMatchObject({
      sourceType: 'STOCK_ISSUE',
      branchIds: ['pq'],
      subjectName: 'Khách A',
      total: 160000,
      warnings: [],
    });
    expect(source.description).toContain('GR-1');
  });

  it('xuất từ hai ngăn: vế hàng tồn tách theo ngăn, vế giá vốn gộp, không lệch số lẻ', () => {
    const source = toStockIssueSource(issue, [
      row({ amount: '0.10' }),
      row({ amount: '0.20', invoice_flag: 1 }),
    ])!;
    expect(source.total).toBe(0.3);
    expect(source.lines).toEqual([
      { side: 'DEBIT', accountId: '632', amount: 0.3, invoiceFlag: 0 },
      { side: 'CREDIT', accountId: '156', amount: 0.1, invoiceFlag: 0 },
      { side: 'CREDIT', accountId: '156', amount: 0.2, invoiceFlag: 1 },
    ]);
  });

  it('tài khoản ghi trên mã hàng thắng nhóm hàng', () => {
    const source = toStockIssueSource(issue, [
      row({ inventory_account_id: '1563' }),
    ])!;
    expect(source.lines![1].accountId).toBe('1563');
  });

  it('thiếu tài khoản hoặc nhóm ngừng dùng thì cảnh báo, hai vế vẫn cân', () => {
    const source = toStockIssueSource(issue, [
      row({ group_is_active: false }),
    ])!;
    expect(source.warnings).toEqual(['ITEM_ACCOUNT_MISSING']);
    expect(source.lines!.map((l) => [l.side, l.accountId, l.amount])).toEqual([
      ['DEBIT', null, 160000],
      ['CREDIT', null, 160000],
    ]);
  });

  it('phiếu không có giá trị thì không hạch toán', () => {
    expect(toStockIssueSource(issue, [row({ amount: 0 })])).toBeNull();
    expect(toStockIssueSource(issue, [])).toBeNull();
  });
});

describe('toGoodsReceiptSource', () => {
  it('chỉ hạch toán dòng không hóa đơn: Nợ 156 / Có 331, cờ 0', () => {
    const source = toGoodsReceiptSource(
      header,
      [
        row({ is_in: true, amount: 100 }),
        row({ is_in: true, amount: 900, invoice_flag: 1 }),
      ],
      '331',
    )!;
    expect(source.lines).toEqual([
      { side: 'DEBIT', accountId: '156', amount: 100, invoiceFlag: 0 },
      { side: 'CREDIT', accountId: '331', amount: 100, invoiceFlag: 0 },
    ]);
  });

  it('bật ghi treo: dòng có hóa đơn ghi Nợ 156 / Có 335 ở sổ có hóa đơn', () => {
    const rows = [
      row({ is_in: true, amount: 100 }),
      row({ is_in: true, amount: 900, invoice_flag: 1 }),
    ];
    const both = toGoodsReceiptSource(header, rows, '331', '335')!;
    expect(both.lines).toEqual([
      { side: 'DEBIT', accountId: '156', amount: 100, invoiceFlag: 0 },
      { side: 'CREDIT', accountId: '331', amount: 100, invoiceFlag: 0 },
      { side: 'DEBIT', accountId: '156', amount: 900, invoiceFlag: 1 },
      { side: 'CREDIT', accountId: '335', amount: 900, invoiceFlag: 1 },
    ]);
    const only = toGoodsReceiptSource(header, [rows[1]], '331', '335')!;
    expect(only.description).toContain('chờ hóa đơn');
  });

  it('mọi dòng có hóa đơn: không sinh bút toán, chờ hóa đơn mua', () => {
    expect(
      toGoodsReceiptSource(header, [row({ invoice_flag: 1 })], '331'),
    ).toBeNull();
  });
});

describe('toStockVoucherSource', () => {
  it('tăng thì Nợ hàng tồn, giảm thì Có hàng tồn; đối ứng để trống cho kế toán chọn', () => {
    const source = toStockVoucherSource(
      'STOCK_ADJUSTMENT',
      header,
      [row({ is_in: true, amount: 50 }), row({ amount: 20, invoice_flag: 1 })],
      'Điều chỉnh tồn kho',
    )!;
    expect(source.lines).toEqual([
      { side: 'DEBIT', accountId: '156', amount: 50, invoiceFlag: 0 },
      { side: 'CREDIT', accountId: null, amount: 50, invoiceFlag: 0 },
      { side: 'CREDIT', accountId: '156', amount: 20, invoiceFlag: 1 },
      { side: 'DEBIT', accountId: null, amount: 20, invoiceFlag: 1 },
    ]);
    expect(source.warnings).toEqual([]);
  });
});

describe('toServiceCaseSource', () => {
  it('hoàn thành không hóa đơn: toàn bộ phải thu vào 131 và doanh thu, cờ 0', () => {
    const source = toServiceCaseSource(
      { ...header, receivable: '500000.00' },
      '131',
      '5113',
    )!;
    expect(source.lines).toEqual([
      { side: 'DEBIT', accountId: '131', amount: 500000, invoiceFlag: 0 },
      { side: 'CREDIT', accountId: '5113', amount: 500000, invoiceFlag: 0 },
    ]);
    expect(source.vat).toBe(0);
  });

  it('phiếu chờ xuất hóa đơn: Nợ 131 / Có 3387 ở sổ có hóa đơn', () => {
    const source = toServiceCaseSource(
      { ...header, receivable: 540000, accrued: true },
      '131',
      '5113',
      '3387',
    )!;
    expect(source.lines).toEqual([
      { side: 'DEBIT', accountId: '131', amount: 540000, invoiceFlag: 1 },
      { side: 'CREDIT', accountId: '3387', amount: 540000, invoiceFlag: 1 },
    ]);
  });

  it('phiếu không có tiền phải thu thì không hạch toán', () => {
    expect(
      toServiceCaseSource({ ...header, receivable: 0 }, '131', '5113'),
    ).toBeNull();
  });
});
