/**
 * Ranh giới V1 (`erp_bank_transactions`) ↔ V2 (`cashflow_vouchers_management`), cùng `id`.
 * V1 lưu `trans_date`/`efd_date`/`created_at` dạng `timestamp` không tz theo UTC; V2 dùng `timestamptz`
 * và `trans_date` là ngày theo giờ VN (cùng công thức màn V1 đang hiển thị).
 * Gỡ cả thư mục `legacy/` khi tắt V1.
 */

const V1_COLUMNS = [
  'source_type',
  'bank_account_id',
  'cash_book_id',
  'branch_id',
  'branch_ids',
  'stt',
  'trans_date',
  'efd_date',
  'debit_amount',
  'credit_amount',
  'balance',
  'description',
  'correspondent_name',
  'is_deleted',
  'import_batch_id',
  'updated_at',
  'correspondent_accounting_account_id',
  'reference_number',
  'seq_no',
  'correspondent_account',
  'correspondent_bank',
  'category_id',
  'cashflow_classification',
  'cashflow_purpose',
  'note',
  'partner_id',
];

const setAll = (cols: string[]) =>
  cols.map((c) => `"${c}" = EXCLUDED."${c}"`).join(',\n    ');

/** V2 → V1: upsert các dòng `$1` (uuid[]) sang `erp_bank_transactions` cùng id. Chạy trong transaction của lệnh ghi V2. */
export const MIRROR_V2_TO_V1_SQL = `
  INSERT INTO erp_bank_transactions (
    "id", "created_at", ${V1_COLUMNS.map((c) => `"${c}"`).join(', ')}
  )
  SELECT
    m.id,
    m.created_at AT TIME ZONE 'UTC',
    m.source_type,
    m.bank_account_id,
    m.cash_book_id,
    m.branch_id,
    m.branch_ids,
    m.stt,
    m.transacted_at AT TIME ZONE 'UTC',
    m.efd_date AT TIME ZONE 'UTC',
    m.debit_amount,
    m.credit_amount,
    m.balance,
    m.description,
    m.correspondent_name,
    m.is_deleted,
    m.import_batch_id,
    now() AT TIME ZONE 'UTC',
    m.correspondent_accounting_account_id,
    m.reference_number,
    m.seq_no,
    m.correspondent_account,
    m.correspondent_bank,
    m.category_id,
    m.cashflow_classification,
    m.cashflow_purpose,
    m.note,
    m.partner_id
  FROM cashflow_vouchers_management m
  WHERE m.id = ANY($1::uuid[])
  ON CONFLICT ("id") DO UPDATE SET
    ${setAll(V1_COLUMNS)}
`;

/** Ngày theo giờ VN của `s.trans_date` V1. */
export const V1_LOCAL_DATE = `(s.trans_date AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Ho_Chi_Minh')::date`;

/** Dòng V1 cần chiếu: id, nguồn, ngày VN và đã có ở V2 chưa (để biết dòng nào cần cấp mã). */
export const V1_PROJECT_CANDIDATES_SQL = `
  SELECT s.id, s.source_type AS "sourceType",
         to_char(${V1_LOCAL_DATE}, 'YYYY-MM-DD') AS "transDate",
         (m.id IS NOT NULL) AS "exists"
    FROM erp_bank_transactions s
    LEFT JOIN cashflow_vouchers_management m ON m.id = s.id
   WHERE s.id = ANY($1::uuid[]) AND s.source_type IN ('BANK', 'CASH')
   ORDER BY s.trans_date, s.stt NULLS LAST, s.id
`;

/** Mọi dòng V1 của một lô import, kể cả dòng đã xóa mềm (để chiếu cả lệnh rollback lô). */
export const V1_IDS_BY_IMPORT_BATCH_SQL = `
  SELECT id FROM erp_bank_transactions WHERE import_batch_id = $1
`;

const V2_SYNCED_FROM_V1 = [
  'is_deleted',
  'branch_id',
  'branch_ids',
  'voucher_type',
  'trans_date',
  'amount',
  'partner_id',
  'note',
  'source_type',
  'bank_account_id',
  'cash_book_id',
  'stt',
  'seq_no',
  'transacted_at',
  'efd_date',
  'reference_number',
  'debit_amount',
  'credit_amount',
  'balance',
  'description',
  'correspondent_name',
  'correspondent_account',
  'correspondent_bank',
  'correspondent_accounting_account_id',
  'category_id',
  'cashflow_classification',
  'cashflow_purpose',
  'import_batch_id',
];

/**
 * V1 → V2: upsert dòng `$1` (uuid[]) với mã `$2` (text[], cùng thứ tự; null với dòng đã có ở V2).
 * Dòng đã có giữ mã, `status`, `source`, `created_by`, `partner_name` của V2; mọi cột dữ liệu lấy theo V1.
 */
export const PROJECT_V1_TO_V2_SQL = `
  INSERT INTO cashflow_vouchers_management AS m (
    "id", "extra_data", "created_at", "updated_at", "voucher_code", "status",
    "payment_method", "partner_name", "source", ${V2_SYNCED_FROM_V1.map((c) => `"${c}"`).join(', ')}
  )
  SELECT
    s.id,
    '{}'::jsonb,
    s.created_at AT TIME ZONE 'UTC',
    now(),
    COALESCE(c.code, e.voucher_code),
    'PAID',
    CASE s.source_type WHEN 'CASH' THEN 'Tiền mặt' ELSE 'Chuyển khoản' END,
    s.correspondent_name,
    CASE WHEN s.import_batch_id IS NOT NULL THEN 'IMPORT' ELSE 'LEGACY' END,
    s.is_deleted,
    COALESCE(s.branch_id, s.branch_ids[1]),
    CASE
      WHEN s.branch_id IS NOT NULL AND NOT (s.branch_id = ANY(s.branch_ids))
        THEN array_prepend(s.branch_id, s.branch_ids)
      ELSE s.branch_ids
    END,
    CASE WHEN s.credit_amount > 0 THEN 'RECEIPT' ELSE 'PAYMENT' END,
    ${V1_LOCAL_DATE},
    ROUND(GREATEST(s.credit_amount, s.debit_amount), 2),
    s.partner_id,
    s.note,
    s.source_type,
    s.bank_account_id,
    s.cash_book_id,
    s.stt,
    s.seq_no,
    s.trans_date AT TIME ZONE 'UTC',
    s.efd_date AT TIME ZONE 'UTC',
    s.reference_number,
    s.debit_amount,
    s.credit_amount,
    s.balance,
    s.description,
    s.correspondent_name,
    s.correspondent_account,
    s.correspondent_bank,
    s.correspondent_accounting_account_id,
    s.category_id,
    s.cashflow_classification,
    s.cashflow_purpose,
    s.import_batch_id
  FROM erp_bank_transactions s
  JOIN unnest($1::uuid[], $2::text[]) AS c(id, code) ON c.id = s.id
  LEFT JOIN cashflow_vouchers_management e ON e.id = s.id
  WHERE s.source_type IN ('BANK', 'CASH')
  ON CONFLICT ("id") DO UPDATE SET
    "updated_at" = now(),
    ${setAll(V2_SYNCED_FROM_V1)}
`;
