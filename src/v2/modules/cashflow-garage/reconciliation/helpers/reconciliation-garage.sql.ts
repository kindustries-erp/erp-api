import { LEDGER_OUTSTANDING_SQL } from '@/v2/modules/cases-garage/helpers/case-query.money';

/** Ngày phát sinh PDV theo giờ Việt Nam. */
const CASE_DAY = `(coalesce(c.issued_at, c.received_at, c.created_at) AT TIME ZONE 'Asia/Ho_Chi_Minh')::date`;

/**
 * PDV đưa vào file, mọi chi nhánh. $1/$2 kỳ (null = bỏ), $3 id PDV (null = bỏ), $4 giới hạn.
 * Bỏ PDV đã xóa hoặc KGara đã xóa.
 */
export const RECONCILIATION_GARAGE_CASES_SQL = `
SELECT c.id, c.case_code AS code, c.account_key, c.branch_id, c.status,
       coalesce(c.license_plate, '') AS plate,
       coalesce(c.customer_name, '') AS customer,
       to_char(${CASE_DAY}, 'YYYY-MM-DD') AS case_date,
       coalesce(c.total_amount_with_tax, 0)::float8 AS case_total,
       coalesce(c.paid_amount, 0)::float8 AS received,
       coalesce(${LEDGER_OUTSTANDING_SQL}, c.outstanding_amount, 0)::float8 AS outstanding
  FROM cases_garage c
 WHERE c.is_deleted = false AND c.external_deleted_at IS NULL
   AND ($1::date IS NULL OR ${CASE_DAY} >= $1::date)
   AND ($2::date IS NULL OR ${CASE_DAY} <= $2::date)
   AND ($3::uuid[] IS NULL OR c.id = ANY($3::uuid[]))
 ORDER BY case_date, c.case_code
 LIMIT $4`;

/**
 * Phần tiền của từng phiếu V2 còn hiệu lực (chưa xóa, chưa hủy) cho các PDV $1.
 * Phiếu có dòng chia lấy theo dòng chia; không chia thì lấy cả phiếu theo `case_id`
 * (cùng quy tắc `loadCaseVoucherShares`).
 */
export const RECONCILIATION_GARAGE_VOUCHERS_SQL = `
WITH shares AS (
  SELECT s.case_id, s.voucher_id, s.amount
    FROM cashflow_voucher_case_splits_garage s
   WHERE s.is_deleted = false AND s.amount > 0 AND s.case_id = ANY($1::uuid[])
  UNION ALL
  SELECT v.case_id, v.id, v.amount
    FROM cashflow_vouchers_garage v
   WHERE v.is_deleted = false AND v.case_id = ANY($1::uuid[])
     AND NOT EXISTS (SELECT 1 FROM cashflow_voucher_case_splits_garage s2
                      WHERE s2.voucher_id = v.id AND s2.is_deleted = false)
)
SELECT sh.case_id, v.id AS voucher_id, v.voucher_code, v.voucher_type,
       to_char(v.trans_date, 'YYYY-MM-DD') AS trans_date,
       v.payer_type, v.partner_name, sh.amount::float8 AS amount,
       v.payment_method, m.voucher_code AS management_code,
       v.payment_content, v.status, v.note, v.source
  FROM shares sh
  JOIN cashflow_vouchers_garage v ON v.id = sh.voucher_id
       AND v.is_deleted = false AND v.status <> 'CANCELLED'
  LEFT JOIN cashflow_vouchers_management m ON m.id = v.cashflow_management_id
 ORDER BY sh.case_id, v.trans_date, v.voucher_code`;

/** Trạng thái hiện tại của các PDV $1 (kể cả đã xóa). */
export const RECONCILIATION_GARAGE_CASE_STATES_SQL = `
SELECT c.id, c.status, c.branch_id,
       (c.is_deleted OR c.external_deleted_at IS NOT NULL) AS is_deleted
  FROM cases_garage c
 WHERE c.id = ANY($1::uuid[])`;

/**
 * Dòng tiền V2 theo mã $1 (không khóa, để xem trước). `used_by_others`: tổng phiếu garage
 * còn hiệu lực đang gắn. Lúc áp dụng vẫn khóa và kiểm lại qua `linkWithin`.
 */
