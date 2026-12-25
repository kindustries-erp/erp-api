import {
  invoiceOffsetParts,
  type InvoiceOffsetRow,
} from './invoice-offset.mapper';
import {
  toInvoiceSource,
  type InvoiceSourceRow,
} from './posting-source.mapper';

const accounts = {
  inventory_account_id: null,
  revenue_account_id: null,
  cogs_account_id: null,
  group_inventory_account_id: '1561',
  group_revenue_account_id: null,
  group_cogs_account_id: null,
  group_is_active: true,
};

const offset = (over: Partial<InvoiceOffsetRow> = {}): InvoiceOffsetRow => ({
  invoice_id: 'i1',
  link_id: 'l1',
  branch_id: 'b1',
  amount: '300.00',
  invoice_amount: '300.00',
  partner_id: 'ncc-a',
  ...accounts,
  ...over,
});

const invoice: InvoiceSourceRow = {
  id: 'i1',
  direction: 'IN',
  invoice_no: '12',
  serial_no: 'C26T',
  invoice_date: '2026-12-01',
  description: null,
  seller_name: 'NCC A',
  buyer_name: 'Công ty',
  partner_id: 'ncc-a',
  total_amount: '550.00',
  pre_vat_amount: '500.00',
  vat_amount: '50.00',
  branch_ids: [],
  branch_id: null,
  category_code: null,
};

const brief = (parts: ReturnType<typeof invoiceOffsetParts>) =>
  parts.extraLines.map((l) => [
    l.side,
    l.accountId,
    l.amount,
    l.invoiceFlag,
    l.partnerId ?? null,
  ]);

describe('invoiceOffsetParts', () => {
  it('không có phần bù thì không sinh dòng nào', () => {
    const parts = invoiceOffsetParts('12-C26T', 'ncc-a');
    expect(parts.extraLines).toEqual([]);
    expect(parts.warnings).toEqual([]);
  });

  it('cùng nhà cung cấp, cùng tiền: đảo hàng tồn kho và 331 ở sổ không hóa đơn', () => {
    const parts = invoiceOffsetParts('12-C26T', 'ncc-a', {
      rows: [offset()],
      payableId: '331',
    });
    expect(brief(parts)).toEqual([
      ['CREDIT', '1561', 300, 0, null],
      ['DEBIT', '331', 300, 0, null],
    ]);
    expect(parts.excessByLink.size).toBe(0);
    expect(parts.warnings).toEqual([]);
    expect(parts.branchIds).toEqual(['b1']);
  });

  it('hàng đã xuất một phần: phần đó ghi Có hàng tồn ở sổ có hóa đơn, 331 vẫn đảo đủ ở sổ không hóa đơn', () => {
    const parts = invoiceOffsetParts('12-C26T', 'ncc-a', {
      rows: [offset({ issued_amount: '200.00' })],
      payableId: '331',
    });
    expect(brief(parts)).toEqual([
      ['CREDIT', '1561', 100, 0, null],
      ['CREDIT', '1561', 200, 1, null],
      ['DEBIT', '331', 300, 0, null],
    ]);
    expect(parts.warnings).toEqual(['OFFSET_ISSUED']);
  });

  it('đơn mua của phiếu nhập đã có phiếu chi: cảnh báo để kế toán chuyển công nợ đã trả', () => {
    const parts = invoiceOffsetParts('12-C26T', 'ncc-a', {
      rows: [offset({ paid: true })],
      payableId: '331',
    });
    expect(parts.warnings).toEqual(['OFFSET_RECEIPT_PAID']);
    expect(brief(parts)).toHaveLength(2);
  });

  it('có phần đã xuất mới cần TK chuyển giữa sổ để cân hai sổ', () => {
    const context = { payableId: '331', bookTransferId: '1388' };
    expect(
      invoiceOffsetParts('12-C26T', 'ncc-a', { ...context, rows: [offset()] })
        .bookTransferAccountId,
    ).toBeNull();
    expect(
      invoiceOffsetParts('12-C26T', 'ncc-a', {
        ...context,
        rows: [offset({ issued_amount: '100' })],
      }).bookTransferAccountId,
    ).toBe('1388');
  });

  it('hàng đã xuất hết: không còn dòng hàng tồn ở sổ không hóa đơn', () => {
    const parts = invoiceOffsetParts('12-C26T', 'ncc-a', {
      rows: [offset({ issued_amount: '300.00' })],
      payableId: '331',
    });
    expect(brief(parts)).toEqual([
      ['CREDIT', '1561', 300, 1, null],
      ['DEBIT', '331', 300, 0, null],
    ]);
  });

  it('hóa đơn cao hơn phiếu nhập: phần chênh trả về tài khoản của quy tắc hóa đơn', () => {
    const parts = invoiceOffsetParts('12-C26T', 'ncc-a', {
      rows: [offset({ invoice_amount: '350.00' })],
      payableId: '331',
    });
    expect(parts.excessByLink.get('l1')).toBe(50);
    expect(parts.warnings).toEqual([]);
  });

  it('hóa đơn thấp hơn phiếu nhập: cảnh báo để kế toán xử lý phần chênh', () => {
    const parts = invoiceOffsetParts('12-C26T', 'ncc-a', {
      rows: [offset({ invoice_amount: '250.00' })],
      payableId: '331',
    });
    expect(parts.excessByLink.size).toBe(0);
    expect(parts.warnings).toEqual(['OFFSET_BELOW_RECEIPT']);
  });

  it('khác nhà cung cấp: 331 sổ không hóa đơn đảo trên NCC của phiếu nhập, kèm cảnh báo', () => {
    const parts = invoiceOffsetParts('12-C26T', 'ncc-a', {
      rows: [offset(), offset({ link_id: 'l2', partner_id: 'ncc-b' })],
      payableId: '331',
    });
    expect(brief(parts)).toEqual([
      ['CREDIT', '1561', 300, 0, null],
      ['CREDIT', '1561', 300, 0, null],
      ['DEBIT', '331', 300, 0, null],
      ['DEBIT', '331', 300, 0, 'ncc-b'],
    ]);
    expect(parts.warnings).toEqual(['OFFSET_SUPPLIER_MISMATCH']);
  });

  it('hóa đơn chưa xác định đối tượng: vẫn ghi NCC phiếu nhập trên dòng, không cảnh báo', () => {
    const parts = invoiceOffsetParts('12-C26T', null, {
      rows: [offset()],
      payableId: '331',
    });
    expect(brief(parts)[1]).toEqual(['DEBIT', '331', 300, 0, 'ncc-a']);
    expect(parts.warnings).toEqual([]);
  });
});

