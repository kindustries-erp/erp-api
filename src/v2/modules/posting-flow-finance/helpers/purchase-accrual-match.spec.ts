import {
  type AccrualInvoiceItem,
  type MatchedReceiptRow,
  purchaseAccrualParts,
} from './pending-invoice-accrual';

const item = (over: Partial<AccrualInvoiceItem> = {}): AccrualInvoiceItem => ({
  linkId: 'k1',
  itemCode: 'PT-1',
  qty: 10,
  amount: 500000,
  inventoryAccountId: '156',
  cogsAccountId: '632',
  offsetAmount: 0,
  offsetExcess: 0,
  ...over,
});
const match = (over: Partial<MatchedReceiptRow> = {}): MatchedReceiptRow => ({
  invoice_id: 'i1',
  link_id: 'k1',
  branch_id: 'b1',
  qty: '10',
  amount: '500000',
  before_start: false,
  partner_id: 'p1',
  ...over,
});
const run = (
  items: AccrualInvoiceItem[],
  matches: MatchedReceiptRow[],
  invoicePartnerId = 'p1',
) =>
  purchaseAccrualParts(items, {
    accountId: '335',
    receipts: [],
    matches,
    invoicePartnerId,
  });

describe('purchaseAccrualParts: phần đã khớp phiếu nhập', () => {
  it('đúng giá: tất toán 335 đúng giá trị phiếu nhập, không cảnh báo', () => {
    expect(run([item()], [match()])).toEqual({
      itemLines: [{ accountId: '335', amount: 500000 }],
      extraLines: [],
      warnings: [],
      branchIds: ['b1'],
    });
  });

  it('hóa đơn cao hơn: chênh lệch vào giá vốn, 335 vẫn đúng 500.000', () => {
    const parts = run([item({ amount: 520000 })], [match()]);
    expect(parts.itemLines).toEqual([
      { accountId: '335', amount: 500000 },
      { accountId: '632', amount: 20000 },
    ]);
    expect(parts.warnings).toEqual(['ACCRUAL_PRICE_DIFF']);
  });

  it('hóa đơn thấp hơn: ghi thêm Nợ 335 / Có giá vốn phần thiếu', () => {
    const parts = run([item({ amount: 480000 })], [match()]);
    expect(parts.itemLines).toEqual([{ accountId: '335', amount: 480000 }]);
    expect(parts.extraLines).toEqual([
      expect.objectContaining({
        side: 'DEBIT',
        accountId: '335',
        amount: 20000,
      }),
      expect.objectContaining({
        side: 'CREDIT',
        accountId: '632',
        amount: 20000,
      }),
    ]);
  });

  it('khớp một phần: phần còn lại vẫn chờ ở 335 theo tiền hóa đơn, tổng bằng tiền hàng', () => {
    const parts = run(
      [item({ amount: 520000 })],
      [match({ qty: 6, amount: 300000 })],
    );
    expect(parts.itemLines).toEqual([
      { accountId: '335', amount: 300000 },
      { accountId: '632', amount: 12000 },
      { accountId: '335', amount: 208000 },
    ]);
    expect(parts.itemLines.reduce((s, l) => s + l.amount, 0)).toBe(520000);
  });

  it('một dòng hóa đơn chia cho hai phiếu; phiếu trước ngày bật vào hàng tồn', () => {
    const parts = run(
      [item()],
      [
        match({ qty: 4, amount: 200000 }),
        match({ qty: 6, amount: 300000, before_start: true, branch_id: 'b2' }),
      ],
    );
    expect(parts.itemLines).toEqual([
      { accountId: '335', amount: 200000 },
      { accountId: '156', amount: 300000 },
    ]);
    expect(parts.branchIds).toEqual(['b1', 'b2']);
  });

  it('phiếu treo trên đối tượng khác: chuyển số treo sang đối tượng của hóa đơn', () => {
    const { extraLines } = run([item()], [match({ partner_id: 'p2' })]);
    expect(extraLines).toEqual([
      expect.objectContaining({
        side: 'DEBIT',
        accountId: '335',
        amount: 500000,
        partnerId: 'p2',
      }),
      expect.not.objectContaining({ partnerId: expect.anything() }),
    ]);
  });
});
