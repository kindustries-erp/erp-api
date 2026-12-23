import {
  INVOICE_DEBT_AGG_SQL,
  invoiceAmountSql,
  invoiceDebtLateralSql,
  relatedOriginalExistsSql,
} from '@/v2/core/data/invoices/helpers/invoice-effective-amount.sql';
import { invoiceSearchCondition } from '@/v2/core/data/invoices/helpers/invoice-search.sql';
import { TAX_INVOICE_STATUS } from '@/v2/core/data/invoices/helpers/invoice-tax-status.helper';

import { pairNettedSql } from './netoff-ledger.sql';

/** Dòng tiền V2 theo id, khóa `FOR UPDATE` theo thứ tự id. $1 uuid[]. */
export const LOCK_NETOFF_SOURCES_SQL = `
SELECT v.id, v.voucher_code, v.status, v.is_deleted,
       CASE v.voucher_type WHEN 'RECEIPT' THEN 'IN' ELSE 'OUT' END AS direction,
       coalesce(v.amount, 0)::float8 AS amount,
       v.description, v.correspondent_name, v.correspondent_account
  FROM cashflow_vouchers_management v
 WHERE v.id = ANY($1::uuid[])
 ORDER BY v.id
   FOR UPDATE OF v`;

/** Khóa hóa đơn đích theo thứ tự id. Số liệu đọc sau bằng `NETOFF_INVOICES_SQL`. $1 uuid[]. */
export const LOCK_NETOFF_INVOICES_SQL = `
SELECT i.id FROM finance_invoices i
 WHERE i.id = ANY($1::uuid[])
 ORDER BY i.id
   FOR UPDATE`;

/**
 * Công nợ của hóa đơn `i`, alias `debt`. Bản LATERAL cho truy vấn vài hóa đơn, bản gộp cho truy vấn danh sách.
 */
export const INVOICE_DEBT_JOIN = `LEFT JOIN LATERAL ${invoiceDebtLateralSql('i.id')} debt ON true`;
export const INVOICE_DEBT_LIST_JOIN = `LEFT JOIN ${INVOICE_DEBT_AGG_SQL} debt ON debt.invoice_id = i.id`;

const AMOUNT = invoiceAmountSql({
  total: 'i.total_amount',
  status: 'i.tax_invoice_status',
  debt: 'debt',
});

/**
 * Cột của một hóa đơn đích (cả hóa đơn đã xóa, để vẫn đảo được cấn trừ). Cần `INVOICE_DEBT_JOIN`.
 * `cash_direction`: HĐ bán (OUT) ứng với tiền thu (IN). `linked_cash`: tiền đã nằm trên HĐ điều chỉnh đã ghép.
 */
export const NETOFF_INVOICE_COLUMNS = `
       i.id,
       concat_ws('-', nullif(i.serial_no, ''), i.invoice_no) AS code,
       CASE i.direction WHEN 'OUT' THEN 'IN' ELSE 'OUT' END AS cash_direction,
       coalesce(i.total_amount, 0)::float8 AS total_amount,
       i.tax_invoice_status, i.is_deleted,
       debt.adjustment_amount::float8 AS adjustment_amount,
       debt.linked_cash::float8 AS linked_cash,
       (SELECT concat_ws('-', nullif(g.serial_no, ''), g.invoice_no)
          FROM finance_invoices g WHERE g.id = debt.original_invoice_id) AS original_code,
       ${relatedOriginalExistsSql('i')} AS original_found`;

/** Hóa đơn đích sau khi đã khóa, để thấy lần ghép vừa commit của người khác. $1 uuid[]. */
export const NETOFF_INVOICES_SQL = `
SELECT ${NETOFF_INVOICE_COLUMNS}
  FROM finance_invoices i
  ${INVOICE_DEBT_JOIN}
 WHERE i.id = ANY($1::uuid[])
 ORDER BY i.id`;

/** Dòng tiền đã có bút toán còn hiệu lực hay chưa (để cảnh báo sẽ sinh lại). $1 id. */
export const SOURCE_JOURNAL_SQL = `
SELECT 1 FROM erp_journal_entries j
 WHERE j.source_id = $1::uuid AND j.is_deleted = false
 LIMIT 1`;

/** Chi nhánh của dòng tiền, để gán cho hóa đơn chưa có chi nhánh. $1 uuid[]. */
export const SOURCE_BRANCHES_SQL = `
SELECT v.id, coalesce(v.branch_ids, '{}') AS branch_ids
  FROM cashflow_vouchers_management v
 WHERE v.id = ANY($1::uuid[])`;

/**
 * Dòng tiền đã cấn hết với hóa đơn thì là dòng có hóa đơn: `invoice_status = HAS` (giữ `has_invoice` đồng bộ).
 * `$1` id dòng tiền vừa cấn. Không đổi dòng đang `HAS`.
 */