describe('toInvoiceSource với dòng bù phiếu nhập', () => {
  const item = (amount: string, linkId: string) => ({
    invoice_id: 'i1',
    link_id: linkId,
    amount,
    ...accounts,
  });

  it('vế có hóa đơn ghi hàng tồn kho theo giá trị phiếu nhập, phần chênh theo quy tắc', () => {
    const source = toInvoiceSource(
      invoice,
      [item('350.00', 'l1'), item('150.00', 'l2')],
      'b1',
      undefined,
      { rows: [offset({ invoice_amount: '350.00' })], payableId: '331' },
    );
    expect(source.itemLines).toEqual([
      { accountId: '1561', amount: 300 },
      { accountId: '1561', amount: 150 },
    ]);
    expect(source.extraLines?.map((l) => [l.side, l.amount])).toEqual([
      ['CREDIT', 300],
      ['DEBIT', 300],
    ]);
    expect(source.invoiceFlag).toBe(1);
    expect(source.warnings).toBeUndefined();
  });

  it('hóa đơn bán ra không nhận phần bù', () => {
    const source = toInvoiceSource(
      { ...invoice, direction: 'OUT' },
      [item('350.00', 'l1')],
      'b1',
      undefined,
      { rows: [offset()], payableId: '331' },
    );
    expect(source.extraLines).toBeUndefined();
  });

  it('phiếu nhập khác chi nhánh với hóa đơn thì cảnh báo lệch chi nhánh', () => {
    const source = toInvoiceSource(
      { ...invoice, branch_ids: ['b9'] },
      [item('300.00', 'l1')],
      'b9',
      undefined,
      { rows: [offset({ partner_id: 'ncc-b' })], payableId: '331' },
    );
    expect(source.warnings).toEqual([
      'BRANCH_MISMATCH',
      'OFFSET_SUPPLIER_MISMATCH',
    ]);
  });
});
