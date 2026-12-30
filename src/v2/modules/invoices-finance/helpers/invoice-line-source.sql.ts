import { countedTaxStatusSql } from '@/v2/core/data/invoices/helpers/invoice-tax-status.helper';
import { DISCOUNT_TEXT_PATTERN } from './discount-line.helper';

export interface InvoiceLineScope {
  direction?: string;
  partnerTaxCode?: string;
}

/** Cột của nguồn dòng hàng (`l.*`), tên theo SQL. Số kiểu numeric driver trả về dạng chuỗi. */
export interface InvoiceLineRow {
  id: string;
  invoice_id: string;
  line_no: number | null;
  invoice_subcategory: string;
  invoice_no: string | null;
  serial_no: string | null;
  invoice_date_text: string | null;
  direction: string;
  /** Bán ra là người mua, mua vào là người bán. */
  partner: string | null;
  partner_tax_code: string | null;
  branch_ids: string[] | null;
  tax_invoice_status: number | null;
  is_counted: boolean;
  item_code: string | null;
  description: string | null;
  unit: string | null;
  quantity: string | null;
  unit_price: string | null;
  discount_amount: string;
  pre_vat_amount: string;
  vat_rate: string | null;
  vat_amount: string;
  total_amount: string;
  line_kind: string | null;
  vat_rate_label: string | null;
  unit_price_computed: boolean;
  vat_amount_computed: boolean;
  total_amount_computed: boolean;
}

/** Cùng quy tắc với `partner`, `taxCode` của `INVOICE_TABLE_COLUMNS`: khách cá nhân chỉ có tên người mua. */
const PARTNER_NAME_SQL = `CASE WHEN e.direction = 'OUT'
      THEN COALESCE(NULLIF(TRIM(e.buyer_name), ''), e.buyer_personal_name) ELSE e.seller_name END`;
const PARTNER_TAX_CODE_SQL =
  "CASE WHEN e.direction = 'OUT' THEN e.buyer_tax_code ELSE e.seller_tax_code END";

const LINE_KINDS = "('GOODS', 'PROMOTION', 'DISCOUNT', 'NOTE', 'TRANSPORT')";

/** Làm tròn nửa lên như `Math.round`, để số âm cũng ra cùng kết quả với hàm thuần. */
const roundSql = (sql: string, digits: 0 | 2): string =>
  digits === 0 ? `FLOOR(${sql} + 0.5)` : `(FLOOR((${sql}) * 100 + 0.5) / 100)`;

const computedSql = (field: string): string =>
  `(r.extra_data->'computedFields') @> '"${field}"'`;

/** Dòng đang lưu kèm thông tin hóa đơn. Chưa có `computedFields` là chưa biết nguồn số liệu. */
const rawLinesSql = (scope: InvoiceLineScope): string => `
  SELECT i.id, i.invoice_id, i.line_no, i.invoice_subcategory, i.item_code, i.description, i.unit, i.extra_data,
    i.quantity, i.unit_price, i.vat_rate,
    COALESCE(i.pre_vat_amount, 0) AS pre_vat, COALESCE(i.vat_amount, 0) AS vat,
    COALESCE(i.discount_amount, 0) AS discount, COALESCE(i.total_amount, 0) AS total,
    e.invoice_no, e.serial_no, e.invoice_date, e.direction, e.tax_invoice_status, e.branch_ids,
    ${PARTNER_NAME_SQL} AS partner, ${PARTNER_TAX_CODE_SQL} AS partner_tax_code,
    COALESCE(e.pre_vat_amount, 0) AS invoice_pre_vat,
    ${countedTaxStatusSql('e.tax_invoice_status')} AS is_counted,
    COALESCE(jsonb_typeof(i.extra_data->'computedFields') = 'array', false) AS has_origin
  FROM finance_invoice_items i
  JOIN finance_invoices e ON e.id = i.invoice_id
  WHERE e.is_deleted = false
    ${scope.direction ? 'AND e.direction = :lineDirection' : ''}
    ${scope.partnerTaxCode ? 'AND (e.seller_tax_code = :linePtc OR e.buyer_tax_code = :linePtc)' : ''}`;

/**
 * Dòng hàng với đúng số hiển thị trên màn hình, để lọc, sắp xếp và cộng tổng ngay trong SQL.
 * Cùng quy tắc với `resolveInvoiceLineAmounts` (số còn thiếu) và `inferDiscountLineIds`
 * (dòng chiết khấu cũ). Sửa một bên phải sửa bên kia.
 * So khớp diễn giải tốn gấp nhiều lần phép cộng, nên chỉ chạy ở hóa đơn có tổng dòng lệch.
 */
