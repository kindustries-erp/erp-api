/**
 * Chi phí, lãi của vụ việc V1 trong SQL, đã áp quy tắc hoa hồng.
 * `CASE_*` (alias `case`, `gp`): cột lọc, sắp xếp, tổng và lũy kế của danh sách phiếu; NULL khi KGara
 * chưa ghi nhận.
 */
import { caseCostSql, caseProfitSql } from '../utils/kgara-commission.sql';

const REVENUE = 'COALESCE("case"."doanh_thu", "gp"."doanh_thu", 0)';
const HAS_REVENUE =
  '"case"."doanh_thu" IS NOT NULL OR "gp"."doanh_thu" IS NOT NULL';
const RECORDED_COST = 'COALESCE("case"."chi_phi", "gp"."chi_phi")';
const RECORDED_COST_OR_ZERO = 'COALESCE("case"."chi_phi", "gp"."chi_phi", 0)';
/** KGara chưa ghi lãi thì lấy doanh thu trừ chi phí ghi nhận. */
const RECORDED_PROFIT = `COALESCE("case"."loi_nhuan", "gp"."loi_nhuan", CASE WHEN ${HAS_REVENUE} THEN ${REVENUE} - ${RECORDED_COST_OR_ZERO} ELSE NULL END)`;

export const CASE_COST_SQL = caseCostSql(RECORDED_COST, 'case');

/** Số phải trả của phiếu: chi phí KGara ghi nhận, HH chung tạm đứng ngoài công nợ. */
export const CASE_PAYABLE_SQL = RECORDED_COST;

export const CASE_PROFIT_SQL = caseProfitSql(RECORDED_PROFIT, 'case');

/** Lãi dùng cho biên lãi: thiếu số thì tính từ doanh thu, luôn trừ HH chung. */
export const CASE_MARGIN_PROFIT_SQL = caseProfitSql(
  `COALESCE("case"."loi_nhuan", "gp"."loi_nhuan", ${REVENUE} - ${RECORDED_COST_OR_ZERO})`,
  'case',
);

/**
 * Bản của dashboard và checkpoint (alias `c`, `gp`): ưu tiên số lãi gộp, thiếu thì lấy 0.
 * Dùng bên trong SUM, đã áp quy tắc hoa hồng.
 */
export const DASHBOARD_RECORDED_COST = 'COALESCE(gp.chi_phi, c.chi_phi, 0)';

export const DASHBOARD_COST_SQL = caseCostSql(DASHBOARD_RECORDED_COST, 'c');

export const DASHBOARD_PROFIT_SQL = caseProfitSql(
  `COALESCE(gp.loi_nhuan, c.loi_nhuan, COALESCE(gp.doanh_thu, c.doanh_thu, c.tien_co_thue, 0) - ${DASHBOARD_RECORDED_COST}, 0)`,
  'c',
);
