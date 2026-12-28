import type { CashflowVoucherCaseSplitRow } from '../dto/cashflow-voucher-garage.types';

/**
 * Dòng chia của một phiếu ($1 = voucher_id) kèm mã phiếu DV, biển số, doanh thu (tổng có thuế) và
 * số còn phải thu / còn phải trả NCC hiện tại của phiếu DV (bỏ khoản nợ VOID, đã xóa).
 */
export const VOUCHER_CASE_SPLITS_SQL = `
  SELECT s.id, s.case_id, s.amount, s.other_amount, s.other_note, s.debt_lines, cg.case_code, cg.license_plate,
         cg.total_amount_with_tax,
         (coalesce(cg.quote_detail ->> 'hasVatInvoice', '') = 'true'
           OR coalesce(cg.quote_detail ->> 'wantsInvoice', '') = 'true') AS has_invoice,
         COALESCE((SELECT sum(d.balance_amount) FROM debts_garage d
                    WHERE d.case_id = s.case_id AND d.direction = 'RECEIVABLE'
                      AND d.is_deleted = false AND d.status <> 'VOID'), 0) AS receivable_balance,
         COALESCE((SELECT sum(d.balance_amount) FROM debts_garage d
                    WHERE d.case_id = s.case_id AND d.direction = 'PAYABLE'
                      AND d.party_type = 'SUPPLIER'
                      AND d.is_deleted = false AND d.status <> 'VOID'), 0) AS payable_balance
  FROM cashflow_voucher_case_splits_garage s
  LEFT JOIN cases_garage cg ON cg.id = s.case_id
  WHERE s.voucher_id = $1 AND s.is_deleted = false
  ORDER BY s.sort_order, s.created_at`;

/** Phần của phiếu dịch vụ $2 trong các phiếu thu chi $1 (chỉ phiếu có dòng chia). */
export const VOUCHER_CASE_SHARES_SQL = `
  SELECT s.voucher_id AS "voucherId", s.amount::float8 AS amount,
         s.other_amount::float8 AS "otherAmount", s.other_note AS "otherNote"
  FROM cashflow_voucher_case_splits_garage s
  WHERE s.voucher_id = ANY($1::uuid[]) AND s.case_id = $2 AND s.is_deleted = false`;

export interface VoucherCaseSplitSqlRow {
  id: string;
  case_id: string;
  amount: string | number;
  other_amount?: string | number | null;
  other_note?: string | null;
  debt_lines?: CashflowVoucherCaseSplitRow['debtLines'];
  has_invoice?: boolean | null;
  case_code: string | null;
  license_plate: string | null;
  total_amount_with_tax: string | number | null;
  receivable_balance: string | number;
  payable_balance: string | number;
}

const num = (v: string | number | null | undefined): number =>
  v == null ? 0 : Number(v);

export const toCaseSplitRow = (
  r: VoucherCaseSplitSqlRow,
): CashflowVoucherCaseSplitRow => ({
  id: r.id,
  caseId: r.case_id,
  caseCode: r.case_code,
  licensePlate: r.license_plate,
  amount: num(r.amount),
  otherAmount: num(r.other_amount),
  otherNote: r.other_note ?? null,
  revenue: num(r.total_amount_with_tax),
  receivableBalance: num(r.receivable_balance),
  payableBalance: num(r.payable_balance),
  debtLines: r.debt_lines ?? null,
  hasInvoice: !!r.has_invoice,
});
