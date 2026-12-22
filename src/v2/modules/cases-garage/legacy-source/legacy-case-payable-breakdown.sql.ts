/**
 * Tách số phải trả của phiếu theo bút toán lãi gộp KGara, cùng quy tắc `summarizeJournal` /
 * `resolveCostBreakdown` (rules/case-money.rules): mỗi bút toán lấy `ChiPhi` (thiếu thì `GiaTriTien`),
 * âm tính là 0; TK 1541 = phụ tùng kho, 1542 = mua ngoài, 1543 = hoa hồng. "Khác" = số phải trả trừ ba
 * khoản đó (gồm bút toán tài khoản khác và phần chênh lệch so với sổ), nên bốn khoản cộng bằng phải trả.
 * Phiếu chưa ghi nhận chi phí hoặc không có bút toán trả null cả bốn. Alias `c` = cases_garage.
 */
import { casePayableCostSql } from '../helpers/case-payable.sql';

/** Như `PAYABLE_SQL` (helpers/case-query.money); đọc thẳng để không vòng import. */
const PAYABLE_SQL = casePayableCostSql('"c"');

/** `journal_items` của dòng lãi gộp mới nhất, nối như `CASE_JOURNAL_SQL` (legacy-case.reader). */
const JOURNAL_SQL = `(SELECT "p"."raw_data" -> 'journal_items' FROM kgara_cases "k" JOIN kgara_gross_profit "p" ON "p"."hd_phieu_dich_vu_id" = "k"."hd_phieu_dich_vu_id" OR ("p"."vu_viec_code" = "k"."so_chung_tu" AND "p"."branch_external_id" = "k"."branch_external_id") WHERE "k"."id" = "c"."id" ORDER BY "p"."updated_at" DESC LIMIT 1)`;

/** Số của một field bút toán: số JSON, hoặc chuỗi số; còn lại null (như `toAmount`). */
const field = (key: string) =>
  `CASE WHEN jsonb_typeof("e" -> '${key}') = 'number' THEN ("e" ->> '${key}')::numeric WHEN ("e" ->> '${key}') ~ '^-?[0-9]+(\\.[0-9]+)?$' THEN ("e" ->> '${key}')::numeric END`;
/** `ChiPhi ?? GiaTriTien`: chỉ lấy `GiaTriTien` khi `ChiPhi` không có hoặc null. */
const AMOUNT = `GREATEST(COALESCE(CASE WHEN jsonb_typeof("e" -> 'ChiPhi') IS NOT NULL AND jsonb_typeof("e" -> 'ChiPhi') <> 'null' THEN ${field('ChiPhi')} ELSE ${field('GiaTriTien')} END, 0), 0)`;
const ACCOUNT = `TRIM(COALESCE("e" ->> 'TaiKhoanNoCode', ''))`;

export const PAYABLE_ACCOUNTS = {
  parts: '1541',
  outsource: '1542',
  commission: '1543',
} as const;
const ACCOUNT_LIST = Object.values(PAYABLE_ACCOUNTS)
  .map((a) => `'${a}'`)
  .join(', ');

const sumOf = (accounts: string) =>
  `COALESCE(SUM(${AMOUNT}) FILTER (WHERE ${ACCOUNT} IN (${accounts})), 0)`;

/** Một biểu thức trên các bút toán của phiếu; không có bút toán hoặc chưa có chi phí thì null. */
const overJournal = (expr: string) =>
  `CASE WHEN "c"."cost" IS NOT NULL THEN (SELECT CASE WHEN COUNT(*) = 0 THEN NULL ELSE CAST(${expr} AS numeric(18,2)) END FROM (SELECT ${JOURNAL_SQL} AS "j") "jj" CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof("jj"."j") = 'array' THEN "jj"."j" ELSE '[]'::jsonb END) "e") END`;

export const PAYABLE_PARTS_SQL = overJournal(
  sumOf(`'${PAYABLE_ACCOUNTS.parts}'`),
);
export const PAYABLE_OUTSOURCE_SQL = overJournal(
  sumOf(`'${PAYABLE_ACCOUNTS.outsource}'`),
);
export const PAYABLE_COMMISSION_SQL = overJournal(
  sumOf(`'${PAYABLE_ACCOUNTS.commission}'`),
);
export const PAYABLE_OTHER_SQL = overJournal(
  `${PAYABLE_SQL} - ${sumOf(ACCOUNT_LIST)}`,
);

/** Một truy vấn gộp cho cả trang: `$1` = mảng id vụ việc; phiếu không tách được không có dòng. */
export const CASE_PAYABLE_SPLIT_ROWS_SQL = `SELECT "x".* FROM (SELECT "c"."id" AS "caseId", CAST(${PAYABLE_PARTS_SQL} AS float8) AS "parts", CAST(${PAYABLE_OUTSOURCE_SQL} AS float8) AS "outsource", CAST(${PAYABLE_COMMISSION_SQL} AS float8) AS "commission", CAST(${PAYABLE_OTHER_SQL} AS float8) AS "other" FROM cases_garage "c" WHERE "c"."id" = ANY($1::uuid[])) "x" WHERE "x"."parts" IS NOT NULL`;

export interface CasePayableSplit {
  parts: number;
  outsource: number;
  commission: number;
  other: number;
}
