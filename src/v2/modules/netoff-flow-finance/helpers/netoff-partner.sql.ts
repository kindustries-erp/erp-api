import {
  buildInvoicePartnerSqlParts,
  KHONG_MST,
  type InvoicePartnerDirection,
} from '@/common/utils/invoice-partner-key.util';

import {
  INVOICE_DEBT_LIST_JOIN,
  INVOICE_INFO,
  INVOICE_REMAINING,
  NOT_PENDING_ADJUSTMENT,
} from './netoff-flow.sql';
import { pairNettedSql } from './netoff-ledger.sql';

/** $1 id đối tác. */
export const PARTNER_SQL = `
SELECT id, name, nullif(trim(tax_code), '') AS tax_code
  FROM business_partners_management
 WHERE id = $1::uuid AND is_deleted = false`;

/** Số hóa đơn mở tối đa trả cho màn hình; tổng và số lượng vẫn tính trên toàn bộ. */
export const MAX_OPEN_INVOICES = 200;

/**
 * Hóa đơn còn phải cấn của một đối tác, cũ nhất trước, mọi chi nhánh. Khớp như trang công nợ:
 * theo MST, không có MST thì theo tên. `netted_with_source` là HĐ đã cấn với dòng tiền này.
 * $1 MST (hoặc tên nếu không có MST), $2 id dòng tiền.
 */
export function buildPartnerOpenInvoicesSql(
  direction: InvoicePartnerDirection,
  byTaxCode: boolean,
): string {
  return `
SELECT i.id,${INVOICE_INFO},
       ${pairNettedSql('$2::uuid', 'i.id')} AS netted_with_source,
       sum(${INVOICE_REMAINING}) OVER ()::float8 AS open_total,
       count(*) OVER ()::int AS open_count
  FROM finance_invoices i
  ${INVOICE_DEBT_LIST_JOIN}
  JOIN finance_invoices inv ON inv.id = i.id
 WHERE i.is_deleted = false
   AND i.direction = '${direction}'
   AND ${INVOICE_REMAINING} > 0
   AND ${NOT_PENDING_ADJUSTMENT}
   AND ${partnerMatch(direction, byTaxCode)}
 ORDER BY i.invoice_date, i.id
 LIMIT ${MAX_OPEN_INVOICES}`;
}

/** Biểu thức khớp hóa đơn với đối tác ($1 MST, hoặc tên nếu đối tác không có MST). */
function partnerMatch(
  direction: InvoicePartnerDirection,
  byTaxCode: boolean,
): string {
  const { taxCodeExpr, nameExpr } = buildInvoicePartnerSqlParts(direction);
  return byTaxCode
    ? `${taxCodeExpr} = $1::text`
    : `${taxCodeExpr} = '${KHONG_MST}' AND ${nameExpr} = $1::text`;
}

/**
 * Hóa đơn đã cấn với dòng tiền này nhưng thuộc đối tượng khác (kể cả HĐ đã trả đủ),
 * để màn hình cảnh báo. Cùng tham số với truy vấn hóa đơn mở.
 */
export const buildOtherPartnerNettedSql = (
  direction: InvoicePartnerDirection,
  byTaxCode: boolean,
) => `
SELECT DISTINCT concat_ws('-', nullif(i.serial_no, ''), i.invoice_no) AS other_code
  FROM finance_netoff_allocations n
  JOIN finance_invoices i ON i.id = n.target_id
  JOIN finance_invoices inv ON inv.id = i.id
 WHERE n.source_type = 'CASHFLOW' AND n.target_type = 'INVOICE'
   AND n.reversed_at IS NULL AND n.reversal_of_id IS NULL
   AND n.source_id = $2::uuid
   AND (${partnerMatch(direction, byTaxCode)}) IS NOT TRUE
 ORDER BY 1`;

/** Tiền đã gắn đối tác theo MST nhưng chưa cấn hóa đơn. $1 MST. */
export const buildPartnerUnallocatedSql = (unallocatedByTaxSql: string) => `
SELECT coalesce(sum(u.unallocated), 0)::float8 AS unallocated
  FROM (${unallocatedByTaxSql}) u
 WHERE u.tax_code = $1::text`;

/**
 * Mọi phân bổ của một dòng tiền, kể cả đã đảo (không liệt kê riêng dòng đảo), mới nhất trước.
 * $1 id dòng tiền.
 */
export const SOURCE_HISTORY_SQL = `
SELECT al.id, al.target_id, al.amount::float8 AS amount, al.origin, al.created_at,
       al.reversed_at, al.reverse_reason,
       concat_ws('-', nullif(i.serial_no, ''), i.invoice_no) AS code,
       coalesce(nullif(trim(creator.full_name), ''), creator.email) AS created_by_name,
       coalesce(nullif(trim(reverser.full_name), ''), reverser.email) AS reversed_by_name,
       batch.file_name AS batch_file_name
  FROM finance_netoff_allocations al
  LEFT JOIN finance_invoices i ON i.id = al.target_id
  LEFT JOIN finance_netoff_allocations undo ON undo.reversal_of_id = al.id
  LEFT JOIN users_management creator ON creator.id::text = al.actor_id::text
  LEFT JOIN users_management reverser ON reverser.id::text = undo.actor_id::text
  LEFT JOIN reconciliation_batches_finance batch ON batch.id = al.batch_id
 WHERE al.source_type = 'CASHFLOW' AND al.source_id = $1::uuid
   AND al.reversal_of_id IS NULL
 ORDER BY al.created_at DESC, al.id
 LIMIT 200`;
