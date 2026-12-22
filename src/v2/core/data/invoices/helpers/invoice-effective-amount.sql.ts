import { countedTaxStatusSql } from './invoice-tax-status.helper';

/**
 * Công nợ được theo dõi trên hóa đơn gốc:
 *   sau điều chỉnh = tổng hóa đơn gốc + tổng có dấu của các hóa đơn điều chỉnh đã ghép;
 *   còn lại = sau điều chỉnh − đã thu/chi.
 * Hóa đơn điều chỉnh đã ghép và hóa đơn hết hiệu lực có giá trị 0. Mọi nơi cần "còn lại" của hóa đơn dùng file
 * này, không đọc thẳng `finance_invoice_adjustments`.
 */

/**
 * Các lần ghép còn hiệu lực: chưa bỏ ghép và cả hai hóa đơn đều còn tính. Hóa đơn gốc bị thay thế, hủy hoặc
 * xóa thì lần ghép hết tác dụng, hóa đơn điều chỉnh trở về trạng thái chưa ghép.
 */
export const ACTIVE_ADJUSTMENT_LINKS_SQL = `(
  SELECT l.id AS link_id, l.original_invoice_id, l.adjusting_invoice_id,
         COALESCE(j.total_amount, 0) AS amount
    FROM finance_invoice_adjustments l
    JOIN finance_invoices j ON j.id = l.adjusting_invoice_id
     AND j.is_deleted = false AND ${countedTaxStatusSql('j.tax_invoice_status')}
    JOIN finance_invoices o ON o.id = l.original_invoice_id
     AND o.is_deleted = false AND ${countedTaxStatusSql('o.tax_invoice_status')}
   WHERE l.is_deleted = false)`;

const ACTIVE_CASH = `c.source_type = 'CASHFLOW' AND c.target_type = 'INVOICE'
     AND c.reversed_at IS NULL AND c.reversal_of_id IS NULL`;

/**
 * Một dòng cho mỗi hóa đơn có điều chỉnh hoặc đã thu/chi: `adjustment_amount`, `adjustment_count`,
 * `cash_amount` (tiền cấn vào hóa đơn điều chỉnh trước khi ghép được tính cho hóa đơn gốc), `linked_count`
 * (> 0: chính hóa đơn này là hóa đơn điều chỉnh đã ghép). Dùng để JOIN cả bảng.
 */
export const INVOICE_DEBT_AGG_SQL = `(
  SELECT invoice_id, SUM(adjustment) AS adjustment_amount, SUM(adjustments)::int AS adjustment_count,
         SUM(cash) AS cash_amount, SUM(linked)::int AS linked_count
    FROM (
      SELECT k.original_invoice_id AS invoice_id, k.amount AS adjustment, 1 AS adjustments,
             0::numeric AS cash, 0 AS linked
        FROM ${ACTIVE_ADJUSTMENT_LINKS_SQL} k
      UNION ALL
      SELECT k.adjusting_invoice_id, 0, 0, 0, 1 FROM ${ACTIVE_ADJUSTMENT_LINKS_SQL} k
      UNION ALL
      SELECT COALESCE(k.original_invoice_id, c.target_id), 0, 0, c.amount, 0
        FROM finance_netoff_allocations c
        LEFT JOIN ${ACTIVE_ADJUSTMENT_LINKS_SQL} k ON k.adjusting_invoice_id = c.target_id
       WHERE ${ACTIVE_CASH}
    ) parts
   GROUP BY invoice_id)`;

/**
 * Cùng các cột với `INVOICE_DEBT_AGG_SQL` nhưng cho một hóa đơn, dùng sau `LEFT JOIN LATERAL`.
 * Thêm `linked_cash`: phần tiền nằm trên các hóa đơn điều chỉnh đã ghép, và `original_invoice_id`.
 * `ref` là cột id hóa đơn trong code (vd. `i.id`), không lấy từ input.
 */
