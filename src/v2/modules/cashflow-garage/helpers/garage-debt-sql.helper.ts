import { DEFAULT_AGING_BUCKETS } from '@/v2/core/flows/debts';
import { casePayableCostSql } from '@/v2/modules/cases-garage/helpers/case-payable.sql';
import { CASE_SETTLEMENT_LINES_SQL } from '@/v2/modules/cases-garage/helpers/case-voucher-lines.sql';
import { LEGACY_PAID_ADJUSTMENT_SQL } from '@/v2/modules/cases-garage/legacy-source/legacy-case-commission.sql';

/** Mốc bắt đầu theo dõi công nợ garage: từ 07/2026. Khớp V1 (`GARAGE_DEBT_BASELINE_DATE`). */
export const GARAGE_DEBT_BASELINE_DATE = '2026-07-01';

/** Tên cột SQL của từng mốc tuổi nợ, theo `DEFAULT_AGING_BUCKETS`. */
export const AGING_COLUMN_BY_BUCKET: Readonly<Record<string, string>> = {
  '0-30': 'aging_0_30',
  '31-60': 'aging_31_60',
  '61-90': 'aging_61_90',
  '>90': 'aging_over_90',
};

/** Vụ việc đã kết thúc, còn tính vào công nợ. Cùng điều kiện với V1; bí danh bảng là `c`. */
export const COMPLETED_CASE_CONDITIONS: ReadonlyArray<string> = [
  'c.kgara_deleted_at IS NULL',
  'c.exclude_from_reports IS NOT TRUE',
  'c.exclude_from_debt IS NOT TRUE',
  "(c.tinh_trang_dich_vu = 3 OR c.ten_tinh_trang_dich_vu = 'Kết thúc' OR c.ten_tinh_trang_dich_vu ILIKE '%kết thúc%' OR c.ten_tinh_trang_dich_vu ILIKE '%hoàn tất%')",
  'c.ngay_hoan_thanh_cong_viec IS NOT NULL',
];

/** Điều kiện số ngày cho mốc thứ `index` của `DEFAULT_AGING_BUCKETS`. */
function dayRange(index: number): string {
  const { maxDays } = DEFAULT_AGING_BUCKETS[index];
  const prev = index > 0 ? DEFAULT_AGING_BUCKETS[index - 1].maxDays : null;
  if (maxDays === null) return `> ${prev ?? 0}`;
  return prev === null ? `<= ${maxDays}` : `BETWEEN ${prev + 1} AND ${maxDays}`;
}

/**
 * Các cột SQL `SUM(...) AS aging_*`: số dư còn nợ theo mốc tuổi nợ.
 * `balanceSql` và `dateSql` là biểu thức cố định trong code, không nhận input.
 */
export function agingSumColumns(balanceSql: string, dateSql: string): string {
  return DEFAULT_AGING_BUCKETS.map((bucket, index) => {
    const alias = AGING_COLUMN_BY_BUCKET[bucket.key];
    return `COALESCE(SUM(CASE WHEN COALESCE(${balanceSql}, 0) > 0 AND (CURRENT_DATE - DATE(${dateSql})) ${dayRange(index)} THEN ${balanceSql} ELSE 0 END), 0)::numeric AS ${alias}`;
  }).join(',\n        ');
}

/** Phiếu đã Kết thúc (3), chưa xóa, còn tính công nợ. Bí danh bảng `c`. Khớp V1 phải trả. */
export const SUPPLIER_CASE_CONDITIONS: ReadonlyArray<string> = [
  'c.id IS NOT NULL',
  'c.tinh_trang_dich_vu = 3',
  'c.kgara_deleted_at IS NULL',
  'c.exclude_from_reports IS NOT TRUE',
  'c.exclude_from_debt IS NOT TRUE',
];

/**
 * Khóa gộp khách: (tài khoản KGara, mã khách). Cùng mã ở hai tài khoản là hai khách khác nhau.
 * Phiếu không có mã khách đứng riêng, không gộp với nhau. Bí danh bảng `c`.
 */
export const CUSTOMER_GROUP_BY_SQL =
  "c.account_key, COALESCE(NULLIF(TRIM(c.khach_hang_code), ''), c.id::text)";

/** Mã khách để hiển thị trong truy vấn đã gộp theo `CUSTOMER_GROUP_BY_SQL`. */
export const CUSTOMER_GROUP_CODE_SQL =
  "COALESCE(MAX(NULLIF(TRIM(c.khach_hang_code), '')), 'UNKNOWN')";

