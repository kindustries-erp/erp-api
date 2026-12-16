import { invoiceSearchCondition } from '@/v2/core/invoices-core/helpers/invoice-search.sql';

import { invoiceNettedSql, pairNettedSql } from './netoff-ledger.sql';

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

/**
 * Hóa đơn đích, khóa theo id. Trả cả hóa đơn đã xóa (bị chặn thêm cấn trừ) để vẫn đảo được.
 * `cash_direction`: HĐ bán (OUT) ứng với tiền thu (IN). `offset_amount`: phần bù bởi HĐ điều chỉnh.
 */
export const LOCK_NETOFF_INVOICES_SQL = `
SELECT i.id,
       concat_ws('-', nullif(i.serial_no, ''), i.invoice_no) AS code,
       CASE i.direction WHEN 'OUT' THEN 'IN' ELSE 'OUT' END AS cash_direction,
       coalesce(i.total_amount, 0)::float8 AS total_amount,
       i.tax_invoice_status, i.is_deleted,
       coalesce((SELECT sum(a.offset_amount) FROM finance_invoice_adjustments a
                  WHERE a.original_invoice_id = i.id), 0)::float8 AS offset_amount
  FROM finance_invoices i
 WHERE i.id = ANY($1::uuid[])
 ORDER BY i.id
   FOR UPDATE OF i`;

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

/** Số còn phải cấn của hóa đơn `i`: tổng − cấn trừ (sổ V2) − bù điều chỉnh. */
export const INVOICE_REMAINING = `
       coalesce(i.total_amount, 0)
       - ${invoiceNettedSql('i.id')}
       - coalesce((SELECT sum(a.offset_amount) FROM finance_invoice_adjustments a
                    WHERE a.original_invoice_id = i.id), 0)`;

export const INVOICE_INFO = `
       concat_ws('-', nullif(i.serial_no, ''), i.invoice_no) AS code,
       i.invoice_no,
       to_char(i.invoice_date, 'YYYY-MM-DD') AS issue_date,
       coalesce(i.total_amount, 0)::float8 AS total_amount,
       CASE i.direction WHEN 'OUT' THEN coalesce(nullif(i.buyer_name, ''), i.buyer_personal_name) ELSE i.seller_name END AS partner_name,
       (${INVOICE_REMAINING})::float8 AS remaining`;

/** Phân bổ còn hiệu lực của một dòng tiền, kèm thông tin hóa đơn. $1 id dòng tiền. */
export const SOURCE_ALLOCATIONS_SQL = `
SELECT al.id, al.target_type, al.target_id, al.amount::float8 AS amount,
       al.origin, al.note, al.actor_id, al.created_at,${INVOICE_INFO}
  FROM finance_netoff_allocations al
  LEFT JOIN finance_invoices i ON i.id = al.target_id
 WHERE al.source_type = 'CASHFLOW' AND al.source_id = $1::uuid
   AND al.reversed_at IS NULL AND al.reversal_of_id IS NULL
 ORDER BY al.created_at, al.id`;

/**
 * Hóa đơn còn dư để cấn với một dòng tiền: đúng chiều, không điều chỉnh/thay thế/hủy, chưa cấn
 * với dòng này. Không có từ khóa thì lọc theo dấu hiệu (đối tác, tiền lệch ≤ 5%, số HĐ trong
 * diễn giải) trong [-365, +30] ngày; có từ khóa thì tìm theo trường của `invoiceSearchCondition`.
 * $1 chiều tiền, $2 ngày giao dịch, $3 partner_id, $4 số tiền còn lại, $5 id dòng tiền,
 * $6 diễn giải, $7 mẫu ILIKE (null = gợi ý), $8 mẫu số tiền (null = không so số).
 */
export const NETOFF_CANDIDATES_SQL = `
SELECT i.id, p.id AS partner_id,
       CASE i.direction WHEN 'OUT' THEN 'IN' ELSE 'OUT' END AS cash_direction,${INVOICE_INFO}
  FROM finance_invoices i
  LEFT JOIN LATERAL (
    SELECT bp.id FROM erp_business_partners bp
     WHERE bp.is_deleted = false
       AND bp.tax_code = CASE i.direction WHEN 'OUT' THEN i.buyer_tax_code ELSE i.seller_tax_code END
     LIMIT 1
  ) p ON true
 WHERE i.is_deleted = false
   AND i.direction = CASE $1::text WHEN 'IN' THEN 'OUT' ELSE 'IN' END
   AND coalesce(i.tax_invoice_status, 0) NOT IN (3, 4, 6)
   AND (${INVOICE_REMAINING}) > 0
   AND NOT ${pairNettedSql('$5::uuid', 'i.id')}
   AND CASE WHEN $7::text IS NULL THEN
         i.invoice_date BETWEEN $2::date - 365 AND $2::date + 30
         AND (($3::uuid IS NOT NULL AND p.id = $3::uuid)
              OR abs((${INVOICE_REMAINING}) - $4::numeric) <= $4::numeric * 0.05
              OR (i.invoice_no ~ '^[0-9]{3,}$'
                  AND coalesce($6::text, '') ~ ('(^|\\D)0*' || ltrim(i.invoice_no, '0') || '(\\D|$)')))
       ELSE ${invoiceSearchCondition({ text: '$7', amount: '$8' }, [`(${INVOICE_REMAINING})`])}
       END
 ORDER BY i.invoice_date DESC, i.id
 LIMIT 300`;
