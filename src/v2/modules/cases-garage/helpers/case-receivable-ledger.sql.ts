/**
 * Còn phải thu và Thu dư theo sổ công nợ V2 (`debts_garage`), tính trên từng khoản rồi cộng.
 * Cùng quy tắc với `rules/case-receivable-ledger.rules.ts`; sửa một bên phải sửa bên kia.
 */
import { MONEY_TOLERANCE } from '../rules/case-money.rules';
import { CASE_SETTLEMENT_LINES_SQL } from './case-voucher-lines.sql';
import { RECEIVABLE_DEBT_WHERE } from './case-native-settlement.sql';

/** Phần còn nợ, phần dư của một khoản; không bù sang khoản khác. */
const LINE_OUTSTANDING = `GREATEST(d.original_amount - d.settled_amount, 0)`;
const LINE_OVER = `GREATEST(d.settled_amount - GREATEST(d.original_amount, 0), 0)`;
const INSURER_LINE = `d.party_type = 'INSURER'`;

const sumWhen = (condition: string, value: string) =>
  `SUM(CASE WHEN ${condition} THEN ${value} ELSE 0 END)`;

/** Tổng sổ nợ theo từng phiếu trong danh sách `$1` (uuid[]); phiếu không có khoản nợ thì không có dòng. */
export const RECEIVABLE_LEDGER_BY_CASE_SQL = `
SELECT d.case_id AS "caseId", cg.origin = 'NATIVE' AS "native",
  SUM(d.original_amount) AS "original", SUM(d.settled_amount) AS "settled",
  ${sumWhen(INSURER_LINE, 'd.original_amount')} AS "insurerOriginal",
  ${sumWhen(INSURER_LINE, 'd.settled_amount')} AS "insurerSettled",
  SUM(${LINE_OVER}) AS "overCollected",
  ${sumWhen(INSURER_LINE, LINE_OVER)} AS "insurerOverCollected",
  ${sumWhen(`NOT (${INSURER_LINE})`, LINE_OUTSTANDING)} AS "customerOutstanding",
  ${sumWhen(INSURER_LINE, LINE_OUTSTANDING)} AS "insurerOutstanding"
FROM debts_garage d
JOIN cases_garage cg ON cg.id = d.case_id
WHERE d.case_id = ANY($1) AND ${RECEIVABLE_DEBT_WHERE}
GROUP BY d.case_id, cg.origin`;

/** Số cần đọc từ sổ nợ của phiếu `c` (alias cases_garage), chỉ dùng qua `ledgerFirstSql`. */
export const LEDGER_VALUE = {
  outstanding: `SUM(${LINE_OUTSTANDING})`,
  overCollected: `SUM(${LINE_OVER})`,
  customerOutstanding: sumWhen(`NOT (${INSURER_LINE})`, LINE_OUTSTANDING),
  insurerOutstanding: sumWhen(INSURER_LINE, LINE_OUTSTANDING),
} as const;

/**
 * Một dòng gồm `paid` (đã thu cả phiếu) và `side` (đã thu một bên) của phiếu `c`, đọc nguồn thu đúng một lần.
 * Cùng nguồn với `PAID_SQL`: phiếu NATIVE đọc sổ nợ, phiếu KGara đọc phiếu thu chi V2 theo người trả.
 */
export const payerReceiptsSourceSql = (insurer: boolean): string =>
  `(SELECT COALESCE(SUM(r.amount), 0) AS "paid", COALESCE(SUM(r.amount) FILTER (WHERE r.insurer = ${insurer}), 0) AS "side" FROM (` +
  `SELECT st.amount, COALESCE(st.payer_type, '') = 'BH' AS insurer FROM ${CASE_SETTLEMENT_LINES_SQL} st ` +
  `WHERE st.case_id = "c"."id" AND st.settlement_type = 'RECEIPT' AND "c"."origin" <> 'NATIVE' ` +
  `UNION ALL SELECT d.settled_amount, ${INSURER_LINE} FROM debts_garage d ` +
  `WHERE d.case_id = "c"."id" AND "c"."origin" = 'NATIVE' AND ${RECEIVABLE_DEBT_WHERE}) r)`;

/**
 * Số theo sổ nợ khi sổ khớp tổng phiếu và khớp số đã thu; không thì `whole`.
 * `sourceSql` là bảng một dòng có cột `paid`, chỉ đặt một lần: lặp lại nguồn đã thu thì chi phí ước lượng của danh sách vượt ngưỡng JIT,
 * Postgres biên dịch mất vài giây dù truy vấn chỉ chạy vài chục mili giây.
 */
export function ledgerFirstSql(
  value: string,
  totalSql: string,
  sourceSql: string,
  whole: string,
): string {
  return (
    `(SELECT COALESCE((SELECT ${value} FROM debts_garage d WHERE d.case_id = "c"."id" AND ${RECEIVABLE_DEBT_WHERE} ` +
    `HAVING COUNT(*) > 0 AND ABS(SUM(d.original_amount) - ${totalSql}) <= ${MONEY_TOLERANCE} ` +
    `AND ABS(SUM(d.settled_amount) - "lp"."paid") <= ${MONEY_TOLERANCE}), ${whole}) ` +
    `FROM ${sourceSql} "lp")`
  );
}
