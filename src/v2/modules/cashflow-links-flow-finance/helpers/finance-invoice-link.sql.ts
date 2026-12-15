import { invoiceSearchCondition } from '@/v2/core/invoices-core/helpers/invoice-search.sql';
import { cashflowSearchCondition } from '@/v2/modules/cashflow-vouchers-management/helpers/cashflow-search.sql';

/**
 * Cột chung của hóa đơn đích (alias `i`):
 * - `cash_direction`: HĐ bán (OUT) ứng với tiền thu (IN), HĐ mua (IN) ứng với tiền chi (OUT).
 * - `partner_id`: đối tác V2 theo MST (HĐ bán: MST người mua; HĐ mua: MST người bán).
 */
const INVOICE_TARGET_SELECT = `
SELECT i.id,
       concat_ws('/', nullif(i.serial_no, ''), i.invoice_no) AS code,
       i.invoice_no,
       CASE i.direction WHEN 'OUT' THEN 'IN' WHEN 'IN' THEN 'OUT' END AS cash_direction,
       coalesce(i.total_amount, 0)::float8 AS amount,
       to_char(i.invoice_date, 'YYYY-MM-DD') AS issue_date,
       i.tax_invoice_status,
       CASE i.direction WHEN 'OUT' THEN coalesce(nullif(i.buyer_name, ''), i.buyer_personal_name) ELSE i.seller_name END AS partner_name,
       p.id AS partner_id
  FROM erp_invoices i
  LEFT JOIN LATERAL (
    SELECT bp.id FROM erp_business_partners bp
     WHERE bp.is_deleted = false
       AND bp.tax_code = CASE i.direction WHEN 'OUT' THEN i.buyer_tax_code ELSE i.seller_tax_code END
     LIMIT 1
  ) p ON true`;

/** Khóa hóa đơn đích (FOR SHARE: chặn xóa/sửa song song, không chặn đọc). $1 = uuid[] id hóa đơn. */
export const LOCK_FINANCE_INVOICES_SQL = `${INVOICE_TARGET_SELECT}
 WHERE i.id = ANY($1::uuid[]) AND i.is_deleted = false
 ORDER BY i.id
   FOR SHARE OF i`;

/**
 * Ứng viên gợi ý cho một dòng tiền: đúng chiều tiền, còn hiệu lực (không 4/6), ngày HĐ trong
 * [-60, +30] ngày quanh ngày giao dịch, và có ít nhất một dấu hiệu (cùng đối tác, tiền lệch ≤ 5%,
 * hoặc số HĐ nằm trong diễn giải). Bỏ HĐ đã link hoặc đã cấn trừ V1 với dòng tiền này.
 * $1 chiều tiền, $2 ngày giao dịch, $3 partner_id, $4 số tiền, $5 id dòng tiền, $6 diễn giải.
 */
export const INVOICE_SUGGESTION_CANDIDATES_SQL = `${INVOICE_TARGET_SELECT}
 WHERE i.is_deleted = false
   AND i.direction = CASE $1::text WHEN 'IN' THEN 'OUT' ELSE 'IN' END
   AND coalesce(i.tax_invoice_status, 0) NOT IN (4, 6)
   AND i.invoice_date BETWEEN $2::date - 60 AND $2::date + 30
   AND (
         ($3::uuid IS NOT NULL AND p.id = $3::uuid)
      OR abs(coalesce(i.total_amount, 0) - $4::numeric) <= $4::numeric * 0.05
      OR (i.invoice_no ~ '^[0-9]{3,}$'
          AND coalesce($6::text, '') ~ ('(^|\\D)0*' || ltrim(i.invoice_no, '0') || '(\\D|$)'))
   )
   AND NOT EXISTS (SELECT 1 FROM cashflow_invoice_links l
                    WHERE l.cashflow_voucher_id = $5::uuid AND l.invoice_id = i.id AND l.is_deleted = false)
   AND NOT EXISTS (SELECT 1 FROM erp_invoice_voucher_netoff n
                    WHERE n.bank_transaction_id = $5::uuid AND n.invoice_id = i.id)
 ORDER BY abs(coalesce(i.total_amount, 0) - $4::numeric), i.invoice_date DESC
 LIMIT 300`;

