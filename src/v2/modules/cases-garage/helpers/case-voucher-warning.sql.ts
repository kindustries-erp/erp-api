/**
 * Bản SQL của `rules/case-voucher-warning.rules.ts` để lọc và đếm cảnh báo trên danh sách. Alias `c` = cases_garage.
 * Sửa một bên phải sửa bên kia.
 */
import { MONEY_TOLERANCE } from '../rules/case-money.rules';
import { CaseVoucherWarning } from '../rules/case-voucher-warning.rules';

const TABLE = '"cashflow_vouchers_garage"';
const OF_CASE = `"v"."case_id" = "c"."id" AND "v"."is_deleted" = false`;
const REAL = `"v"."status" NOT IN ('EXPECTED', 'CANCELLED')`;
const TOTAL = 'COALESCE("c"."total_amount_with_tax", 0)';

export const VOUCHER_WARNING_SQL: Record<CaseVoucherWarning, string> = {
  [CaseVoucherWarning.SUSPECT_VOUCHER_DUPLICATE]: `EXISTS (SELECT 1 FROM ${TABLE} "v" WHERE ${OF_CASE} AND ${REAL} GROUP BY "v"."voucher_type", "v"."amount", "v"."trans_date" HAVING COUNT(*) >= 2)`,
  [CaseVoucherWarning.SUSPECT_VOUCHER_PAYMENT_EQUALS_RECEIVABLE]: `(${TOTAL} > 0 AND EXISTS (SELECT 1 FROM ${TABLE} "v" WHERE ${OF_CASE} AND ${REAL} AND "v"."voucher_type" = 'PAYMENT' AND "v"."amount" > 0 AND ABS("v"."amount" - ${TOTAL}) <= ${MONEY_TOLERANCE}))`,
  [CaseVoucherWarning.SUSPECT_VOUCHER_RECEIPT_OVER]: `((SELECT COALESCE(SUM("v"."amount"), 0) FROM ${TABLE} "v" WHERE ${OF_CASE} AND ${REAL} AND "v"."voucher_type" = 'RECEIPT') - ${TOTAL} > ${MONEY_TOLERANCE})`,
  [CaseVoucherWarning.SUSPECT_VOUCHER_ON_CANCELLED_CASE]: `("c"."status" = 'CANCELLED' AND EXISTS (SELECT 1 FROM ${TABLE} "v" WHERE ${OF_CASE} AND "v"."status" <> 'CANCELLED'))`,
};

/** Phiếu thu chi (chưa xóa mềm) của các phiếu DV, đủ cột cho hàm thuần. Tham số `$1` = mảng id. */
export const CASE_VOUCHER_ROWS_SQL = `SELECT "v"."id", "v"."case_id" AS "caseId", "v"."voucher_type" AS "voucherType", "v"."status", "v"."amount", to_char("v"."trans_date", 'YYYY-MM-DD') AS "transDate" FROM ${TABLE} "v" WHERE "v"."case_id" = ANY($1::uuid[]) AND "v"."is_deleted" = false`;
