import type { InvoiceLineRow } from './invoice-line-source.sql';
import { toInvoiceLineListItem } from './invoice-line.mapper';

const row = (over: Partial<InvoiceLineRow> = {}): InvoiceLineRow => ({
  id: 'l1',
  invoice_id: 'i1',
  line_no: 2,
  invoice_subcategory: 'NORMAL',
  invoice_no: '1474',
  serial_no: 'C26TAA',
  invoice_date_text: '2026-01-31',
  direction: 'OUT',
  partner: 'Nguyễn Văn A',
  partner_tax_code: null,
  branch_ids: null,
  tax_invoice_status: 1,
  is_counted: true,
  item_code: null,
  description: 'Lốp xe',
  unit: 'Cái',
  quantity: '2.0000',
  unit_price: '500.0000',
  discount_amount: '0.00',
  pre_vat_amount: '1000.00',
  vat_rate: '0.0800',
  vat_amount: '80.00',
  total_amount: '1080.00',
  line_kind: null,
  vat_rate_label: null,
  unit_price_computed: false,
  vat_amount_computed: true,
  total_amount_computed: true,
  ...over,
});

describe('toInvoiceLineListItem', () => {
  it('đổi số từ chuỗi, ghi trường tự tính và thông tin hóa đơn', () => {
    expect(toInvoiceLineListItem(row())).toMatchObject({
      invoiceId: 'i1',
      invoiceNo: '1474',
      invoiceDate: '2026-01-31',
      isCounted: true,
      quantity: 2,
      unitPrice: 500,
      preVatAmount: 1000,
      vatRate: 0.08,
      vatAmount: 80,
      totalAmount: 1080,
      computedFields: ['vatAmount', 'totalAmount'],
    });
  });

  it('giữ số âm của dòng chiết khấu, ô trống không thành 0', () => {
    const item = toInvoiceLineListItem(
      row({
        line_kind: 'DISCOUNT',
        pre_vat_amount: '-100.00',
        quantity: null,
        unit_price: null,
        vat_rate: null,
      }),
    );
    expect(item).toMatchObject({ lineKind: 'DISCOUNT', preVatAmount: -100 });
    expect(item.quantity).toBeUndefined();
    expect(item.unitPrice).toBeUndefined();
    expect(item.vatRate).toBeUndefined();
  });

  it('trả đối tác và chi nhánh, bỏ chi nhánh đã xóa', () => {
    const branch = { id: 'b1', code: 'PQ', name: 'Phổ Quang' };
    expect(
      toInvoiceLineListItem(
        row({ branch_ids: ['b1', 'b2'] }),
        new Map([['b1', branch]]),
      ),
    ).toMatchObject({
      partner: 'Nguyễn Văn A',
      taxCode: undefined,
      branchIds: ['b1', 'b2'],
      branches: [branch],
    });
    expect(toInvoiceLineListItem(row())).toMatchObject({
      branchIds: [],
      branches: [],
    });
  });
});
