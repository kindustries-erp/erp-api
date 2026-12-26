import type { PostingRule, PostingSource } from '@/v2/core/flows/posting';
import { buildPosting } from '@/v2/core/flows/posting/engines/posting.engine';
import {
  type AssetReceiptRow,
  toAssetReceiptSource,
} from '../adapters/stock/asset-receipt-posting.adapter';
import { withAssetOrder } from './asset-order-invoice';

const accounts = {
  fixedAssetId: '211',
  toolId: '242',
  payableId: '331',
  accrualId: '335',
};
const receipt = (over: Partial<AssetReceiptRow> = {}): AssetReceiptRow => ({
  id: 'a1',
  document_no: 'DMH-1',
  entry_date: '2027-01-05',
  partner_name: 'NCC A',
  partner_id: 'ncc-a',
  branch_id: 'pq',
  amount: '48000000.00',
  asset_class: 'FIXED_ASSET',
  invoice_status: 'PENDING',
  ...over,
});
const invoice: PostingSource = {
  sourceType: 'INVOICE',
  sourceId: 'i1',
  scope: 'INVOICE',
  direction: 'IN',
  classificationCode: null,
  total: 52_800_000,
  preVat: 48_000_000,
  vat: 4_800_000,
  moneyAccountId: null,
  settlements: [],
  date: '2027-01-10',
  documentDate: '2027-01-10',
  description: 'HD1',
  subjectName: 'NCC A',
  partnerId: 'ncc-a',
  reference: 'HD1',
  branchIds: [],
  invoiceFlag: 1,
};
const order = {
  invoice_id: 'i1',
  branch_id: 'pq',
  partner_id: 'ncc-a',
  order_amount: '48000000',
  asset_amount: '48000000',
};
const rule: PostingRule = {
  id: 'r',
  direction: 'IN',
  classificationCode: '*',
  lines: [
    {
      side: 'DEBIT',
      accountSource: 'FIXED',
      accountId: '153',
      amountBase: 'PRE_VAT',
    },
    {
      side: 'DEBIT',
      accountSource: 'FIXED',
      accountId: '1331',
      amountBase: 'VAT',
    },
    {
      side: 'CREDIT',
      accountSource: 'FIXED',
      accountId: '331',
      amountBase: 'TOTAL',
    },
  ],
};
const defaults = {
  tempPurchaseId: 'T3',
  tempSaleId: 'T2',
  tempCashId: 'T1',
  receivableId: '131',
  payableId: '331',
  tempAccountIds: ['T1', 'T2', 'T3'],
};
const net = (sources: PostingSource[]) => {
  const sums: Record<string, number> = {};
  for (const source of sources) {
    for (const l of buildPosting(source, [rule], defaults).lines) {
      sums[l.accountId] = (sums[l.accountId] ?? 0) + l.debit - l.credit;
    }
  }
  return sums;
};

describe('toAssetReceiptSource', () => {
  it('TSCĐ chờ hóa đơn: Nợ 211 / Có 335 ở sổ có hóa đơn', () => {
    expect(toAssetReceiptSource(receipt(), accounts)?.lines).toEqual([
      { side: 'DEBIT', accountId: '211', amount: 48_000_000, invoiceFlag: 1 },
      { side: 'CREDIT', accountId: '335', amount: 48_000_000, invoiceFlag: 1 },
    ]);
  });

  it('CCDC không có hóa đơn: Nợ 242 / Có 331 ở sổ không hóa đơn', () => {
    const source = toAssetReceiptSource(
      receipt({ asset_class: 'TOOL', invoice_status: 'NONE' }),
      accounts,
    );
    expect(source?.lines).toEqual([
      { side: 'DEBIT', accountId: '242', amount: 48_000_000, invoiceFlag: 0 },
      { side: 'CREDIT', accountId: '331', amount: 48_000_000, invoiceFlag: 0 },
    ]);
    expect(source).toMatchObject({ branchIds: ['pq'], date: '2027-01-05' });
  });
});

describe('withAssetOrder', () => {
  it('nhận hàng và hóa đơn cộng lại: 335 về 0, tài sản một lần, không ghi 153', () => {
    const received = toAssetReceiptSource(receipt(), accounts)!;
    const billed = withAssetOrder(invoice, order, '335');
    // Phần hóa đơn không phụ thuộc đã nhận hay chưa nên hai thứ tự cho cùng kết quả.
    for (const sources of [
      [received, billed],
      [billed, received],
    ]) {
      const sums = net(sources);
      expect(sums['335']).toBe(0);
      expect(sums['153'] ?? 0).toBe(0);
      expect(sums).toMatchObject({
        '211': 48_000_000,
        '1331': 4_800_000,
        '331': -52_800_000,
      });
    }
    expect(billed.branchIds).toEqual(['pq']);
    expect(billed.warnings).toBeUndefined();
  });

  it('hóa đơn lệch giá đơn mua thì cảnh báo và không ghi quá tiền hóa đơn', () => {
    const billed = withAssetOrder(
      { ...invoice, preVat: 40_000_000 },
      order,
      '335',
    );
    expect(billed.warnings).toEqual(['ASSET_PRICE_DIFF']);
    expect(billed.itemLines).toEqual([
      { accountId: '335', amount: 40_000_000 },
    ]);
  });

  it('đối tượng hóa đơn khác nhà cung cấp của đơn: chuyển số treo sang đối tượng hóa đơn', () => {
    const billed = withAssetOrder(
      { ...invoice, partnerId: 'ncc-b' },
      order,
      '335',
    );
    expect(billed.extraLines).toMatchObject([
      { side: 'DEBIT', accountId: '335', partnerId: 'ncc-a' },
      { side: 'CREDIT', accountId: '335' },
    ]);
  });

  it('hóa đơn không gắn đơn tài sản thì giữ nguyên', () => {
    expect(withAssetOrder(invoice, undefined, '335')).toBe(invoice);
    expect(withAssetOrder(invoice, { ...order, asset_amount: 0 }, '335')).toBe(
      invoice,
    );
  });
});