/**
 * Tìm hóa đơn để liên kết theo từ khóa: cả HĐ bán và mua (đúng chiều xếp trước), bỏ HĐ bị thay thế
 * hoặc hủy và HĐ đã link/cấn với dòng tiền này.
 * $1 chiều tiền, $2 id dòng tiền, $3 mẫu ILIKE, $4 mẫu số tiền, $5 số kết quả.
 */
export const INVOICE_LINK_SEARCH_SQL = `${INVOICE_TARGET_SELECT}
 WHERE i.is_deleted = false
   AND i.direction IN ('IN', 'OUT')
   AND coalesce(i.tax_invoice_status, 0) NOT IN (4, 6)
   AND ${invoiceSearchCondition({ text: '$3', amount: '$4' })}
   AND NOT EXISTS (SELECT 1 FROM cashflow_invoice_links l
                    WHERE l.cashflow_voucher_id = $2::uuid AND l.invoice_id = i.id AND l.is_deleted = false)
   AND NOT EXISTS (SELECT 1 FROM erp_invoice_voucher_netoff n
                    WHERE n.bank_transaction_id = $2::uuid AND n.invoice_id = i.id)
 ORDER BY (CASE i.direction WHEN 'OUT' THEN 'IN' ELSE 'OUT' END = $1::text) DESC,
          i.invoice_date DESC, i.id
 LIMIT $5::int`;

/**
 * Dòng tiền V2 (sao kê/sổ quỹ) trong phạm vi chi nhánh: $1 uuid[] id, $2 chi nhánh header (null = mọi chi nhánh).
 * Bản khóa dùng `FOR UPDATE` (link/gỡ link), bản đọc dùng cho gợi ý và kiểm quyền nguồn.
 */
const MANAGEMENT_VOUCHER_SELECT = `
SELECT v.id, v.voucher_code, v.source_type, v.description,
       CASE v.voucher_type WHEN 'RECEIPT' THEN 'IN' ELSE 'OUT' END AS direction,
       coalesce(v.amount, 0)::float8 AS amount,
       to_char(v.trans_date, 'YYYY-MM-DD') AS trans_date,
       v.partner_id, coalesce(v.branch_ids, '{}') AS branch_ids
  FROM cashflow_vouchers_management v
 WHERE v.id = ANY($1::uuid[]) AND v.is_deleted = false
   AND ($2::uuid IS NULL OR v.branch_id = $2::uuid OR $2::uuid = ANY(v.branch_ids))
 ORDER BY v.id`;

export const READ_MANAGEMENT_VOUCHERS_SQL = MANAGEMENT_VOUCHER_SELECT;
export const LOCK_MANAGEMENT_VOUCHERS_SQL = `${MANAGEMENT_VOUCHER_SELECT}
   FOR UPDATE OF v`;

/** Cặp đã có link còn hiệu lực. $1 uuid[] dòng tiền, $2 uuid[] hóa đơn (cùng độ dài). */
export const ACTIVE_INVOICE_LINKS_SQL = `
SELECT l.cashflow_voucher_id AS voucher_id, l.invoice_id AS target_id
  FROM cashflow_invoice_links l
  JOIN unnest($1::uuid[], $2::uuid[]) AS x(voucher_id, invoice_id)
    ON x.voucher_id = l.cashflow_voucher_id AND x.invoice_id = l.invoice_id
 WHERE l.is_deleted = false`;

/** Thêm link; partial unique chặn trùng nếu có link song song. $1/$2 uuid[] cặp, $3 nguồn, $4 ghi chú, $5 người tạo. */
export const INSERT_INVOICE_LINKS_SQL = `
INSERT INTO cashflow_invoice_links (cashflow_voucher_id, invoice_id, link_source, note, created_by)
SELECT x.voucher_id, x.invoice_id, $3::varchar, $4::text, $5::varchar
  FROM unnest($1::uuid[], $2::uuid[]) AS x(voucher_id, invoice_id)
    ON CONFLICT (cashflow_voucher_id, invoice_id) WHERE is_deleted = false DO NOTHING`;

