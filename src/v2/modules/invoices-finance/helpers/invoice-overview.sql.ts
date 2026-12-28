import { countedTaxStatusSql } from '@/v2/core/data/invoices/helpers/invoice-tax-status.helper';

/**
 * Phạm vi chung của tổng quan: hóa đơn chưa xóa, bỏ hóa đơn bị thay thế/hủy như dòng tổng danh sách.
 * `$1` từ ngày, `$2` đến ngày, `$3` chi nhánh (null: toàn công ty).
 */
const SCOPE = `
  FROM finance_invoices i
 WHERE i.is_deleted = false
   AND ${countedTaxStatusSql('i.tax_invoice_status')}
   AND i.invoice_date BETWEEN $1::date AND $2::date
   AND ($3::uuid IS NULL OR $3::uuid = ANY(i.branch_ids))`;

const SUMS = `
  COUNT(*)::int AS "count",
  COALESCE(SUM(i.pre_vat_amount), 0)::float8 AS "preVat",
  COALESCE(SUM(i.vat_amount), 0)::float8 AS "vat",
  COALESCE(SUM(i.total_amount), 0)::float8 AS "total"`;

export const INVOICE_OVERVIEW_TOTALS_SQL = `
  SELECT i.direction, ${SUMS} ${SCOPE} GROUP BY i.direction`;

export const INVOICE_OVERVIEW_MONTHS_SQL = `
  SELECT to_char(i.invoice_date, 'YYYY-MM') AS month, i.direction, ${SUMS}
  ${SCOPE} GROUP BY 1, 2`;

/**
 * Đối tác lớn nhất của từng chiều (bán ra: người mua, mua vào: người bán), gộp theo MST,
 * không có MST thì theo tên. `$4` số đối tác mỗi chiều.
 */
export const INVOICE_OVERVIEW_PARTNERS_SQL = `
  WITH src AS (
    SELECT i.direction, i.pre_vat_amount, i.invoice_date,
      NULLIF(btrim(CASE WHEN i.direction = 'OUT' THEN i.buyer_tax_code ELSE i.seller_tax_code END), '') AS tax_code,
      NULLIF(btrim(CASE WHEN i.direction = 'OUT'
        THEN COALESCE(NULLIF(i.buyer_name, ''), i.buyer_personal_name)
        ELSE i.seller_name END), '') AS name
    ${SCOPE}
  ), grouped AS (
    SELECT direction, tax_code AS "taxCode",
      (array_agg(name ORDER BY invoice_date DESC) FILTER (WHERE name IS NOT NULL))[1] AS name,
      COUNT(*)::int AS "count",
      COALESCE(SUM(pre_vat_amount), 0)::float8 AS amount
    FROM src
    GROUP BY direction, tax_code, CASE WHEN tax_code IS NULL THEN lower(name) END
  )
  SELECT direction, "taxCode", name, "count", amount FROM (
    SELECT g.*, row_number() OVER (
      PARTITION BY direction ORDER BY amount DESC, "taxCode", name) AS rank
    FROM grouped g
  ) ranked
  WHERE rank <= $4::int AND amount > 0
  ORDER BY direction, rank`;
