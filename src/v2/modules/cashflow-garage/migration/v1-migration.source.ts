import type { EntityManager } from 'typeorm';

/**
 * Đọc dữ liệu tiền garage của V1 (`kgara_*`) cho script migrate một lần (KINDU-4961). Chỉ script
 * `migrate-garage-v1-to-v2.ts` dùng; app V2 không đọc các bảng này (`legacy-boundary.spec.ts`).
 * Ngày và tiền ép sang text trong SQL để không lệch múi giờ hay làm tròn.
 */

/** Phiếu thu chi V1, kèm bên trả của settlement (1 phiếu ↔ tối đa 1 settlement) và chi nhánh của vụ việc. */
export interface V1VoucherRow {
  id: string;
  voucher_code: string;
  voucher_type: 'RECEIPT' | 'PAYMENT';
  amount: string;
  trans_date: string;
  case_id: string | null;
  /** Id giao dịch ngân hàng V1, trùng id dòng `cashflow_vouchers_management`. */
  bank_transaction_id: string | null;
  note: string | null;
  created_by: string | null;
  created_at: Date;
  updated_at: Date;
  license_plate: string | null;
  payment_method: string | null;
  partner_name: string | null;
  payment_content: string | null;
  payment_status: string | null;
  is_auto_commission: boolean | null;
  is_auto_expected: boolean | null;
  pnl_period_year: number | null;
  pnl_period_month: number | null;
  pnl_commission_type: string | null;
  pnl_commission_anchor_id: string | null;
  qr_company_account_id: string | null;
  qr_bank_bin: string | null;
  qr_bank_code: string | null;
  qr_account_number: string | null;
  qr_account_name: string | null;
  qr_transfer_content: string | null;
  settlement_payer_type: string | null;
  case_branch_external_id: string | null;
  case_branch_id: string | null;
}

export const V1_VOUCHERS_SQL = `
  SELECT v.id, v.voucher_code, v.voucher_type, v.amount::text AS amount, v.trans_date::text AS trans_date,
         v.case_id, v.erp_bank_transaction_id AS bank_transaction_id, v.note, v.created_by, v.created_at, v.updated_at,
         v.license_plate, v.payment_method, v.partner_name, v.payment_content, v.payment_status,
         v.is_auto_commission, v.is_auto_expected, v.pnl_period_year, v.pnl_period_month,
         v.pnl_commission_type, v.pnl_commission_anchor_id, v.qr_company_account_id, v.qr_bank_bin,
         v.qr_bank_code, v.qr_account_number, v.qr_account_name, v.qr_transfer_content,
         s.payer_type AS settlement_payer_type,
         k.branch_external_id AS case_branch_external_id,
         c.branch_id AS case_branch_id
  FROM kgara_cashflow_vouchers v
  LEFT JOIN LATERAL (
    SELECT payer_type FROM kgara_case_settlements
    WHERE cashflow_voucher_id = v.id ORDER BY created_at, id LIMIT 1
  ) s ON true
  LEFT JOIN kgara_cases k ON k.id = v.case_id
  LEFT JOIN cases_garage c ON c.id = v.case_id
  ORDER BY v.created_at, v.id`;

/** Chi phí V1. Dòng có `source_cashflow_voucher_id` do luồng phiếu chi V2 tự sinh lại, không chép. */
export interface V1OpexRow {
  id: string;
  period_year: number;
  period_month: number;
  category_key: string;
  category_name: string;
  amount: string;
  oj_amount: string | null;
  note: string | null;
  created_by: string | null;
  created_at: Date;
  updated_at: Date;
  recurrence_type: string | null;
  recurrence_until_year: number | null;
  recurrence_until_month: number | null;
  recurrence_anchor_id: string | null;
  source_cashflow_voucher_id: string | null;
}

export const V1_OPEX_SQL = `
  SELECT id, period_year, period_month, category_key, category_name, amount::text AS amount,
         oj_amount::text AS oj_amount, note, created_by, created_at, updated_at, recurrence_type,
         recurrence_until_year, recurrence_until_month, recurrence_anchor_id, source_cashflow_voucher_id
  FROM kgara_operating_expenses
  ORDER BY created_at, id`;

/**
 * Chép field ERP của vụ việc (phân loại, danh mục, cờ loại trừ, ghi chú) từ V1 sang `cases_garage` một lần.
 * Trả số dòng đổi. Chỉ đổi dòng khác giá trị nên chạy lại không đổi gì.
 */
export const V1_CASE_FIELDS_SQL = `
  WITH changed AS (
    UPDATE cases_garage c SET
      classification = k.classification,
      classification_manually_cleared = COALESCE(k.classification_manually_cleared, false),
      category_id = k.category_id,
      exclude_from_reports = COALESCE(k.exclude_from_reports, false),
      exclude_from_debt = COALESCE(k.exclude_from_debt, false),
      internal_notes = NULLIF(k.erp_notes, ''),
      updated_at = now()
    FROM kgara_cases k
    WHERE k.id = c.id AND (
      c.classification IS DISTINCT FROM k.classification
      OR c.classification_manually_cleared IS DISTINCT FROM COALESCE(k.classification_manually_cleared, false)
      OR c.category_id IS DISTINCT FROM k.category_id
      OR c.exclude_from_reports IS DISTINCT FROM COALESCE(k.exclude_from_reports, false)
      OR c.exclude_from_debt IS DISTINCT FROM COALESCE(k.exclude_from_debt, false)
      OR NULLIF(c.internal_notes, '') IS DISTINCT FROM NULLIF(k.erp_notes, ''))
    RETURNING c.id)
  SELECT COUNT(*)::int AS n FROM changed`;

/** Tổng theo loại và trạng thái (trạng thái trống của V1 = PAID), để đối chiếu số phiếu và tiền. */
export const V1_VOUCHER_TOTALS_SQL = `
  SELECT voucher_type AS type, COALESCE(payment_status, 'PAID') AS status,
         COUNT(*)::int AS n, SUM(amount)::text AS amount
  FROM kgara_cashflow_vouchers GROUP BY 1, 2`;

/** Tiền V1 đã trừ công nợ theo vụ việc: thu theo bên trả, chi. */
export const V1_CASE_SETTLED_SQL = `
  SELECT s.case_id::text AS case_id, MAX(k.so_chung_tu) AS case_code,
         SUM(s.amount) FILTER (WHERE s.settlement_type = 'RECEIPT' AND s.payer_type <> 'BH')::text AS kh,
         SUM(s.amount) FILTER (WHERE s.settlement_type = 'RECEIPT' AND s.payer_type = 'BH')::text AS bh,
         SUM(s.amount) FILTER (WHERE s.settlement_type = 'PAYMENT')::text AS paid
  FROM kgara_case_settlements s
  LEFT JOIN kgara_cases k ON k.id = s.case_id
  WHERE s.case_id IS NOT NULL
  GROUP BY s.case_id`;

export const loadV1Vouchers = (m: EntityManager) =>
  m.query(V1_VOUCHERS_SQL) as Promise<V1VoucherRow[]>;

export const loadV1Opex = (m: EntityManager) =>
  m.query(V1_OPEX_SQL) as Promise<V1OpexRow[]>;
