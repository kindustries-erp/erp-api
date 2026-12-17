/**
 * Mảnh SQL của quy tắc hoa hồng V1, cùng quy tắc với `kgara-commission.util.ts`
 * (sửa một bên phải sửa bên kia, kiểm bằng `kgara-commission.parity.spec.ts`).
 *
 * `alias` là alias bảng `kgara_cases` trong truy vấn (`c` hoặc `case`), chỉ nhận chuỗi cố định
 * trong code. Các biểu thức truyền vào cũng cố định trong code, không nhận input.
 */
import { KGARA_STATUS_COMPLETED } from '../helpers/kgara-completion-date.helper';
import {
  COMMISSION_MONEY_TOLERANCE,
  COMMISSION_NUMBER_PATTERN,
  COMMISSION_SETTLEMENT_METHODS,
  COMMISSION_SETTLEMENT_TYPES,
  COMMISSION_VOUCHER_CONTENTS,
  CommissionKind,
  KGARA_COMMISSION_KEYS,
  PAYABLE_COMMISSION_KINDS,
} from './kgara-commission.util';

/** Một khoản hoa hồng của vụ việc; 0 khi phiếu chưa hoàn thành hoặc không có số. */
export function commissionSql(alias: string, kind: CommissionKind): string {
  const value = `("${alias}"."raw_data" ->> '${KGARA_COMMISSION_KEYS[kind]}')`;
  return `(CASE WHEN "${alias}"."tinh_trang_dich_vu" = ${KGARA_STATUS_COMPLETED} AND ${value} ~ '${COMMISSION_NUMBER_PATTERN}' THEN ${value}::numeric ELSE 0 END)`;
}

/** Chi phí hiển thị. Chi phí ghi nhận là NULL thì kết quả vẫn NULL; bọc COALESCE ở ngoài. */
export function caseCostSql(recordedCostSql: string, alias: string): string {
  return `((${recordedCostSql}) + ${commissionSql(alias, 'general')})`;
}

/** Lãi hiển thị. Truyền biểu thức lãi ghi nhận (kể cả nhánh tự tính từ chi phí ghi nhận). */
export function caseProfitSql(
  recordedProfitSql: string,
  alias: string,
): string {
  return `((${recordedProfitSql}) - ${commissionSql(alias, 'general')})`;
}

export interface ReceivableSplitInputSql {
  khSql: string;
  bhSql: string;
  totalSql: string;
}

/** Bản SQL của `getUnassignedGeneralCommission`. */
export function unassignedGeneralCommissionSql(
  { khSql, bhSql, totalSql }: ReceivableSplitInputSql,
  alias: string,
): string {
  const general = commissionSql(alias, 'general');
  const gap = `(${khSql}) + (${bhSql}) + ${general} - (${totalSql})`;
  const matches = `${general} > 0 AND ABS(${gap}) <= ${COMMISSION_MONEY_TOLERANCE}`;
  return `(CASE WHEN ${matches} THEN ${general} ELSE 0 END)`;
}

/** Tổng phiếu chi ĐÃ CHI một nội dung của vụ việc, 0 nếu chưa có. */
function paidVoucherSumSql(alias: string, content: string): string {
  return `COALESCE((SELECT SUM(cv."amount") FROM "kgara_cashflow_vouchers" cv WHERE cv."case_id" = "${alias}"."id" AND cv."voucher_type" = 'PAYMENT' AND cv."payment_status" = 'PAID' AND cv."payment_content" = '${content}'), 0)`;
}

/** Tổng khoản ghi nhận từ dữ liệu cũ (chưa xóa) theo loại và cách ghi nhận. */
function settlementSumSql(
  alias: string,
  kind: CommissionKind,
  method: string,
): string {
  return `COALESCE((SELECT SUM(cs."amount") FROM "commission_settlements_garage" cs WHERE cs."case_id" = "${alias}"."id" AND cs."commission_type" = '${COMMISSION_SETTLEMENT_TYPES[kind]}' AND cs."method" = '${method}' AND cs."is_deleted" = false), 0)`;
}

