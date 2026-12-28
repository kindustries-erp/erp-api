/**
 * Biểu thức SQL của các số tiền DẪN XUẤT, cùng quy tắc với `rules/` để lọc, sắp xếp
 * và dòng tổng khớp số đang hiển thị. Alias `c` = cases_garage.
 */
import {
  LEGACY_PAID_ADJUSTMENT_SQL,
  LEGACY_SUPPLIER_EXCESS_SQL,
} from '../legacy-source/legacy-case-commission.sql';
import {
  LEGACY_DUPLICATE_RECEIPT_SQL,
  legacyHasPaymentOfSql,
  legacyPayerReceiptSumSql,
  legacySettledSumSql,
} from '../legacy-source/legacy-case.sql';
import { VN_TIME_ZONE } from '@/v2/core/platform/base/helpers/vn-time.util';
import { CaseReadWarning } from '../rules/case-settlement.rules';
import { casePayableCostSql } from './case-payable.sql';
import {
  LEDGER_VALUE,
  ledgerFirstSql,
  payerReceiptsSourceSql,
} from './case-receivable-ledger.sql';
import {
  NATIVE_RECEIPT_SUM_SQL,
  nativePayerReceiptSumSql,
} from './case-native-settlement.sql';
import { VOUCHER_WARNING_SQL } from './case-voucher-warning.sql';

/** Doanh thu, chi phí, lãi chỉ đọc cột đã tính bằng `rules/` (trống khi chưa hoàn thành). */
export const REVENUE_SQL = '"c"."revenue"';
export const COST_SQL = '"c"."cost"';
export const PROFIT_SQL = '"c"."profit"';

/** Cùng một thang số để gợi ý giá trị cột không tách "0" và "0.00". */
const money = (sql: string) => `CAST(${sql} AS numeric(18,2))`;
const excess = (a: string, b: string) => money(`GREATEST(${a} - ${b}, 0)`);

/** Còn thu chỉ có ở phiếu hoàn thành. */
const whenCompleted = (sql: string) =>
  `CASE WHEN "c"."status" = 'COMPLETED' THEN ${sql} END`;

const TOTAL_SQL = 'COALESCE("c"."total_amount_with_tax", 0)';

/** Đã thu: phiếu NATIVE đọc sổ nợ V2, phiếu KGara tính tổng cấn trừ RECEIPT trên ERP (bảng V1). */
export const PAID_SQL = money(
  `CASE WHEN "c"."origin" = 'NATIVE' THEN COALESCE(${NATIVE_RECEIPT_SUM_SQL}, 0) ELSE COALESCE(${legacySettledSumSql('RECEIPT')}, 0) END`,
);
/** Theo sổ nợ từng bên; sổ không dùng được thì tính trên cả phiếu. */
const LEDGER_PAID = '"lp"."paid"';
const wholeCase = (value: string, whole: string) =>
  money(
    ledgerFirstSql(
      value,
      TOTAL_SQL,
      `(SELECT ${PAID_SQL} AS "paid" OFFSET 0)`,
      whole,
    ),
  );
/** Còn phải thu theo sổ nợ, NULL khi sổ không dùng được; cho nơi có số dự phòng riêng. */
export const LEDGER_OUTSTANDING_SQL = wholeCase(
  LEDGER_VALUE.outstanding,
  'NULL',
);
export const OUTSTANDING_SQL = whenCompleted(
  wholeCase(LEDGER_VALUE.outstanding, excess(TOTAL_SQL, LEDGER_PAID)),
);
export const OVER_COLLECTED_SQL = wholeCase(
  LEDGER_VALUE.overCollected,
  excess(LEDGER_PAID, TOTAL_SQL),
);

/** Đã thu một bên (khách / bảo hiểm), cùng nguồn với `PAID_SQL`. */
const payerPaidSql = (insurer: boolean) =>
  money(
    `CASE WHEN "c"."origin" = 'NATIVE' THEN COALESCE(${nativePayerReceiptSumSql(insurer)}, 0) ELSE COALESCE(${legacyPayerReceiptSumSql(insurer)}, 0) END`,
  );
