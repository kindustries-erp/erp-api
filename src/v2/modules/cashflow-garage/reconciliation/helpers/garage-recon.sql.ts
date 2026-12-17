/** Ngày phát sinh PDV theo giờ Việt Nam. */
const CASE_DAY = `(coalesce(c.issued_at, c.received_at, c.created_at) AT TIME ZONE 'Asia/Ho_Chi_Minh')::date`;

/**
 * PDV đưa vào file. $1 chi nhánh (null = mọi), $2/$3 kỳ (null = bỏ), $4 id PDV (null = bỏ), $5 giới hạn.
 * Bỏ PDV đã xóa hoặc KGara đã xóa.
 */
export const GARAGE_RECON_CASES_SQL = `
SELECT c.id, c.case_code AS code, c.account_key, c.branch_id, c.status,
       coalesce(c.license_plate, '') AS plate,
       coalesce(c.customer_name, '') AS customer,
       to_char(${CASE_DAY}, 'YYYY-MM-DD') AS case_date,
       coalesce(c.total_amount_with_tax, 0)::float8 AS case_total,
       coalesce(c.paid_amount, 0)::float8 AS received,
       coalesce(c.outstanding_amount, 0)::float8 AS outstanding
  FROM cases_garage c
 WHERE c.is_deleted = false AND c.external_deleted_at IS NULL
   AND ($1::uuid IS NULL OR c.branch_id = $1::uuid)
   AND ($2::date IS NULL OR ${CASE_DAY} >= $2::date)
   AND ($3::date IS NULL OR ${CASE_DAY} <= $3::date)
   AND ($4::uuid[] IS NULL OR c.id = ANY($4::uuid[]))
 ORDER BY case_date, c.case_code
 LIMIT $5`;

/**
 * Phần tiền của từng phiếu V2 còn hiệu lực (chưa xóa, chưa hủy) cho các PDV $1.
 * Phiếu có dòng chia lấy theo dòng chia; không chia thì lấy cả phiếu theo `case_id`
 * (cùng quy tắc `loadCaseVoucherShares`).
 */
export const GARAGE_RECON_VOUCHERS_SQL = `
WITH shares AS (
  SELECT s.case_id, s.voucher_id, s.amount
    FROM cashflow_voucher_case_splits_garage s
   WHERE s.is_deleted = false AND s.case_id = ANY($1::uuid[])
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
export const GARAGE_RECON_CASE_STATES_SQL = `
SELECT c.id, c.status, c.branch_id,
       (c.is_deleted OR c.external_deleted_at IS NOT NULL) AS is_deleted
  FROM cases_garage c
 WHERE c.id = ANY($1::uuid[])`;

/**
 * Dòng tiền V2 theo mã $1 (không khóa, để xem trước). `used_by_others`: tổng phiếu garage
 * còn hiệu lực đang gắn. Lúc áp dụng vẫn khóa và kiểm lại qua `linkWithin`.
 */
export const GARAGE_RECON_MANAGEMENTS_SQL = `
SELECT v.id, v.voucher_code, v.source_type, v.voucher_type,
       coalesce(v.amount, 0)::float8 AS amount,
       v.branch_id, coalesce(v.branch_ids, '{}') AS branch_ids,
       coalesce((SELECT sum(g.amount) FROM cashflow_vouchers_garage g
                  WHERE g.cashflow_management_id = v.id
                    AND g.is_deleted = false AND g.status <> 'CANCELLED'), 0)::float8 AS used_by_others
  FROM cashflow_vouchers_management v
 WHERE v.voucher_code = ANY($1::text[]) AND v.is_deleted = false`;