export const invoiceDebtLateralSql = (ref: string): string => `(
  SELECT COALESCE(adj.amount, 0) AS adjustment_amount, COALESCE(adj.links, 0)::int AS adjustment_count,
         COALESCE(own.cash, 0) + COALESCE(adj.cash, 0) AS cash_amount,
         COALESCE(adj.cash, 0) AS linked_cash,
         CASE WHEN up.original_invoice_id IS NULL THEN 0 ELSE 1 END AS linked_count,
         up.original_invoice_id
    FROM (SELECT 1) one
    LEFT JOIN LATERAL (
      SELECT SUM(k.amount) AS amount, COUNT(*) AS links,
             SUM((SELECT SUM(c.amount) FROM finance_netoff_allocations c
                   WHERE ${ACTIVE_CASH} AND c.target_id = k.adjusting_invoice_id)) AS cash
        FROM ${ACTIVE_ADJUSTMENT_LINKS_SQL} k WHERE k.original_invoice_id = ${ref}
    ) adj ON true
    LEFT JOIN LATERAL (
      SELECT SUM(c.amount) AS cash FROM finance_netoff_allocations c
       WHERE ${ACTIVE_CASH} AND c.target_id = ${ref}
    ) own ON true
    LEFT JOIN LATERAL (
      SELECT k.original_invoice_id FROM ${ACTIVE_ADJUSTMENT_LINKS_SQL} k
       WHERE k.adjusting_invoice_id = ${ref} LIMIT 1
    ) up ON true)`;

export interface InvoiceAmountRefs {
  /** Cột tổng tiền và trạng thái hóa đơn, vd. `i.total_amount`. */
  total: string;
  status: string;
  /** Alias của bảng gộp, vd. `debt`. */
  debt: string;
}

/** Các biểu thức số tiền của một hóa đơn đã JOIN bảng gộp. */
export function invoiceAmountSql({ total, status, debt }: InvoiceAmountRefs) {
  const raw = `COALESCE(${total}, 0)`;
  const linked = `COALESCE(${debt}.linked_count, 0) > 0`;
  const adjustment = `COALESCE(${debt}.adjustment_amount, 0)`;
  const paid = `CASE WHEN ${linked} THEN 0 ELSE COALESCE(${debt}.cash_amount, 0) END`;
  const effective = `CASE WHEN ${linked} OR NOT (${countedTaxStatusSql(status)}) THEN 0
    ELSE ${raw} + ${adjustment} END`;
  const open = `(${effective}) - (${paid})`;
  return {
    linked,
    adjustment,
    paid: `(${paid})`,
    effective: `(${effective})`,
    /** Hóa đơn giảm chưa ghép giữ số âm; các hóa đơn khác thu dư không thành nợ âm. */
    remaining: `(CASE WHEN ${raw} < 0 THEN LEAST(0, ${open}) ELSE GREATEST(0, ${open}) END)`,
    overpaid: `(CASE WHEN ${raw} < 0 THEN 0 ELSE GREATEST(0, -(${open})) END)`,
  };
}

/** Số hóa đơn bỏ số 0 đứng đầu cụm số cuối, cùng quy tắc với `normalizeInvoiceNo`. */
export const normalizedInvoiceNoSql = (column: string): string =>
  `regexp_replace(trim(${column}), '(^|[^0-9])0+([0-9]+)([^0-9]*)$', '\\1\\2\\3')`;

/** Ký hiệu bỏ số mẫu đứng đầu: `1C26TAA` và `C26TAA` là một. */
export const serialKeySql = (column: string): string =>
  `regexp_replace(upper(trim(COALESCE(${column}, ''))), '^[0-9]([CK][0-9]{2})', '\\1')`;

/**
 * Điều kiện boolean: hóa đơn gốc mà `alias` nhắc tới có trong hệ thống và còn hiệu lực. Không nêu số hóa đơn
 * gốc thì là false.
 */
export const relatedOriginalExistsSql = (alias: string): string =>
  `EXISTS (SELECT 1 FROM finance_invoices ro
            WHERE ${alias}.related_invoice_no IS NOT NULL
              AND ro.is_deleted = false AND ro.id <> ${alias}.id
              AND ${countedTaxStatusSql('ro.tax_invoice_status')}
              AND ro.direction = ${alias}.direction
              AND ro.seller_tax_code IS NOT DISTINCT FROM ${alias}.seller_tax_code
              AND ro.invoice_no_normalized = ${normalizedInvoiceNoSql(`${alias}.related_invoice_no`)}
              AND (COALESCE(${alias}.related_serial_no, '') = ''
                   OR ${serialKeySql('ro.serial_no')} = ${serialKeySql(`${alias}.related_serial_no`)}))`;