/** Phần cộng thêm vào "đã chi" của một loại; chỉ chạy truy vấn con khi vụ việc có loại đó. */
function commissionAddedPaidSql(alias: string, kind: CommissionKind): string {
  const commission = commissionSql(alias, kind);
  const { withinPaid, outside } = COMMISSION_SETTLEMENT_METHODS;
  const open = `${commission} - LEAST(${settlementSumSql(alias, kind, withinPaid)}, ${commission})`;
  const paid = `${paidVoucherSumSql(alias, COMMISSION_VOUCHER_CONTENTS[kind])} + ${settlementSumSql(alias, kind, outside)}`;
  const tracked = `GREATEST(LEAST(${paid}, ${open}), 0)`;
  return `(CASE WHEN NOT (${commission} > 0) THEN 0 ELSE ${tracked} END)`;
}

/** Dòng nợ hoa hồng đang hiệu lực trên sổ nợ: có nghĩa phiếu đã tách được hoa hồng khỏi phần NCC. */
function liveCommissionLinesSql(alias: string, select: string): string {
  return `SELECT ${select} FROM "debts_garage" dg WHERE dg."case_id" = "${alias}"."id" AND dg."direction" = 'PAYABLE' AND dg."party_type" IN ('COMMISSION_BROKER', 'COMMISSION_ASSESSOR') AND dg."status" <> 'VOID' AND dg."is_deleted" = false`;
}

/**
 * "Chi vượt phần NCC": phiếu đã tách dòng hoa hồng thì tiền chi thường chỉ tính là đã chi tới phần NCC
 * (số phải trả trừ hoa hồng đã tách), sau khi bớt khoản `WITHIN_PAID` đã chuyển sang hoa hồng. Phần
 * vượt không cấn sang hoa hồng. Phiếu chưa tách trả 0. Cùng quy tắc với bản V2
 * `legacy-case-commission.sql.ts`, chung bộ ca `kgara-supplier-excess.cases.ts`.
 */
export function supplierExcessSql(alias: string, payableSql: string): string {
  const regular = `COALESCE((SELECT SUM(rp."amount") FROM "kgara_case_settlements" rp WHERE rp."case_id" = "${alias}"."id" AND rp."settlement_type" = 'PAYMENT'), 0)`;
  const lines = `COALESCE((${liveCommissionLinesSql(alias, 'SUM(dg."original_amount")')}), 0)`;
  const lineWithin = `COALESCE((SELECT SUM(ws."amount") FROM "commission_settlements_garage" ws WHERE ws."case_id" = dg."case_id" AND ws."commission_type" = CASE dg."party_type" WHEN 'COMMISSION_BROKER' THEN '${COMMISSION_SETTLEMENT_TYPES.broker}' ELSE '${COMMISSION_SETTLEMENT_TYPES.assessor}' END AND ws."method" = '${COMMISSION_SETTLEMENT_METHODS.withinPaid}' AND ws."is_deleted" = false), 0)`;
  const within = `COALESCE((${liveCommissionLinesSql(alias, `SUM(LEAST(${lineWithin}, dg."original_amount"))`)}), 0)`;
  const excess = `GREATEST(${regular} - ${within} - GREATEST((${payableSql}) - ${lines}, 0), 0)`;
  return `(CASE WHEN EXISTS (${liveCommissionLinesSql(alias, '1')}) THEN ${excess} ELSE 0 END)`;
}

/**
 * Số cộng vào tổng cấn trừ PAYMENT để ra "đã chi": hoa hồng trả ngoài các cấn trừ đó, trừ phần chi
 * vượt phần NCC. Có thể âm. `payableSql` là số phải trả của phiếu.
 */
export function paidAdjustmentSql(alias: string, payableSql: string): string {
  return `(${commissionPaidSql(alias)} - ${supplierExcessSql(alias, payableSql)})`;
}

/** Bản SQL của `allocateCommissionPaid().addedToPaid`: cộng bên cạnh tổng settlement PAYMENT. */
export function commissionPaidSql(alias: string): string {
  return `(${PAYABLE_COMMISSION_KINDS.map((kind) => commissionAddedPaidSql(alias, kind)).join(' + ')})`;
}
