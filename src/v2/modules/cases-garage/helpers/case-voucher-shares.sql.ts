/** Phần của từng phiếu thu chi theo phiếu dịch vụ: có dòng chia thì lấy dòng chia, không thì lấy cả phiếu. */
export const CASE_VOUCHER_SHARES_SQL = `
  SELECT s.case_id, s.voucher_id, s.amount
    FROM cashflow_voucher_case_splits_garage s
   WHERE s.is_deleted = false AND s.amount > 0
  UNION ALL
  SELECT v.case_id, v.id, v.amount
    FROM cashflow_vouchers_garage v
   WHERE v.is_deleted = false AND v.case_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM cashflow_voucher_case_splits_garage s2
                      WHERE s2.voucher_id = v.id AND s2.is_deleted = false)`;
