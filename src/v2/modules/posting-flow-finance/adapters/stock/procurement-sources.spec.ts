import { toGarageOrderPaymentSource } from './garage-order-payment-posting.adapter';
import {
  type AcceptanceLineRow,
  toAcceptanceSource,
} from './procurement-acceptance-posting.adapter';

const header = {
  id: 'a1',
  document_no: 'PO-1',
  entry_date: '2026-12-23',
  partner_name: ' NCC A ',
  branch_id: 'pq',
};

const line = (patch: Partial<AcceptanceLineRow> = {}): AcceptanceLineRow => ({
  acceptance_id: 'a1',
  amount: '1000000.00',
  inventory_account_id: null,
  revenue_account_id: null,
  cogs_account_id: '6422',
  group_inventory_account_id: null,
  group_revenue_account_id: null,
  group_cogs_account_id: null,
  group_is_active: null,
  ...patch,
});

describe('toAcceptanceSource', () => {
  it('nhận hàng dùng ngay: Nợ chi phí của mã hàng / Có 331, cờ 0, theo chi nhánh đơn mua', () => {
    const source = toAcceptanceSource(header, [line()], '331')!;
    expect(source.lines).toEqual([
      { side: 'DEBIT', accountId: '6422', amount: 1000000, invoiceFlag: 0 },
      { side: 'CREDIT', accountId: '331', amount: 1000000, invoiceFlag: 0 },
    ]);
    expect(source).toMatchObject({
      sourceType: 'PURCHASE_ACCEPTANCE',
      scope: 'STOCK',
      sourceId: 'a1',
      branchIds: ['pq'],
      subjectName: 'NCC A',
      reference: 'PO-1',
      date: '2026-12-23',
      warnings: [],
    });
  });

  it('mã hàng chưa có tài khoản chi phí: vế Nợ để tài khoản tạm và cảnh báo, hai vế vẫn cân', () => {
    const source = toAcceptanceSource(
      header,
      [line({ cogs_account_id: null })],
      '331',
    )!;
    expect(source.warnings).toEqual(['ITEM_ACCOUNT_MISSING']);
    expect(source.lines?.[0]).toMatchObject({ side: 'DEBIT', accountId: null });
    expect(source.total).toBe(1000000);
  });

  it('không có giá trị (đơn giá 0) thì không hạch toán', () => {
    expect(
      toAcceptanceSource(header, [line({ amount: '0' })], '331'),
    ).toBeNull();
    expect(toAcceptanceSource(header, [], '331')).toBeNull();
  });
});

describe('toGarageOrderPaymentSource', () => {
  const payment = {
    ...header,
    id: 'v1',
    document_no: 'PC-1',
    amount: '400000',
  };

  it('chi tiền mặt: Nợ 331 / Có quỹ tiền mặt', () => {
    const source = toGarageOrderPaymentSource(
      { ...payment, payment_method: 'Tiền mặt' },
      '331',
      '1111',
    )!;
    expect(source.lines).toEqual([
      { side: 'DEBIT', accountId: '331', amount: 400000, invoiceFlag: 0 },
      { side: 'CREDIT', accountId: '1111', amount: 400000, invoiceFlag: 0 },
    ]);
    expect(source).toMatchObject({
      sourceType: 'GARAGE_PAYMENT',
      direction: 'OUT',
      sourceId: 'v1',
      warnings: [],
    });
  });

  it('chuyển khoản hoặc thiếu tài khoản quỹ: vế Có để kế toán chọn, không coi là lỗi mã hàng', () => {
    for (const [method, cashId] of [
      ['Chuyển khoản', '1111'],
      ['Tiền mặt', null],
    ] as const) {
      const source = toGarageOrderPaymentSource(
        { ...payment, payment_method: method },
        '331',
        cashId,
      )!;
      expect(source.lines?.[1]).toMatchObject({
        side: 'CREDIT',
        accountId: null,
        amount: 400000,
      });
      expect(source.warnings).toEqual([]);
    }
  });
});
