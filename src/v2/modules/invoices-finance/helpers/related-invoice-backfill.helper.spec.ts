import {
  FILL_RELATED_SQL,
  type MissingRelatedRow,
  planRelatedFills,
} from './related-invoice-backfill.helper';

const row = (over: Partial<MissingRelatedRow>): MissingRelatedRow => ({
  id: 'a',
  direction: 'OUT',
  invoice_no: '1840',
  serial_no: 'C26TGA',
  tax_invoice_status: 3,
  description: null,
  lines: [],
  ...over,
});
const note = (no: string) =>
  `Hóa đơn điều chỉnh giảm 527.214 cho hóa đơn điện tử mẫu 1, ký hiệu C26TGA, số ${no} lập ngày 30/09/2026`;

describe('planRelatedFills', () => {
  it('lấy số và ký hiệu từ dòng hàng; không đọc được thì bỏ qua', () => {
    expect(
      planRelatedFills([
        row({ lines: ['Công tháo lắp', note('1827')] }),
        row({ id: 'b', lines: ['Thay thế má phanh số 12'] }),
      ]),
    ).toEqual([
      {
        id: 'a',
        invoiceNo: '1840',
        relatedInvoiceNo: '1827',
        relatedSerialNo: 'C26TGA',
      },
    ]);
  });

  it('không trỏ về chính nó, và chỉ điền ô còn trống', () => {
    expect(planRelatedFills([row({ lines: [note('1840')] })])).toEqual([]);
    expect(FILL_RELATED_SQL).toContain("coalesce(related_invoice_no, '') = ''");
  });
});