export const MARK_FULLY_INVOICED_SQL = `
UPDATE cashflow_vouchers_management v
   SET invoice_status = 'HAS', has_invoice = true, updated_at = now()
  FROM (SELECT a.source_id, sum(a.amount) AS netted
          FROM finance_netoff_allocations a
         WHERE a.source_type = 'CASHFLOW' AND a.target_type = 'INVOICE'
           AND a.reversed_at IS NULL AND a.reversal_of_id IS NULL
           AND a.source_id = ANY($1::uuid[])
         GROUP BY a.source_id) n
 WHERE v.id = n.source_id
   AND v.amount > 0
   AND n.netted >= v.amount - 0.005
   AND v.invoice_status IS DISTINCT FROM 'HAS'`;

/** Số còn phải cấn của hóa đơn `i`: giá trị sau điều chỉnh − đã cấn. Cần JOIN alias `debt`. */
export const INVOICE_REMAINING = AMOUNT.remaining;

/** HĐ điều chỉnh `i` phải ghép vào HĐ gốc thay vì cấn tiền, trừ khi HĐ gốc không có trong hệ thống. */
export const NOT_PENDING_ADJUSTMENT = `(coalesce(i.tax_invoice_status, 0) <> ${TAX_INVOICE_STATUS.ADJUSTMENT}
        OR NOT ${relatedOriginalExistsSql('i')})`;

export const INVOICE_INFO = `
       concat_ws('-', nullif(i.serial_no, ''), i.invoice_no) AS code,
       i.invoice_no,
       to_char(i.invoice_date, 'YYYY-MM-DD') AS issue_date,
       coalesce(i.total_amount, 0)::float8 AS total_amount,
       CASE i.direction WHEN 'OUT' THEN coalesce(nullif(i.buyer_name, ''), i.buyer_personal_name) ELSE i.seller_name END AS partner_name,
       ${INVOICE_REMAINING}::float8 AS remaining`;

/** Phân bổ còn hiệu lực của một dòng tiền, kèm thông tin hóa đơn. $1 id dòng tiền. */
export const SOURCE_ALLOCATIONS_SQL = `
SELECT al.id, al.target_type, al.target_id, al.amount::float8 AS amount,
       al.origin, al.note, al.actor_id, al.created_at,${INVOICE_INFO}
  FROM finance_netoff_allocations al
  LEFT JOIN finance_invoices i ON i.id = al.target_id
  ${INVOICE_DEBT_JOIN}
 WHERE al.source_type = 'CASHFLOW' AND al.source_id = $1::uuid
   AND al.reversed_at IS NULL AND al.reversal_of_id IS NULL
 ORDER BY al.created_at, al.id`;

/**
 * Hóa đơn còn dư để cấn với một dòng tiền: đúng chiều, không bị thay thế/hủy, chưa cấn
 * với dòng này. Không có từ khóa thì lọc theo dấu hiệu (đối tác, tiền lệch ≤ 5%, số HĐ trong
 * diễn giải) trong [-365, +30] ngày; có từ khóa thì tìm theo trường của `invoiceSearchCondition`.
 * $1 chiều tiền, $2 ngày giao dịch, $3 partner_id, $4 số tiền còn lại, $5 id dòng tiền,
 * $6 diễn giải, $7 mẫu ILIKE (null = gợi ý), $8 mẫu số tiền (null = không so số).
 */
export const NETOFF_CANDIDATES_SQL = `
SELECT i.id, p.id AS partner_id,
       CASE i.direction WHEN 'OUT' THEN 'IN' ELSE 'OUT' END AS cash_direction,${INVOICE_INFO}
  FROM finance_invoices i
  ${INVOICE_DEBT_LIST_JOIN}
  LEFT JOIN LATERAL (
    SELECT bp.id FROM business_partners_management bp
     WHERE bp.is_deleted = false
       AND bp.tax_code = CASE i.direction WHEN 'OUT' THEN i.buyer_tax_code ELSE i.seller_tax_code END
     LIMIT 1
  ) p ON true
 WHERE i.is_deleted = false
   AND i.direction = CASE $1::text WHEN 'IN' THEN 'OUT' ELSE 'IN' END
   AND ${INVOICE_REMAINING} > 0
   AND ${NOT_PENDING_ADJUSTMENT}
   AND NOT ${pairNettedSql('$5::uuid', 'i.id')}
   AND CASE WHEN $7::text IS NULL THEN
         i.invoice_date BETWEEN $2::date - 365 AND $2::date + 30
         AND (($3::uuid IS NOT NULL AND p.id = $3::uuid)
              OR abs(${INVOICE_REMAINING} - $4::numeric) <= $4::numeric * 0.05
              OR (i.invoice_no ~ '^[0-9]{3,}$'
                  AND coalesce($6::text, '') ~ ('(^|\\D)0*' || ltrim(i.invoice_no, '0') || '(\\D|$)')))
       ELSE ${invoiceSearchCondition({ text: '$7', amount: '$8' }, [INVOICE_REMAINING])}
       END
 ORDER BY i.invoice_date DESC, i.id
 LIMIT 300`;
