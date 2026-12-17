import { paidAdjustmentSql } from '../utils/kgara-commission.sql';

/**
 * Join gộp tổng cấn trừ PAYMENT theo vụ việc (alias "pay").
 * Gộp trước khi join để không nhân bản dòng; cần alias "c" của kgara_cases.
 */
export const PAYMENT_BY_CASE_JOIN = `LEFT JOIN (
  SELECT "case_id", SUM("amount")::numeric AS "paid"
  FROM "kgara_case_settlements"
  WHERE "settlement_type" = 'PAYMENT' AND "case_id" IS NOT NULL
  GROUP BY "case_id"
) "pay" ON "pay"."case_id" = "c"."id"`;

export interface PayableSqlExprs {
  /** Tổng đã chi (PAYMENT) của vụ việc, 0 nếu chưa có. */
  paidExpr: string;
  /** Còn phải trả của MỘT vụ việc = max(0, chi phí - đã chi); trả dư không bù sang vụ khác. */
  balanceExpr: string;
  /** Chỉ giữ dòng có chi phí > 0. Vụ chi phí 0 dù có khoản đã chi cũng không tính (khớp sổ nợ v2). */
  hasPayableCondition: string;
}

export function buildPayableExprs(costExpr: string): PayableSqlExprs {
  const paidExpr = 'COALESCE("pay"."paid", 0)::numeric';
  return {
    paidExpr,
    balanceExpr: `GREATEST(${costExpr} - ${paidExpr}, 0)`,
    hasPayableCondition: `(${costExpr} > 0)`,
  };
}

/**
 * Phải trả của màn công nợ V1: chi phí KGara ghi nhận (đã gồm HH môi giới, giám định viên; HH chung
 * tạm đứng ngoài công nợ); đã chi cộng phiếu chi 2 loại đó và khoản ghi nhận từ dữ liệu cũ, trừ phần
 * chi thường vượt phần NCC ở phiếu đã tách dòng hoa hồng.
 * Cần alias "c" và `PAYMENT_BY_CASE_JOIN`.
 */
export function buildCasePayableExprs(
  recordedCostExpr: string,
): PayableSqlExprs & { costExpr: string } {
  const costExpr = `(${recordedCostExpr})::numeric`;
  const base = buildPayableExprs(costExpr);
  const paidExpr = `(${base.paidExpr} + ${paidAdjustmentSql('c', costExpr)})::numeric`;
  return {
    ...base,
    costExpr,
    paidExpr,
    balanceExpr: `GREATEST(${costExpr} - ${paidExpr}, 0)`,
  };
}
