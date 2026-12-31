import { internalPaymentAppliedSql } from '../rules/internal-payment.rules';

/**
 * Số phải trả của một dòng `cases_garage` trong SQL: chi phí trừ HH chung đang nằm trong chi phí.
 * Cùng quy tắc với `generalCommissionInCost` ở `rules/case-commission.rules.ts`.
 */
export const casePayableCostSql = (alias: string): string =>
  `(${alias}."cost" - CASE WHEN jsonb_exists(${alias}."overrides", 'cost') AND NOT ${internalPaymentAppliedSql(alias)} THEN 0 ELSE ${alias}."kgara_commission_amount" END)`;
