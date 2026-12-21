/** SQL của script sửa sao kê V2 theo V1 (KINDU-5369). Phiên chạy phải đặt `timezone = 'UTC'`. */

export const V2_TABLES = [
  'cashflow_vouchers_management',
  'finance_netoff_allocations',
  'cashflow_vouchers_garage',
] as const;

const LOCAL = `'YYYY-MM-DD HH24:MI:SS.MS'`;
const ISO = `'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'`;

export const V1_ROWS_SQL = `
SELECT id::text AS id, source_type AS "sourceType", reference_number AS "referenceNumber",
       to_char(trans_date, ${LOCAL}) AS "transDate", to_char(efd_date, ${LOCAL}) AS "efdDate",
       to_char(created_at, ${LOCAL}) AS "createdAt"
  FROM erp_bank_transactions
 WHERE source_type IN ('BANK', 'CASH')`;

export const V2_ROWS_SQL = `
SELECT id::text AS id, source_type AS "sourceType", reference_number AS "referenceNumber",
       to_char(transacted_at, ${ISO}) AS "transactedAt", to_char(trans_date, 'YYYY-MM-DD') AS "transDate",
       to_char(efd_date, ${ISO}) AS "efdDate", voucher_code AS "voucherCode", dedupe_key AS "dedupeKey",
       debit_amount::text AS "debitAmount", credit_amount::text AS "creditAmount", description,
       updated_at::text AS "updatedAt"
  FROM cashflow_vouchers_management`;

/** Cột phải bằng nhau giữa V1 và V2 (không tính thời gian). */
const SHARED = [
  'source_type',
  'bank_account_id',
  'cash_book_id',
  'debit_amount',
  'credit_amount',
  'balance',
  'reference_number',
  'description',
  'is_deleted',
];
const tuple = (a: string) => `(${SHARED.map((c) => `${a}.${c}`).join(', ')})`;

/** Đối soát V1 với V2. `onlyV2` là dòng tạo ở V2, không phải lỗi. */
export const RECONCILE_SQL = `
SELECT count(*) FILTER (WHERE c.id IS NULL)::int AS "onlyV1",
       count(*) FILTER (WHERE v.id IS NULL)::int AS "onlyV2",
       count(*) FILTER (WHERE v.id IS NOT NULL AND c.id IS NOT NULL
                          AND ${tuple('v')} IS DISTINCT FROM ${tuple('c')})::int AS "different",
       count(*) FILTER (WHERE v.id IS NOT NULL AND c.id IS NOT NULL)::int AS "matched"
  FROM (SELECT * FROM erp_bank_transactions WHERE source_type IN ('BANK', 'CASH')) v
  FULL JOIN cashflow_vouchers_management c ON c.id = v.id`;

export const ACCOUNT_TOTALS_SQL = `
SELECT source_type AS "sourceType", COALESCE(bank_account_id, cash_book_id)::text AS "accountId",
       count(*)::int AS rows, sum(credit_amount)::text AS credit, sum(debit_amount)::text AS debit
  FROM cashflow_vouchers_management WHERE is_deleted = false
 GROUP BY 1, 2 ORDER BY 1, 2`;

/** Việc phải xử lý tay trước khi sửa: bút toán còn hiệu lực và link hóa đơn. */
export const BLOCKERS_SQL = `
SELECT (SELECT count(*)::int FROM journal_entries_finance
         WHERE source_type IN ('BANK', 'CASH') AND is_deleted = false
           AND status IN ('PENDING', 'POSTED')) AS journals,
       (SELECT count(*)::int FROM cashflow_invoice_links WHERE is_deleted = false) AS links`;

const ACTIVE = `source_type = 'CASHFLOW' AND reversed_at IS NULL AND reversal_of_id IS NULL`;

export const ACTIVE_NETOFFS_SQL = `
SELECT id::text AS id, source_id::text AS "sourceId", target_type AS "targetType",
       target_id::text AS "targetId", pool, amount::text AS amount, origin, updated_at::text AS "updatedAt"
  FROM finance_netoff_allocations WHERE ${ACTIVE} ORDER BY created_at, id`;

/** Đảo như `NetoffLedgerAdapter.reverse`: đánh dấu dòng gốc và thêm dòng đảo. `$1` id, `$2` lý do. */
export const MARK_REVERSED_SQL = `
UPDATE finance_netoff_allocations SET reversed_at = now(), reverse_reason = $2, updated_at = now()
 WHERE id = ANY($1::uuid[]) AND ${ACTIVE}`;
export const INSERT_REVERSALS_SQL = `
INSERT INTO finance_netoff_allocations
       (source_type, source_id, target_type, target_id, pool, amount, idempotency_key, reversal_of_id,
        reverse_reason, origin)
SELECT source_type, source_id, target_type, target_id, pool, amount, 'reverse:' || id, id, $2, origin
  FROM finance_netoff_allocations WHERE id = ANY($1::uuid[])
RETURNING id::text AS id`;

export const LINKED_VOUCHERS_SQL = `
SELECT id::text AS id, voucher_code AS "voucherCode", cashflow_management_id::text AS "managementId",
       updated_at::text AS "updatedAt"
  FROM cashflow_vouchers_garage WHERE cashflow_management_id IS NOT NULL ORDER BY voucher_code`;
export const UNLINK_VOUCHERS_SQL = `
UPDATE cashflow_vouchers_garage SET cashflow_management_id = NULL, updated_at = now()
 WHERE id = ANY($1::uuid[])`;