/** Xóa mềm link còn hiệu lực, ghi người gỡ vào extra_data. $1 dòng tiền, $2 hóa đơn, $3 người gỡ. */
export const REMOVE_INVOICE_LINK_SQL = `
UPDATE cashflow_invoice_links
   SET is_deleted = true, updated_at = now(),
       extra_data = coalesce(extra_data, '{}'::jsonb)
                    || jsonb_build_object('removedBy', $3::text, 'removedAt', now())
 WHERE cashflow_voucher_id = $1::uuid AND invoice_id = $2::uuid AND is_deleted = false
RETURNING id`;

/** Cột chung của dòng tiền khi nhìn từ phía hóa đơn (alias `v`). */
const INVOICE_VOUCHER_COLUMNS = `v.id, v.source_type, v.voucher_code AS code,
       to_char(v.trans_date, 'YYYY-MM-DD') AS trans_date,
       coalesce(nullif(v.note, ''), v.description, '') AS description,
       coalesce(nullif(v.partner_name, ''), v.correspondent_name) AS partner_name,
       coalesce(v.amount, 0)::float8 AS amount`;

/** Dòng tiền đang liên kết tra cứu với một hóa đơn. $1 hóa đơn, $2 text[] nguồn, $3 chi nhánh. */
export const INVOICE_VOUCHER_LINKS_SQL = `
SELECT ${INVOICE_VOUCHER_COLUMNS}
  FROM cashflow_invoice_links l
  JOIN cashflow_vouchers_management v ON v.id = l.cashflow_voucher_id AND v.is_deleted = false
 WHERE l.invoice_id = $1::uuid AND l.is_deleted = false
   AND v.source_type = ANY($2::text[])
   AND ($3::uuid IS NULL OR v.branch_id = $3::uuid OR $3::uuid = ANY(v.branch_ids))
 ORDER BY v.trans_date, v.id`;

/**
 * Dòng tiền có thể liên kết với một hóa đơn (chưa link, chưa cấn). Không tìm thì chỉ lấy dòng đúng
 * chiều, quanh ngày hóa đơn, có dấu hiệu (đối tác, số tiền lệch ≤ 5%, số HĐ trong diễn giải);
 * có từ khóa thì tìm cả hai chiều, đúng chiều xếp trước.
 * $1 hóa đơn, $2 text[] nguồn, $3 chi nhánh, $4 mẫu ILIKE, $5 mẫu số tiền, $6 số kết quả.
 */
export const INVOICE_VOUCHER_CANDIDATES_SQL = `
WITH inv AS (${INVOICE_TARGET_SELECT}
 WHERE i.id = $1::uuid)
SELECT ${INVOICE_VOUCHER_COLUMNS}
  FROM cashflow_vouchers_management v
 CROSS JOIN inv
 WHERE v.is_deleted = false
   AND v.source_type = ANY($2::text[])
   AND ($3::uuid IS NULL OR v.branch_id = $3::uuid OR $3::uuid = ANY(v.branch_ids))
   AND NOT EXISTS (SELECT 1 FROM cashflow_invoice_links l
                    WHERE l.cashflow_voucher_id = v.id AND l.invoice_id = inv.id AND l.is_deleted = false)
   AND NOT EXISTS (SELECT 1 FROM erp_invoice_voucher_netoff n
                    WHERE n.bank_transaction_id = v.id AND n.invoice_id = inv.id)
   AND CASE WHEN $4::text IS NULL THEN
         CASE v.voucher_type WHEN 'RECEIPT' THEN 'IN' ELSE 'OUT' END = inv.cash_direction
         AND v.trans_date BETWEEN inv.issue_date::date - 30 AND inv.issue_date::date + 365
         AND ((inv.partner_id IS NOT NULL AND v.partner_id = inv.partner_id)
              OR abs(coalesce(v.amount, 0) - inv.amount) <= inv.amount * 0.05
              OR (inv.invoice_no ~ '^[0-9]{3,}$'
                  AND coalesce(v.description, '') ~ ('(^|\\D)0*' || ltrim(inv.invoice_no, '0') || '(\\D|$)')))
       ELSE ${cashflowSearchCondition({ text: '$4', amount: '$5' })}
       END
 ORDER BY (CASE v.voucher_type WHEN 'RECEIPT' THEN 'IN' ELSE 'OUT' END = inv.cash_direction) DESC,
          v.trans_date DESC, v.id
 LIMIT $6::int`;
