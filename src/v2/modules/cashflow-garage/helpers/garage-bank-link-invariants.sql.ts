/**
 * Bất biến sao kê ↔ phiếu thu chi garage (KINDU-4109). SQL chỉ đọc, dùng cho
 * `scripts/check-garage-bank-link-invariants.ts`.
 *
 * - OVERLINK: tổng phiếu garage còn hiệu lực (không CANCELLED) cùng loại gắn vào một dòng sao kê
 *   lớn hơn số tiền của dòng đó (phiếu thu so với `credit_amount`, phiếu chi so với `debit_amount`).
 * - ON_CANCELLED_CASE: phiếu đã thu/chi (PAID) nằm trên phiếu dịch vụ đã hủy (phiếu gốc đã tách `-CopyN`
 *   thì khoản thu chỉ thuộc bản copy).
 */

/** Dung sai làm tròn khi so tổng phiếu với số tiền dòng sao kê. */
export const OVERLINK_TOLERANCE = 0.5;

export const OVERLINK_SQL = `
SELECT b.id::text AS bank_id,
       v.voucher_type AS voucher_type,
       COALESCE(CASE WHEN v.voucher_type = 'RECEIPT' THEN b.credit_amount ELSE b.debit_amount END, 0)::numeric AS bank_amount,
       SUM(v.amount)::numeric AS linked_amount,
       COUNT(*)::int AS voucher_count,
       STRING_AGG(v.voucher_code, ', ' ORDER BY v.voucher_code) AS voucher_codes
  FROM cashflow_vouchers_garage v
  JOIN cashflow_vouchers_management b ON b.id = v.cashflow_management_id
 WHERE v.status <> 'CANCELLED'
   AND COALESCE(v.is_deleted, false) = false
 GROUP BY b.id, v.voucher_type, b.credit_amount, b.debit_amount
HAVING SUM(v.amount) > COALESCE(CASE WHEN v.voucher_type = 'RECEIPT' THEN b.credit_amount ELSE b.debit_amount END, 0) + ${OVERLINK_TOLERANCE}
 ORDER BY SUM(v.amount) - COALESCE(CASE WHEN v.voucher_type = 'RECEIPT' THEN b.credit_amount ELSE b.debit_amount END, 0) DESC
`;

export const ON_CANCELLED_CASE_SQL = `
SELECT v.voucher_code AS voucher_code,
       v.voucher_type AS voucher_type,
       v.amount::numeric AS amount,
       c.case_code AS case_code
  FROM cashflow_vouchers_garage v
  JOIN cases_garage c ON c.id = v.case_id
 WHERE v.status = 'PAID'
   AND COALESCE(v.is_deleted, false) = false
   AND c.status = 'CANCELLED'
 ORDER BY c.case_code, v.voucher_code
`;

export interface OverlinkRow {
  bank_id: string;
  voucher_type: string;
  bank_amount: string | number;
  linked_amount: string | number;
  voucher_count: number;
  voucher_codes: string;
}

export interface OnCancelledCaseRow {
  voucher_code: string;
  voucher_type: string;
  amount: string | number;
  case_code: string;
}

export interface InvariantReport {
  overlink: Array<OverlinkRow & { surplus: number }>;
  onCancelledCase: OnCancelledCaseRow[];
  overlinkSurplusTotal: number;
  ok: boolean;
}

/** Dựng báo cáo từ hàng kết quả hai truy vấn (hàm thuần, dễ test). */
export function buildInvariantReport(
  overlinkRows: OverlinkRow[],
  onCancelledRows: OnCancelledCaseRow[],
): InvariantReport {
  const overlink = overlinkRows.map((r) => ({
    ...r,
    surplus: Number(r.linked_amount) - Number(r.bank_amount),
  }));
  const overlinkSurplusTotal = overlink.reduce((s, r) => s + r.surplus, 0);
  return {
    overlink,
    onCancelledCase: onCancelledRows,
    overlinkSurplusTotal,
    ok: overlink.length === 0 && onCancelledRows.length === 0,
  };
}
