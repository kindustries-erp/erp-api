/** SQL của cầu cấn trừ V1 ↔ sổ V2. Chỉ dùng cho script chốt số liệu một lần (`scripts/reconcile-netoff-ledger.ts`). */

/** Dòng giao dịch V1 cùng id (khóa sau dòng V2, trước hóa đơn, khớp thứ tự của V1). $1 uuid[]. */
export const LOCK_LEGACY_TRANSACTIONS_SQL = `
SELECT t.id FROM erp_bank_transactions t
 WHERE t.id = ANY($1::uuid[]) AND t.is_deleted = false
 ORDER BY t.id
   FOR UPDATE OF t`;

/** Hóa đơn đang gắn với các nguồn này, ở V1 hoặc còn hiệu lực trong sổ V2. $1 uuid[] nguồn. */
export const RELATED_INVOICE_IDS_SQL = `
SELECT n.invoice_id AS id FROM erp_invoice_voucher_netoff n
 WHERE n.bank_transaction_id = ANY($1::uuid[])
UNION
SELECT a.target_id AS id FROM finance_netoff_allocations a
 WHERE a.source_type = 'CASHFLOW' AND a.target_type = 'INVOICE'
   AND a.source_id = ANY($1::uuid[])
   AND a.reversed_at IS NULL AND a.reversal_of_id IS NULL`;

/** Cặp có tổng V1 khác tổng sổ V2, trong phạm vi nguồn ($1) hoặc hóa đơn ($2). */
export const LEGACY_PAIR_DIFF_SQL = `
WITH v1 AS (
  SELECT n.bank_transaction_id AS source_id, n.invoice_id AS target_id,
         round(sum(n.net_off_amount), 2) AS amount
    FROM erp_invoice_voucher_netoff n
   WHERE n.bank_transaction_id = ANY($1::uuid[]) OR n.invoice_id = ANY($2::uuid[])
   GROUP BY 1, 2
), v2 AS (
  SELECT a.source_id, a.target_id, sum(a.amount) AS amount,
         array_agg(a.id) AS ids
    FROM finance_netoff_allocations a
   WHERE a.source_type = 'CASHFLOW' AND a.target_type = 'INVOICE'
     AND a.reversed_at IS NULL AND a.reversal_of_id IS NULL
     AND (a.source_id = ANY($1::uuid[]) OR a.target_id = ANY($2::uuid[]))
   GROUP BY 1, 2
)
SELECT source_id, target_id,
       coalesce(v1.amount, 0)::float8 AS legacy_amount,
       coalesce(v2.amount, 0)::float8 AS ledger_amount,
       coalesce(v2.ids, '{}') AS ledger_ids
  FROM v1 FULL JOIN v2 USING (source_id, target_id)
 WHERE coalesce(v1.amount, 0) <> coalesce(v2.amount, 0)
 ORDER BY source_id, target_id`;

/**
 * Đưa tổng V1 của một cặp về đúng tổng sổ V2: giữ một dòng, bỏ dòng thừa, tổng 0 thì xóa.
 * $1 nguồn, $2 hóa đơn, $3 tổng.
 */
export const DELETE_LEGACY_PAIR_SQL = `
DELETE FROM erp_invoice_voucher_netoff
 WHERE bank_transaction_id = $1::uuid AND invoice_id = $2::uuid
   AND ($3::numeric = 0 OR id <> (
        SELECT id FROM erp_invoice_voucher_netoff
         WHERE bank_transaction_id = $1::uuid AND invoice_id = $2::uuid
         ORDER BY created_at, id LIMIT 1))`;

export const UPSERT_LEGACY_PAIR_SQL = `
WITH updated AS (
  UPDATE erp_invoice_voucher_netoff
     SET net_off_amount = $3::numeric, updated_at = now()
   WHERE bank_transaction_id = $1::uuid AND invoice_id = $2::uuid
  RETURNING id
)
INSERT INTO erp_invoice_voucher_netoff (id, invoice_id, bank_transaction_id, net_off_amount, created_at, updated_at)
SELECT uuid_generate_v4(), $2::uuid, $1::uuid, $3::numeric, now(), now()
 WHERE NOT EXISTS (SELECT 1 FROM updated)`;