/** `$1` JSON `[{id, transactedAt, transDate, efdDate, voucherCode, dedupeKey, updatedAt?}]`. */
export const UPDATE_STATEMENTS_SQL = `
UPDATE cashflow_vouchers_management t
   SET transacted_at = v."transactedAt", trans_date = v."transDate", efd_date = v."efdDate",
       voucher_code = v."voucherCode", dedupe_key = v."dedupeKey",
       updated_at = COALESCE(v."updatedAt", now())
  FROM jsonb_to_recordset($1::jsonb) AS v(id uuid, "transactedAt" timestamptz, "transDate" date,
       "efdDate" timestamptz, "voucherCode" text, "dedupeKey" text, "updatedAt" timestamptz)
 WHERE t.id = v.id`;

export const BATCHES_SQL = `
SELECT id::text AS id, to_char(date_from, 'YYYY-MM-DD') AS "dateFrom", to_char(date_to, 'YYYY-MM-DD') AS "dateTo"
  FROM finance_import_batches ORDER BY id`;
/** Lô có dòng vừa đổi ngày: khoảng ngày lấy lại từ các dòng còn hiệu lực. `$1` id sao kê. */
export const REFRESH_BATCHES_SQL = `
UPDATE finance_import_batches b SET date_from = s.d1, date_to = s.d2
  FROM (SELECT import_batch_id, min(trans_date) AS d1, max(trans_date) AS d2
          FROM cashflow_vouchers_management
         WHERE is_deleted = false AND import_batch_id IN
               (SELECT import_batch_id FROM cashflow_vouchers_management WHERE id = ANY($1::uuid[]))
         GROUP BY 1) s
 WHERE s.import_batch_id = b.id::text`;

export const REVERT_BATCHES_SQL = `
UPDATE finance_import_batches b SET date_from = v."dateFrom", date_to = v."dateTo"
  FROM jsonb_to_recordset($1::jsonb) AS v(id uuid, "dateFrom" date, "dateTo" date) WHERE b.id = v.id`;

export const DELETE_REVERSALS_SQL = `
DELETE FROM finance_netoff_allocations
 WHERE id = ANY($1::uuid[]) AND reversal_of_id IS NOT NULL AND reversed_at IS NULL`;
export const REVERT_NETOFFS_SQL = `
UPDATE finance_netoff_allocations t SET reversed_at = NULL, reverse_reason = NULL, updated_at = v."updatedAt"
  FROM jsonb_to_recordset($1::jsonb) AS v(id uuid, "updatedAt" timestamptz)
 WHERE t.id = v.id AND t.reversed_at IS NOT NULL`;
export const REVERT_VOUCHERS_SQL = `
UPDATE cashflow_vouchers_garage t SET cashflow_management_id = v."managementId", updated_at = v."updatedAt"
  FROM jsonb_to_recordset($1::jsonb) AS v(id uuid, "managementId" uuid, "updatedAt" timestamptz)
 WHERE t.id = v.id AND t.cashflow_management_id IS NULL`;

export const CODE_CHECK_SQL = `
SELECT count(*) FILTER (WHERE substr(voucher_code, 5, 8) <> to_char(trans_date, 'YYYYMMDD')
                           AND id = ANY($1::uuid[]))::int AS "wrongPrefix",
       count(*) FILTER (WHERE trans_date <> (transacted_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date)::int AS "wrongDate"
  FROM cashflow_vouchers_management`;

const digest = (table: string, row = 't::text', where = 'true') =>
  `SELECT md5(string_agg(${row}, '|' ORDER BY t.id)) AS sum FROM ${table} t WHERE ${where}`;
const without = (...columns: string[]) =>
  `(to_jsonb(t) - ARRAY[${columns.map((c) => `'${c}'`).join(', ')}]::text[])::text`;

/** Dữ liệu không được đổi khi sửa: bảng V1, công nợ garage và các cột ngoài phạm vi của bảng V2. */
export const UNTOUCHED_SQL: Readonly<Record<string, string>> = {
  erp_bank_transactions: digest('erp_bank_transactions'),
  erp_invoice_voucher_netoff: digest('erp_invoice_voucher_netoff'),
  kgara_cashflow_vouchers: digest('kgara_cashflow_vouchers'),
  kgara_case_settlements: digest('kgara_case_settlements'),
  finance_invoices: digest('finance_invoices'),
  debts_garage: digest('debts_garage'),
  debt_allocations_garage: digest('debt_allocations_garage'),
  operating_expenses_garage: digest('operating_expenses_garage'),
  cashflow_voucher_case_splits_garage: digest(
    'cashflow_voucher_case_splits_garage',
  ),
  cashflow_vouchers_garage: digest(
    'cashflow_vouchers_garage',
    without('cashflow_management_id', 'updated_at'),
  ),
  cashflow_vouchers_management: digest(
    'cashflow_vouchers_management',
    without(
      'transacted_at',
      'trans_date',
      'efd_date',
      'voucher_code',
      'dedupe_key',
      'updated_at',
    ),
  ),
  finance_netoff_allocations: digest(
    'finance_netoff_allocations',
    without('reversed_at', 'reverse_reason', 'updated_at'),
    't.reversal_of_id IS NULL',
  ),
};

/** Toàn bộ các bảng script ghi, để kiểm hoàn tác trả lại đúng như cũ. */
export const WRITTEN_SQL: Readonly<Record<string, string>> = Object.fromEntries(
  V2_TABLES.map((table) => [table, digest(table)]),
);