/** Biểu thức phải trả. Còn phải trả của MỘT vụ việc = max(0, chi phí - đã chi), không bù sang vụ khác. */
export const PAYABLE_EXPRS = (() => {
  // Cùng số phải trả với danh sách phiếu V2 (chiết khấu TK521 không phải chi phí, HH chung tạm không
  // vào công nợ). `c.id` = `cases_garage.id`.
  const cost = `COALESCE((SELECT ${casePayableCostSql('cg')} FROM cases_garage cg WHERE cg.id = c.id), 0)::numeric`;
  const paid = 'COALESCE(pay.paid, 0)::numeric';
  return {
    cost,
    paid,
    balance: `GREATEST(${cost} - ${paid}, 0)`,
    // Chỉ vụ có chi phí > 0; vụ chi phí 0 dù có khoản đã chi cũng không tính (khớp sổ nợ và V1).
    hasPayable: `(${cost} > 0)`,
    // Chỉ ép kiểu khi NgayKetThuc đúng ISO; sai format thì rơi về ngày phát sinh thay vì làm lỗi cả truy vấn.
    date: `COALESCE(c.ngay_hoan_thanh_cong_viec, CASE WHEN gp.raw_data->>'NgayKetThuc' ~ '^\\d{4}-\\d{2}-\\d{2}' THEN (gp.raw_data->>'NgayKetThuc')::timestamp END, c.ngay_phat_sinh)`,
    plateRaw: `COALESCE(c.bien_so_xe, substring(gp.vu_viec_name from 'Biển số: ([^ ]+)'))`,
    caseCode: 'COALESCE(c.so_chung_tu, gp.vu_viec_code)',
  };
})();

/**
 * Join gộp "đã chi" theo vụ việc (bí danh `pay`): cấn trừ PAYMENT cộng HH môi giới, giám định viên đã
 * trả, trừ chi vượt phần NCC, cùng số với danh sách phiếu V2. Gộp trước để không nhân dòng. Cần bí danh `c`; trong vế hoa hồng
 * `"c"` là `cases_garage`.
 */
export const PAYMENT_BY_CASE_JOIN = `LEFT JOIN (
  SELECT x.case_id, SUM(x.amount)::numeric AS paid
  FROM (
    SELECT case_id, amount
    FROM ${CASE_SETTLEMENT_LINES_SQL} s
    WHERE settlement_type = 'PAYMENT'
    UNION ALL
    SELECT "c"."id", ${LEGACY_PAID_ADJUSTMENT_SQL} FROM cases_garage "c"
  ) x
  GROUP BY x.case_id
) pay ON pay.case_id = c.id`;

/** Cột `SUM(...)` số dư còn nợ của khoản có tuổi nợ <= `days` ngày. */
export function dueWithinDaysColumn(
  balanceSql: string,
  dateSql: string,
  days: number,
  alias: string,
): string {
  return `COALESCE(SUM(CASE WHEN COALESCE(${balanceSql}, 0) > 0 AND (CURRENT_DATE - DATE(${dateSql})) <= ${Math.trunc(days)} THEN ${balanceSql} ELSE 0 END), 0)::numeric AS ${alias}`;
}

/**
 * "Chi vượt phần NCC" của một dòng sổ nợ (bí danh `d`): dòng NCC của phiếu đã tách hoa hồng mà phân bổ quá
 * số phải trả của dòng. Không phải chi dư: thường là tiền hoa hồng ghi vào NCC, hoa hồng vẫn còn nợ.
 */
export const LEDGER_SUPPLIER_EXCESS_SQL = `(CASE WHEN d.direction = 'PAYABLE' AND d.party_type = 'SUPPLIER' AND d.settled_amount > d.original_amount AND EXISTS (SELECT 1 FROM debts_garage cl WHERE cl.case_id = d.case_id AND cl.direction = 'PAYABLE' AND cl.party_type IN ('COMMISSION_BROKER', 'COMMISSION_ASSESSOR') AND cl.status <> 'VOID' AND cl.is_deleted = false) THEN d.settled_amount - d.original_amount ELSE 0 END)`;

/** Số "đã thu/đã chi" được tính của một dòng sổ nợ (bí danh `d`): đã bỏ phần chi vượt phần NCC. */
export const LEDGER_COUNTED_PAID_SQL = `(d.settled_amount - ${LEDGER_SUPPLIER_EXCESS_SQL})`;

/**
 * Thu dư (phải thu) hoặc chi dư (phải trả) của một dòng: phần đã tính vượt số gốc, không bù sang dòng khác.
 * Nhờ vậy `phát sinh − đã thu/chi + dư = còn nợ` ở mọi mức gộp.
 */
export const LEDGER_OVERPAID_SQL = `GREATEST(${LEDGER_COUNTED_PAID_SQL} - GREATEST(d.original_amount, 0), 0)`;
