/**
 * Một cửa đọc tiền đã thu, đã chi theo vụ việc của V2: phiếu thu chi `cashflow_vouchers_garage` đã thu chi (PAID),
 * phiếu chia nhiều phiếu dịch vụ tính theo dòng chia. Số hiển thị, lọc và sắp xếp phải cùng đọc ở đây.
 */

/** Nội dung chi không trừ công nợ vụ việc: hoa hồng và chi phí trực tiếp (cùng quy tắc `isDebtOffsetPayment` của V1). */
export const NON_DEBT_PAYMENT_CONTENTS: readonly string[] = [
  '4. HHBH',
  '5. HH Bán hàng',
  '5. HHNV',
  '6. HH Xưởng',
  '6. HH Thưởng',
  '6.1. HH môi giới',
  '6.2. HH giám định viên',
  '6.3. HH chung',
  '8. Vật tư tiêu hao',
  '10. Vật tư tiêu hao',
  '12. Chi ngoài phiếu dịch vụ',
];

/** Nội dung có hậu tố tự do vẫn là hoa hồng. */
const COMMISSION_CONTENT_PATTERNS = [
  '4. HHBH%',
  '%HH Bán hàng%',
  '%HH Xưởng%',
  '%HH Thưởng%',
];

const quote = (v: string) => `'${v}'`;

/** SQL nhúng vào biểu thức lọc, sắp xếp nên gộp về một dòng. */
const oneLine = (sql: string) => sql.replace(/\s*\n\s*/g, ' ');

const DEBT_PAYMENT_SQL = `NOT (COALESCE(v.payment_content, '') IN (${NON_DEBT_PAYMENT_CONTENTS.map(quote).join(', ')})
  OR COALESCE(v.payment_content, '') LIKE ANY (ARRAY[${COMMISSION_CONTENT_PATTERNS.map(quote).join(', ')}]))`;

const PAID = `v.is_deleted = false AND v.status = 'PAID'`;

const columns = (caseId: string, amount: string) =>
  `v.id, ${caseId} AS case_id, v.voucher_type AS settlement_type, ${amount} AS amount,
   v.payment_content, v.payer_type, v.payment_method, v.trans_date, v.partner_name, v.note, v.voucher_code,
   v.cashflow_management_id, v.created_at`;

/**
 * Mọi dòng phiếu đã thu chi theo vụ việc. `UNION ALL` hai nhánh để điều kiện `case_id` đẩy xuống được index.
 */
export const CASE_PAID_VOUCHER_LINES_SQL =
  oneLine(`(SELECT ${columns('v.case_id', 'v.amount')}
  FROM cashflow_vouchers_garage v
  WHERE ${PAID} AND v.case_id IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM cashflow_voucher_case_splits_garage x WHERE x.voucher_id = v.id AND x.is_deleted = false)
  UNION ALL
  SELECT ${columns('sp.case_id', 'sp.amount')}
  FROM cashflow_voucher_case_splits_garage sp
  JOIN cashflow_vouchers_garage v ON v.id = sp.voucher_id
  WHERE ${PAID} AND sp.is_deleted = false AND sp.amount > 0)`);

/** Tổng tiền phiếu thu đã thu của một vụ việc ($1). */
export const CASE_RECEIVED_SQL = `SELECT COALESCE(SUM(l.amount), 0) AS amount FROM ${CASE_PAID_VOUCHER_LINES_SQL} l
  WHERE l.case_id = $1 AND l.settlement_type = 'RECEIPT'`;

/** Dự thu (phiếu thu dự kiến) và dự chi (phiếu chi chờ duyệt, đã duyệt) theo vụ việc ($1 = mảng id). */
export const CASE_EXPECTED_VOUCHERS_SQL = `SELECT l.case_id AS id,
  COALESCE(SUM(l.amount) FILTER (WHERE l.voucher_type = 'RECEIPT' AND l.status = 'EXPECTED'), 0) AS "expectedIn",
  COALESCE(SUM(l.amount) FILTER (WHERE l.voucher_type = 'PAYMENT' AND l.status IN ('PENDING', 'APPROVED')), 0) AS "plannedOut"
  FROM (
    SELECT v.case_id, v.amount, v.voucher_type, v.status FROM cashflow_vouchers_garage v
    WHERE v.case_id = ANY($1::uuid[]) AND v.is_deleted = false
      AND NOT EXISTS (SELECT 1 FROM cashflow_voucher_case_splits_garage x WHERE x.voucher_id = v.id AND x.is_deleted = false)
    UNION ALL
    SELECT sp.case_id, sp.amount, v.voucher_type, v.status FROM cashflow_voucher_case_splits_garage sp
    JOIN cashflow_vouchers_garage v ON v.id = sp.voucher_id AND v.is_deleted = false
    WHERE sp.case_id = ANY($1::uuid[]) AND sp.is_deleted = false
  ) l
  GROUP BY l.case_id`;

/** Dòng cấn trừ của vụ việc: mọi phiếu thu, và phiếu chi trừ công nợ. */
export const CASE_SETTLEMENT_LINES_SQL =
  oneLine(`(SELECT * FROM ${CASE_PAID_VOUCHER_LINES_SQL} v
  WHERE v.settlement_type = 'RECEIPT' OR ${DEBT_PAYMENT_SQL})`);
