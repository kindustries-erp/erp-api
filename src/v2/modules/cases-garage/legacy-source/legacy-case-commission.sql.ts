/**
 * Hoa hồng theo đơn đã trả mà cấn trừ PAYMENT không chứa: phiếu chi 6.1, 6.2 đã chi và khoản trả ngoài
 * ghi nhận từ dữ liệu cũ. Đây là nơi tính DUY NHẤT của V2 (số trên dòng, lọc, sắp, tổng); kết quả phải
 * bằng bản V1 (cùng bộ ca `kgara-commission.cases.ts`; spec parity trên DB đã bỏ 2026-12-22 khi KGara ngừng). Alias `c` = cases_garage.
 *
 * Mỗi loại, chặn trên bằng phần còn lại sau khoản `WITHIN_PAID` (đã nằm trong tiền chi thường):
 * min(phiếu chi + `OUTSIDE`, hoa hồng − min(`WITHIN_PAID`, hoa hồng)). HH chung tạm không vào công nợ.
 * Chi phí đã sửa đè ở V2 thì phiếu chỉ còn một khoản phải trả, không cộng gì.
 */
import {
  CASE_PAYABLE_COMMISSIONS,
  COMMISSION_AMOUNT_PATTERN,
} from '../rules/case-commission.rules';
import { casePayableCostSql } from '../helpers/case-payable.sql';
import { CASE_PAID_VOUCHER_LINES_SQL } from '../helpers/case-voucher-lines.sql';
import { legacySettledSumSql } from './legacy-case.sql';

const KINDS_SQL = CASE_PAYABLE_COMMISSIONS.map(
  (k) => `('${k.settlementType}', '${k.rawKey}', '${k.voucherContent}')`,
).join(', ');

const DUE_SQL = `CASE WHEN (ck.raw_data ->> k.raw_key) ~ '${COMMISSION_AMOUNT_PATTERN}' THEN (ck.raw_data ->> k.raw_key)::numeric ELSE 0 END`;

const settledSql = (method: 'WITHIN_PAID' | 'OUTSIDE') =>
  `COALESCE((SELECT SUM(cs.amount) FROM commission_settlements_garage cs WHERE cs.case_id = h.case_id AND cs.commission_type = h.kind AND cs.method = '${method}' AND cs.is_deleted = false), 0)`;

const VOUCHERS_SQL = `COALESCE((SELECT SUM(cv.amount) FROM ${CASE_PAID_VOUCHER_LINES_SQL} cv WHERE cv.case_id = h.case_id AND cv.settlement_type = 'PAYMENT' AND cv.payment_content = h.content), 0)`;

const ADDED_SQL = `GREATEST(LEAST(${VOUCHERS_SQL} + ${settledSql('OUTSIDE')}, h.due - LEAST(${settledSql('WITHIN_PAID')}, h.due)), 0)`;

export const LEGACY_COMMISSION_PAID_SQL = `(CASE WHEN "c"."status" = 'COMPLETED' AND NOT jsonb_exists("c"."overrides", 'cost') THEN COALESCE((SELECT SUM(${ADDED_SQL}) FROM (SELECT ck.id AS case_id, k.kind, k.content, ${DUE_SQL} AS due FROM kgara_cases ck CROSS JOIN (VALUES ${KINDS_SQL}) AS k(kind, raw_key, content) WHERE ck.id = "c"."id") h WHERE h.due > 0), 0) ELSE 0 END)`;

const LINES_FROM = `FROM debts_garage dg WHERE dg.case_id = "c"."id" AND dg.direction = 'PAYABLE' AND dg.party_type IN ('COMMISSION_BROKER', 'COMMISSION_ASSESSOR') AND dg.status <> 'VOID' AND dg.is_deleted = false`;

/** Khoản `WITHIN_PAID` của từng dòng hoa hồng, tối đa bằng số trên dòng. */
const WITHIN_LINES_SQL = `COALESCE((SELECT SUM(LEAST(COALESCE((SELECT SUM(ws.amount) FROM commission_settlements_garage ws WHERE ws.case_id = dg.case_id AND ws.commission_type = CASE dg.party_type WHEN 'COMMISSION_BROKER' THEN 'BROKER' ELSE 'ASSESSOR' END AND ws.method = 'WITHIN_PAID' AND ws.is_deleted = false), 0), dg.original_amount)) ${LINES_FROM}), 0)`;

const SUPPLIER_PART_SQL = `GREATEST(${casePayableCostSql('"c"')} - COALESCE((SELECT SUM(dg.original_amount) ${LINES_FROM}), 0), 0)`;

const EXCESS_SQL = `GREATEST(COALESCE(${legacySettledSumSql('PAYMENT')}, 0) - ${WITHIN_LINES_SQL} - ${SUPPLIER_PART_SQL}, 0)`;

/**
 * "Chi vượt phần NCC": phiếu đã tách dòng hoa hồng trên sổ nợ thì tiền chi thường chỉ tính là đã chi
 * tới phần NCC; phần vượt không cấn sang hoa hồng. Phiếu chưa tách trả 0. Cùng quy tắc với bản V1,
 * chung bộ ca `kgara-supplier-excess.cases.ts`.
 */
export const LEGACY_SUPPLIER_EXCESS_SQL = `(CASE WHEN "c"."status" = 'COMPLETED' AND "c"."cost" IS NOT NULL AND NOT jsonb_exists("c"."overrides", 'cost') AND EXISTS (SELECT 1 ${LINES_FROM}) THEN ${EXCESS_SQL} ELSE 0 END)`;

/** Số cộng vào tổng cấn trừ PAYMENT để ra "đã chi"; có thể âm. */
export const LEGACY_PAID_ADJUSTMENT_SQL = `(${LEGACY_COMMISSION_PAID_SQL} - ${LEGACY_SUPPLIER_EXCESS_SQL})`;

/** Chỉ trả về vụ việc có ít nhất một số lớn hơn 0. `$1` là mảng id. */
export const LEGACY_PAID_EXTRAS_BY_CASE_SQL = `SELECT * FROM (SELECT "c"."id" AS "caseId", ${LEGACY_COMMISSION_PAID_SQL} AS "commissionPaid", ${LEGACY_SUPPLIER_EXCESS_SQL} AS "supplierExcess" FROM cases_garage "c" WHERE "c"."id" = ANY($1)) x WHERE x."commissionPaid" > 0 OR x."supplierExcess" > 0`;