export const CUSTOMER_PAID_SQL = payerPaidSql(false);
export const INSURER_PAID_SQL = payerPaidSql(true);
/** Còn thu một bên: chỉ phiếu hoàn thành và có số phải thu của bên đó; ưu tiên sổ nợ như số cả phiếu. */
const payerOutstandingSql = (insurer: boolean) => {
  const due = `"c"."${insurer ? 'insurer' : 'customer'}_receivable_amount"`;
  const value = ledgerFirstSql(
    insurer
      ? LEDGER_VALUE.insurerOutstanding
      : LEDGER_VALUE.customerOutstanding,
    TOTAL_SQL,
    payerReceiptsSourceSql(insurer),
    excess(due, '"lp"."side"'),
  );
  return `CASE WHEN "c"."status" = 'COMPLETED' AND ${due} IS NOT NULL THEN ${money(value)} END`;
};
export const CUSTOMER_OUTSTANDING_SQL = payerOutstandingSql(false);
export const INSURER_OUTSTANDING_SQL = payerOutstandingSql(true);
/** Ngày lịch theo giờ Việt Nam của một biểu thức `timestamptz`. */
const vnDay = (expr: string) =>
  `((${expr}) AT TIME ZONE '${VN_TIME_ZONE}')::date`;
/**
 * Tuổi nợ như `debtAgeDays`: số ngày lịch (giờ VN) từ ngày hoàn thành tới hôm nay, chỉ khi phiếu
 * hoàn thành và còn phải thu; còn lại để trống.
 */
export const AGING_DAYS_SQL = `CASE WHEN "c"."completed_at" IS NOT NULL AND ${OUTSTANDING_SQL} > 0 THEN GREATEST(${vnDay('now()')} - ${vnDay('"c"."completed_at"')}, 0) END`;
/** Đã trả: cấn trừ PAYMENT, cộng hoa hồng trả ngoài các cấn trừ đó, trừ chi vượt phần NCC. */
export const PAID_OUT_SQL = money(
  `COALESCE(${legacySettledSumSql('PAYMENT')}, 0) + ${LEGACY_PAID_ADJUSTMENT_SQL}`,
);

/** Còn trả, chi dư để trống khi chưa ghi nhận chi phí. */
const whenCosted = (sql: string) =>
  `CASE WHEN ${COST_SQL} IS NOT NULL THEN ${sql} END`;
/** Số phải trả: chi phí trừ HH chung (tạm không vào công nợ). */
export const PAYABLE_SQL = casePayableCostSql('"c"');
export const REMAINING_PAYABLE_SQL = whenCosted(
  excess(PAYABLE_SQL, PAID_OUT_SQL),
);
export const OVER_PAID_SQL = whenCosted(excess(PAID_OUT_SQL, PAYABLE_SQL));
/** Tiền đã chi nhiều hơn số phải trả, kể cả phần chi vượt phần NCC không tính vào "đã chi". */
const OVER_SPENT_SQL = `COALESCE(${OVER_PAID_SQL}, 0) + ${LEGACY_SUPPLIER_EXCESS_SQL}`;

/**
 * Chi bằng phải thu: `OVER_SPENT_SQL` rất đắt (subquery hoa hồng theo từng phiếu), nên lọc ứng viên rẻ trước
 * (tổng > 0 và có phiếu chi bằng tổng), rồi mới tính chi vượt trên số ít phiếu còn lại.
 * `OFFSET 0` chặn planner gộp subquery vào truy vấn ngoài; bỏ đi thì Postgres lại tính `OVER_SPENT_SQL` cho mọi phiếu
 * (sắp xếp theo số cảnh báo trên production từ ~1,3s còn ~0,1s). Kết quả giống hệt dạng `A AND B AND C`.
 */
const PAYMENT_EQUALS_RECEIVABLE_SQL = `"c"."id" IN (SELECT "x"."id" FROM (SELECT "c".* FROM "cases_garage" "c" WHERE ${TOTAL_SQL} > 0 AND ${legacyHasPaymentOfSql(TOTAL_SQL)} OFFSET 0) "c" CROSS JOIN LATERAL (SELECT "c"."id") "x" WHERE (${OVER_SPENT_SQL}) > 0)`;

export const READ_WARNING_SQL: Record<CaseReadWarning, string> = {
  [CaseReadWarning.SUSPECT_DUPLICATE_RECEIPT]: LEGACY_DUPLICATE_RECEIPT_SQL,
  [CaseReadWarning.SUSPECT_PAYMENT_EQUALS_RECEIVABLE]: `(${PAYMENT_EQUALS_RECEIVABLE_SQL})`,
};

/** Mọi cảnh báo tính lúc đọc theo mã: từ cấn trừ và từ phiếu thu chi. */
export const COMPUTED_WARNING_SQL: Readonly<Record<string, string>> = {
  ...READ_WARNING_SQL,
  ...VOUCHER_WARNING_SQL,
};

/** Số cảnh báo của phiếu: cảnh báo đã lưu cộng cảnh báo tính lúc đọc. */
export const WARNING_COUNT_SQL = [
  'jsonb_array_length("c"."data_warnings")',
  ...Object.values(COMPUTED_WARNING_SQL).map(
    (sql) => `CASE WHEN ${sql} THEN 1 ELSE 0 END`,
  ),
].join(' + ');