export const RECONCILIATION_GARAGE_MANAGEMENTS_SQL = `
SELECT v.id, v.voucher_code, v.source_type, v.voucher_type,
       coalesce(v.amount, 0)::float8 AS amount,
       v.branch_id, coalesce(v.branch_ids, '{}') AS branch_ids,
       coalesce((SELECT sum(g.amount) FROM cashflow_vouchers_garage g
                  WHERE g.cashflow_management_id = v.id
                    AND g.is_deleted = false AND g.status <> 'CANCELLED'), 0)::float8 AS used_by_others
  FROM cashflow_vouchers_management v
 WHERE v.voucher_code = ANY($1::text[]) AND v.is_deleted = false`;

/** Phiếu có sẵn mà file muốn gắn dòng tiền: số tiền cả phiếu, trạng thái, dòng tiền đang gắn. */
export const RECONCILIATION_GARAGE_VOUCHER_LINKS_SQL = `
SELECT v.id::text AS id, v.voucher_type, v.amount, v.status, v.is_deleted,
       v.cashflow_management_id::text AS management_id
  FROM cashflow_vouchers_garage v
 WHERE v.id = ANY($1::uuid[])`;

/** Hóa đơn đang gắn với các PDV $1 (kể cả hóa đơn đã xóa, để không mất dòng trong file). */
export const RECONCILIATION_GARAGE_INVOICE_LINKS_SQL = `
SELECT l.case_id, l.id AS link_id, l.invoice_id, l.link_type,
       coalesce(i.serial_no, '') AS serial_no,
       coalesce(i.invoice_no, '') AS invoice_no,
       coalesce(i.seller_tax_code, '') AS seller_tax_code
  FROM case_invoice_links_garage l
  LEFT JOIN finance_invoices i ON i.id = l.invoice_id
 WHERE l.case_id = ANY($1::uuid[])`;

/**
 * Tra hóa đơn chưa xóa theo khóa: $1 ký hiệu (hoa), $2 số HĐ chuẩn hóa, $3 chiều, $4 MST ('' = bỏ lọc).
 * Trả `idx` (1-based, theo thứ tự khóa) và id hóa đơn khớp.
 */
export const RECONCILIATION_GARAGE_FIND_INVOICES_SQL = `
SELECT k.idx::int AS idx, i.id::text AS id
  FROM unnest($1::text[], $2::text[], $3::text[], $4::text[])
       WITH ORDINALITY AS k(serial, no, dir, tax, idx)
  JOIN finance_invoices i
    ON i.is_deleted = false
   AND upper(trim(i.serial_no)) = k.serial
   AND i.invoice_no_normalized = k.no
   AND upper(coalesce(i.direction, '')) = k.dir
   AND (k.tax = '' OR regexp_replace(coalesce(i.seller_tax_code, ''), '\\s', '', 'g') = k.tax)`;

/** Phiên đối soát trên web của người dùng $1 đang có nháp, bỏ phiên của phiếu đã xóa; 50 phiên sửa gần nhất. */
export const WEB_SESSIONS_SQL = `
SELECT b.id, to_char(b.date_from, 'YYYY-MM-DD') AS "dateFrom", to_char(b.date_to, 'YYYY-MM-DD') AS "dateTo",
       CASE WHEN b.date_from IS NULL THEN b.case_ids ELSE '[]'::jsonb END AS "caseIds",
       CASE WHEN b.date_from IS NULL THEN coalesce((
         SELECT json_agg(c.case_code ORDER BY c.case_code) FROM cases_garage c
          WHERE c.id::text IN (SELECT jsonb_array_elements_text(b.case_ids))
            AND c.is_deleted = false AND c.external_deleted_at IS NULL), '[]') ELSE '[]' END AS "caseCodes",
       b.draft, b.updated_at AS "savedAt"
  FROM reconciliation_batches_garage b
 WHERE b.kind = 'EXPORT' AND b.channel = 'WEB' AND b.actor_id = $1 AND jsonb_array_length(b.draft) > 0
   AND (b.date_from IS NOT NULL OR EXISTS (
         SELECT 1 FROM cases_garage c
          WHERE c.id::text IN (SELECT jsonb_array_elements_text(b.case_ids))
            AND c.is_deleted = false AND c.external_deleted_at IS NULL))
 ORDER BY b.updated_at DESC
 LIMIT 50`;
