import { ObjectLiteral, SelectQueryBuilder } from 'typeorm';

import type {
  TableColumnMap,
  TableDateRange,
  TableFilterPayload,
  TableSummaryColumn,
} from '@/common/utils/table-query';

/** Một mặt hàng sau khi gom. Số kiểu numeric driver trả về dạng chuỗi. */
export interface InvoiceLineItemRow {
  id: string;
  item_code: string | null;
  description: string | null;
  unit: string | null;
  quantity: string | null;
  average_unit_price: string | null;
  pre_vat_amount: string;
  vat_amount: string;
  total_amount: string;
  line_count: string;
  last_invoice_date_text: string | null;
}

const trimmed = (sql: string) => `TRIM(COALESCE(${sql}, ''))`;
const GROUP_KEYS = ['l.item_code', 'l.description', 'l.unit'].map(
  (sql) => `LOWER(${trimmed(sql)})`,
);
const display = (sql: string) => `MIN(NULLIF(${trimmed(sql)}, ''))`;

/**
 * Gom dòng hàng (`l`, nguồn `invoiceLineSourceSql`) theo mã, tên và ĐVT, không phân biệt hoa thường.
 * Chỉ lấy hóa đơn còn hiệu lực nên tổng bằng dòng tổng của bảng theo dòng.
 */
export function groupInvoiceLines(
  lines: SelectQueryBuilder<ObjectLiteral>,
): SelectQueryBuilder<ObjectLiteral> {
  const grouped = lines
    .clone()
    .select(`MD5(JSONB_BUILD_ARRAY(${GROUP_KEYS.join(', ')})::text)`, 'id')
    .addSelect(display('l.item_code'), 'item_code')
    .addSelect(display('l.description'), 'description')
    .addSelect(display('l.unit'), 'unit')
    .addSelect('SUM(l.quantity)', 'quantity')
    .addSelect(
      'ROUND(SUM(l.quantity * l.unit_price) / NULLIF(SUM(l.quantity), 0), 4)',
      'average_unit_price',
    )
    .addSelect('SUM(l.pre_vat_amount)', 'pre_vat_amount')
    .addSelect('SUM(l.vat_amount)', 'vat_amount')
    .addSelect('SUM(l.total_amount)', 'total_amount')
    .addSelect('COUNT(*)', 'line_count')
    .addSelect('MAX(l.invoice_date)', 'last_invoice_date')
    .addSelect(
      "TO_CHAR(MAX(l.invoice_date), 'YYYY-MM-DD')",
      'last_invoice_date_text',
    )
    .andWhere('l.is_counted')
    .groupBy(GROUP_KEYS.join(', '));

  return lines
    .createQueryBuilder()
    .select('g.*')
    .from(`(${grouped.getQuery()})`, 'g')
    .setParameters(grouped.getParameters());
}

/** Cột lọc và sắp xếp của bảng theo mặt hàng (whitelist). */
export const INVOICE_LINE_ITEM_COLUMNS: TableColumnMap = {
  itemCode: { sql: 'g.item_code', type: 'text' },
  description: { sql: 'g.description', type: 'text' },
  unit: { sql: 'g.unit', type: 'text' },
  quantity: { sql: 'g.quantity', type: 'number' },
  averageUnitPrice: { sql: 'g.average_unit_price', type: 'number' },
  preVatAmount: { sql: 'g.pre_vat_amount', type: 'number' },
  vatAmount: { sql: 'g.vat_amount', type: 'number' },
  totalAmount: { sql: 'g.total_amount', type: 'number' },
  lineCount: { sql: 'g.line_count', type: 'number' },
  /** Ngày hóa đơn gần nhất. Khoảng ngày lọc trước khi gom, xem `takeInvoiceDateRange`. */
  invoiceDate: { sql: 'g.last_invoice_date', type: 'date' },
  periodDate: { sql: 'g.last_invoice_date', type: 'date' },
};

export const INVOICE_LINE_ITEM_SUMMARY_COLUMNS: TableSummaryColumn[] = [
  { key: 'quantity', sql: 'g.quantity' },
  { key: 'preVatAmount', sql: 'g.pre_vat_amount' },
  { key: 'vatAmount', sql: 'g.vat_amount' },
  { key: 'totalAmount', sql: 'g.total_amount' },
  { key: 'lineCount', sql: 'g.line_count' },
];

export const INVOICE_LINE_ITEM_SEARCH_COLUMNS = [
  'g.item_code',
  'g.description',
];

/** Đầu muộn nhất và cuối sớm nhất (`yyyy-MM-dd` so được theo chữ); bỏ qua đầu để trống. */
const intersectRanges = (ranges: (TableDateRange | undefined)[]) => {
  const froms = ranges.flatMap((range) => range?.from || []).sort();
  const tos = ranges.flatMap((range) => range?.to || []).sort();
  return {
    ...(froms.length ? { from: froms[froms.length - 1] } : {}),
    ...(tos.length ? { to: tos[0] } : {}),
  };
};

/**
 * Tách khoảng ngày hóa đơn và Kỳ khỏi bộ lọc cột để áp lên từng dòng trước khi gom.
 * Lọc sau khi gom chỉ xét ngày gần nhất nên mất mặt hàng còn mua tiếp sau khoảng đó.
 * Có cả hai điều kiện thì lấy phần giao, như các bảng khác.
 */
export function takeInvoiceDateRange(filters: TableFilterPayload): {
  payload: TableFilterPayload;
  range: TableDateRange;
} {
  const { invoiceDate, periodDate, ...dateRanges } = filters.dateRanges ?? {};
  return {
    payload: { ...filters, dateRanges },
    range: intersectRanges([invoiceDate, periodDate]),
  };
}
