import { TableColumnMap } from '@/common/utils/table-query';

/** Cột lọc và sắp xếp của bảng kê dòng hàng (whitelist); `l` là nguồn `invoiceLineSourceSql`. */
export const INVOICE_LINE_COLUMNS: TableColumnMap = {
  invoiceDate: { sql: 'l.invoice_date', type: 'date' },
  /** Cột Kỳ của bảng V2 (lọc trọn tháng), cùng ngày với `invoiceDate`. */
  periodDate: { sql: 'l.invoice_date', type: 'date' },
  invoiceNo: {
    sql: "NULLIF(concat_ws(':::', NULLIF(l.invoice_no, ''), NULLIF(l.serial_no, '')), '')",
    type: 'text',
  },
  partner: { sql: 'l.partner', type: 'text' },
  taxCode: { sql: 'l.partner_tax_code', type: 'text' },
  taxInvoiceStatus: { sql: 'l.tax_invoice_status', type: 'number' },
  /** `DISCOUNT` hoặc `GOODS` (mọi dòng còn lại), cho bộ lọc nhanh Hàng hóa / Chiết khấu. */
  lineGroup: {
    sql: "CASE WHEN l.line_kind = 'DISCOUNT' THEN 'DISCOUNT' ELSE 'GOODS' END",
    type: 'text',
  },
  itemCode: { sql: 'l.item_code', type: 'text' },
  description: { sql: 'l.description', type: 'text' },
  unit: { sql: 'l.unit', type: 'text' },
  quantity: { sql: 'l.quantity', type: 'number' },
  unitPrice: { sql: 'l.unit_price', type: 'number' },
  discountAmount: { sql: 'l.discount_amount', type: 'number' },
  preVatAmount: { sql: 'l.pre_vat_amount', type: 'number' },
  /** Phần trăm (8, 10), đúng số hiển thị. */
  vatRate: { sql: 'l.vat_percent', type: 'number' },
  vatAmount: { sql: 'l.vat_amount', type: 'number' },
  totalAmount: { sql: 'l.total_amount', type: 'number' },
};

const counted = (sql: string) => `CASE WHEN l.is_counted THEN ${sql} END`;

/** Cột có dòng tổng. Dòng của hóa đơn bị thay thế/hủy không được cộng. */
export const INVOICE_LINE_SUMMARY_COLUMNS: { key: string; sql: string }[] = [
  { key: 'quantity', sql: counted('l.quantity') },
  { key: 'discountAmount', sql: counted('l.discount_amount') },
  { key: 'preVatAmount', sql: counted('l.pre_vat_amount') },
  { key: 'vatAmount', sql: counted('l.vat_amount') },
  { key: 'totalAmount', sql: counted('l.total_amount') },
];

export const INVOICE_LINE_SEARCH_COLUMNS: string[] = [
  'l.invoice_no',
  'l.serial_no',
  'l.partner',
  'l.partner_tax_code',
  'l.item_code',
  'l.description',
];
