import { webData } from '../testing/reconciliation-finance-web.fixtures';
import {
  compactFinanceDraft,
  readFinanceDraft,
  rebaseFinanceDraft,
} from './reconciliation-finance-web-draft.rules';
import type { FinanceWebDraftRow } from './reconciliation-finance-web.types';

const link = (
  sourceId: string,
  invoiceId: string,
  amount: number,
): FinanceWebDraftRow => ({
  id: `link:${sourceId}:${invoiceId}`,
  kind: 'LINK',
  sourceId,
  invoiceId,
  amount,
});
const field = (
  sourceId: string,
  name: 'partnerId' | 'purpose' | 'branchIds' | 'note',
  value: string | null,
): FinanceWebDraftRow => ({
  id: `field:${sourceId}:${name}`,
  kind: 'FIELD',
  sourceId,
  field: name,
  value,
});
const invoiceField = (
  invoiceId: string,
  name: 'invoicePurpose' | 'invoiceNote',
  value: string | null,
): FinanceWebDraftRow => ({
  id: `field:${invoiceId}:${name}`,
  kind: 'INVOICE',
  invoiceId,
  field: name,
  value,
});
const PURPOSES = [
  { id: 'sale', isActive: true, accounts: [{ direction: 'OUT' }] },
  { id: 'buy', isActive: true, accounts: [{ direction: 'IN' }] },
  { id: 'old', isActive: false, accounts: [] },
] as never[];
const messages = (...draft: FinanceWebDraftRow[]) =>
  readFinanceDraft(webData(), draft).errors.map((e) => e.message);

describe('nháp đối soát sao kê và hóa đơn', () => {
  it('một khoản tiền cho hai hóa đơn thành hai dòng gửi đi', () => {
    const read = readFinanceDraft(webData(), [
      link('s1', 'i1', 3e6),
      { id: 'memo:s1', kind: 'MEMO', text: 'riêng' },
      link('s1', 'i2', 2e6),
    ]);
    expect(read.errors).toEqual([]);
    expect(read.uploaded.map((r) => [r.rowNumber, r.linkId, r.amount])).toEqual(
      [
        [1, 'i1', 3e6],
        [3, 'i2', 2e6],
      ],
    );
    expect(read.draftKeys).toEqual({ 1: 'link:s1:i1', 3: 'link:s1:i2' });
    expect(read.snapshot).toHaveLength(1);
  });

  it('chặn cặp của phiếu garage, hóa đơn sai chiều, chứng từ lạ', () => {
    expect(messages(link('s2', 'i3', 0))[0]).toContain('GR-1');
    expect(messages(link('s3', 'i1', 1))[0]).toContain('chiều');
    expect(messages(link('s1', 'x', 1))[0]).toContain('Hóa đơn không có');
    expect(messages(link('x', 'i1', 1))[0]).toContain('Dòng tiền không có');
  });

  it('chặn đối tác, chi nhánh ngoài danh sách và mục đích sai chiều; xóa trắng thì được', () => {
    expect(messages(field('s1', 'partnerId', 'x'))).toHaveLength(1);
    expect(messages(field('s1', 'branchIds', 'b1,x'))).toHaveLength(1);
    expect(messages(field('s1', 'purpose', 'SUPPLIER_PAYMENT'))).toHaveLength(
      1,
    );
    expect(messages(field('s1', 'purpose', null))).toEqual([]);
    expect(messages(field('s1', 'purpose', 'CUSTOMER_PAYMENT'))).toEqual([]);
  });

  it('mục đích hóa đơn: tiền thu ứng với hóa đơn bán; chặn mục sai chiều, đã ngừng, hóa đơn lạ', () => {
    const errors = (id: string, value: string | null) =>
      readFinanceDraft(
        webData(),
        [invoiceField(id, 'invoicePurpose', value)],
        PURPOSES,
      ).errors;
    expect(errors('i1', 'sale')).toEqual([]);
    expect(errors('i1', null)).toEqual([]);
    expect(errors('i1', 'buy')).toHaveLength(1);
    expect(errors('i1', 'old')).toHaveLength(1);
    expect(errors('x', 'sale')).toHaveLength(1);
  });

  it('hai ô của một hóa đơn gửi đi cùng ảnh chụp của hóa đơn đó', () => {
    const read = readFinanceDraft(
      webData(),
      [
        invoiceField('i1', 'invoicePurpose', 'sale'),
        invoiceField('i1', 'invoiceNote', 'a'),
      ],
      PURPOSES,
    );
    expect(read.uploaded.map((r) => r.fields)).toEqual([
      { invoicePurpose: 'sale' },
      { invoiceNote: 'a' },
    ]);
    expect(read.snapshot[0]).toMatchObject({
      entityId: 'i1',
      fields: { invoicePurpose: null, invoiceNote: null },
    });
  });

  it('lấy số liệu mới: ô hóa đơn trùng thì bỏ, khác thì báo', () => {
    const next = webData();
    next.invoices[0] = { ...next.invoices[0], purposeId: 'buy' };
    const same = invoiceField('i1', 'invoicePurpose', 'buy');
    const other = invoiceField('i1', 'invoicePurpose', 'sale');
    expect(rebaseFinanceDraft(next, [same], webData())).toEqual({
      draft: [],
      moved: [],
    });
    expect(rebaseFinanceDraft(next, [other], webData())).toEqual({
      draft: [other],
      moved: [other.id],
    });
  });

  it('rút gọn: bỏ ghi chú riêng trống, khóa tính lại từ nội dung', () => {
    expect(
      compactFinanceDraft([
        { id: 'm', kind: 'MEMO', text: '  ' },
        { ...link('s1', 'i1', 1), id: 'giả' },
        field('s1', 'note', '  '),
      ]),
    ).toEqual([
      { ...link('s1', 'i1', 1), note: null },
      field('s1', 'note', null),
    ]);
  });

  it('lấy số liệu mới: bỏ ô hệ thống đã có đúng giá trị', () => {
    const pair = {
      sourceId: 's1',
      invoiceId: 'i1',
      amount: 3e6,
      note: null,
      garage: null,
    };
    const next = webData({ pairs: [pair] });
    expect(
      rebaseFinanceDraft(next, [link('s1', 'i1', 3e6)], webData()),
    ).toEqual({ draft: [], moved: [] });
  });

  it('lấy số liệu mới: ô hệ thống đã đổi khác thì giữ và báo; ô hết chỗ thì bỏ và báo', () => {
    const pair = {
      sourceId: 's1',
      invoiceId: 'i1',
      amount: 1e6,
      note: null,
      garage: null,
    };
    const next = webData({ pairs: [pair] });
    const kept = rebaseFinanceDraft(next, [link('s1', 'i1', 3e6)], webData());
    expect(kept).toEqual({
      draft: [link('s1', 'i1', 3e6)],
      moved: ['link:s1:i1'],
    });
    next.sources = [];
    const lost = rebaseFinanceDraft(
      next,
      [link('s1', 'i1', 3e6), field('s1', 'note', 'a')],
      webData(),
    );
    expect(lost.draft).toEqual([]);
    expect(lost.moved).toHaveLength(2);
  });
});