export function invoiceLineSourceSql(scope: InvoiceLineScope): string {
  const tolerance = 'GREATEST(2, s.line_count / 2.0)';
  const matches = (sum: string) =>
    `ABS(${sum} - s.invoice_pre_vat) <= ${tolerance}`;

  return `(
WITH raw AS (${rawLinesSql(scope)}
), based AS (
  SELECT r.*,
    CASE WHEN r.has_origin AND r.extra_data->>'lineKind' IN ${LINE_KINDS}
      THEN r.extra_data->>'lineKind' END AS stored_kind,
    CASE WHEN r.vat_rate > 1 THEN r.vat_rate / 100
      WHEN r.vat_rate > 0 THEN r.vat_rate ELSE 0 END AS rate,
    CASE WHEN r.discount <> 0 AND r.quantity <> 0 AND r.unit_price <> 0
      AND ABS(r.quantity * r.unit_price - r.pre_vat) <= 2
      THEN r.pre_vat - r.discount ELSE r.pre_vat END AS net,
    (NOT r.has_origin AND COALESCE(r.unit_price, 0) = 0
      AND COALESCE(r.quantity, 0) <> 0 AND r.pre_vat <> 0) AS price_missing
  FROM raw r
), priced AS (
  SELECT r.*,
    CASE WHEN r.price_missing THEN ${roundSql('(r.net + r.discount) / r.quantity', 2)}
      ELSE r.unit_price END AS price_out,
    CASE WHEN NOT r.has_origin AND r.vat = 0 THEN ${roundSql('r.net * r.rate', 0)}
      ELSE r.vat END AS vat_out
  FROM based r
), summed AS (
  SELECT r.*,
    CASE WHEN NOT r.has_origin AND r.total = 0 THEN ${roundSql('r.net + r.vat_out', 2)}
      ELSE r.total END AS total_out,
    COUNT(*) OVER w AS line_count,
    SUM(CASE WHEN r.stored_kind = 'DISCOUNT' THEN -ABS(r.pre_vat) ELSE r.pre_vat END) OVER w AS line_sum
  FROM priced r
  WINDOW w AS (PARTITION BY r.invoice_id)
), compared AS (
  SELECT s.*, ${matches('s.line_sum')} AS sum_matches FROM summed s
), candidates AS (
  SELECT s.*,
    CASE WHEN s.sum_matches OR s.stored_kind IS NOT NULL OR s.pre_vat <= 0 THEN false
      ELSE COALESCE(s.description, '') ~* '${DISCOUNT_TEXT_PATTERN}' END AS is_candidate
  FROM compared s
), totaled AS (
  SELECT s.*,
    SUM(CASE WHEN s.is_candidate THEN s.pre_vat ELSE 0 END) OVER (PARTITION BY s.invoice_id) AS candidate_sum
  FROM candidates s
), judged AS (
  SELECT s.*,
    (NOT s.sum_matches AND ${matches('(s.line_sum - 2 * s.candidate_sum)')}) AS flips
  FROM totaled s
), kinded AS (
  SELECT s.*,
    CASE WHEN s.flips AND s.is_candidate THEN 'DISCOUNT' ELSE s.stored_kind END AS line_kind
  FROM judged s
)
SELECT r.id, r.invoice_id, r.line_no, r.invoice_subcategory, r.invoice_no, r.serial_no, r.invoice_date,
  TO_CHAR(r.invoice_date, 'YYYY-MM-DD') AS invoice_date_text,
  r.direction, r.partner, r.partner_tax_code, r.branch_ids, r.tax_invoice_status, r.is_counted,
  r.item_code, r.description, r.unit, r.quantity, r.vat_rate, r.line_kind,
  CASE WHEN r.has_origin THEN r.extra_data->>'vatRateLabel' END AS vat_rate_label,
  CAST(r.price_out AS numeric(18,4)) AS unit_price,
  CAST(r.discount AS numeric(18,2)) AS discount_amount,
  CAST(CASE WHEN r.line_kind = 'DISCOUNT' THEN -ABS(r.pre_vat) ELSE r.pre_vat END AS numeric(18,2)) AS pre_vat_amount,
  CAST(CASE WHEN r.vat_rate IS NOT NULL THEN r.rate * 100 END AS numeric(9,2)) AS vat_percent,
  CAST(CASE WHEN r.line_kind = 'DISCOUNT' THEN -ABS(r.vat_out) ELSE r.vat_out END AS numeric(18,2)) AS vat_amount,
  CAST(CASE WHEN r.line_kind = 'DISCOUNT' THEN -ABS(r.total_out) ELSE r.total_out END AS numeric(18,2)) AS total_amount,
  CASE WHEN r.has_origin THEN ${computedSql('unitPrice')} ELSE r.price_missing END AS unit_price_computed,
  CASE WHEN r.has_origin THEN ${computedSql('vatAmount')} ELSE r.vat = 0 AND r.vat_out <> 0 END AS vat_amount_computed,
  CASE WHEN r.has_origin THEN ${computedSql('totalAmount')} ELSE r.total = 0 AND r.total_out <> 0 END AS total_amount_computed,
  (r.is_counted AND NOT r.sum_matches AND NOT r.flips) AS invoice_unmatched
FROM kinded r
)`;
}

export const invoiceLineSourceParams = (
  scope: InvoiceLineScope,
): Record<string, string> => ({
  ...(scope.direction ? { lineDirection: scope.direction } : {}),
  ...(scope.partnerTaxCode ? { linePtc: scope.partnerTaxCode } : {}),
});
