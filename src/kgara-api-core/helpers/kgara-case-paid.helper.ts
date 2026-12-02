/**
 * "Đã chi" của vụ việc V1: tổng settlement PAYMENT cộng hoa hồng đã trả nằm ngoài khoản đó (phiếu chi
 * 6.1, 6.2 và khoản trả ngoài ghi nhận từ dữ liệu cũ), trừ "chi vượt phần NCC". Mọi màn V1 dùng chung
 * file này.
 */
import {
  commissionPaidSql,
  paidAdjustmentSql,
  supplierExcessSql,
} from '../utils/kgara-commission.sql';

/** Số phải trả của phiếu: cột trên phiếu, chưa có thì bảng lãi gộp (như `resolveRecordedCaseCost`). */
const recordedCostSql = (alias: string): string =>
  `COALESCE("${alias}"."chi_phi", (SELECT gpc."chi_phi" FROM "kgara_gross_profit" gpc WHERE gpc."hd_phieu_dich_vu_id" = "${alias}"."hd_phieu_dich_vu_id" OR gpc."vu_viec_code" = "${alias}"."so_chung_tu" LIMIT 1), 0)`;

/** `alias` là alias bảng `kgara_cases` cố định trong code (`c` hoặc `case`). */
export function casePaidCostSql(alias: string): string {
  const settlements = `COALESCE((SELECT SUM(ps."amount") FROM "kgara_case_settlements" ps WHERE ps."case_id" = "${alias}"."id" AND ps."settlement_type" = 'PAYMENT'), 0)`;
  return `(${settlements} + ${paidAdjustmentSql(alias, recordedCostSql(alias))})`;
}

const PAID_EXTRAS_BY_CASE_SQL = `SELECT "c"."id" AS "caseId", ${commissionPaidSql('c')} AS "commissionPaid", ${supplierExcessSql('c', recordedCostSql('c'))} AS "supplierExcess" FROM "kgara_cases" "c" WHERE "c"."id" = ANY($1)`;

const CHUNK_SIZE = 2000;

export interface SqlRunner {
  query(sql: string, parameters?: unknown[]): Promise<unknown>;
}

export interface CasePaidExtras {
  /** Hoa hồng đã trả nằm ngoài tổng settlement PAYMENT. */
  commissionPaid: number;
  /** Tiền chi thường vượt phần NCC, không tính là đã chi. */
  supplierExcess: number;
}

/** Số cộng vào tổng settlement PAYMENT để ra "đã chi"; có thể âm. */
export const paidAdjustmentOf = (extras: CasePaidExtras | undefined): number =>
  (extras?.commissionPaid ?? 0) - (extras?.supplierExcess ?? 0);

/** Chỉ trả về vụ việc có ít nhất một trong hai số lớn hơn 0. */
export async function loadCasePaidExtras(
  runner: SqlRunner,
  caseIds: readonly string[],
): Promise<Map<string, CasePaidExtras>> {
  const result = new Map<string, CasePaidExtras>();
  for (let i = 0; i < caseIds.length; i += CHUNK_SIZE) {
    const rows = (await runner.query(PAID_EXTRAS_BY_CASE_SQL, [
      caseIds.slice(i, i + CHUNK_SIZE),
    ])) as
      | {
          caseId: string;
          commissionPaid: string | number | null;
          supplierExcess: string | number | null;
        }[]
      | undefined;
    for (const row of rows ?? []) {
      const commissionPaid = Number(row.commissionPaid) || 0;
      const supplierExcess = Number(row.supplierExcess) || 0;
      if (commissionPaid > 0 || supplierExcess > 0) {
        result.set(row.caseId, { commissionPaid, supplierExcess });
      }
    }
  }
  return result;
}

/** Gắn `paidAdjustment` (số cộng vào tổng settlement PAYMENT để ra "đã chi") cho từng vụ việc. */
export async function attachCasePaidAdjustment<
  T extends { id: string; paidAdjustment?: number },
>(runner: SqlRunner, cases: T[]): Promise<void> {
  const extras = await loadCasePaidExtras(
    runner,
    cases.map((c) => c.id).filter(Boolean),
  );
  for (const c of cases) c.paidAdjustment = paidAdjustmentOf(extras.get(c.id));
}

const GROSS_PROFIT_COST_SQL = `SELECT "chi_phi" AS "cost" FROM "kgara_gross_profit" WHERE "hd_phieu_dich_vu_id" = $1 OR "vu_viec_code" = $2 LIMIT 1`;

export interface RecordedCostCaseLike {
  chiPhi?: number | string | null;
  hdPhieuDichVuId?: string | null;
  soChungTu?: string | null;
}

/**
 * Chi phí KGara ghi nhận (chưa gồm HH chung, cũng là số phải trả): cột trên phiếu, phiếu chưa có
 * thì lấy bảng lãi gộp. Cùng thứ tự ưu tiên với `CASE_PAYABLE_SQL` của danh sách.
 */
export async function resolveRecordedCaseCost(
  runner: SqlRunner,
  kase: RecordedCostCaseLike,
): Promise<number> {
  if (kase.chiPhi !== null && kase.chiPhi !== undefined) {
    return Number(kase.chiPhi) || 0;
  }
  const rows = (await runner.query(GROSS_PROFIT_COST_SQL, [
    kase.hdPhieuDichVuId ?? null,
    kase.soChungTu ?? null,
  ])) as { cost: string | number | null }[] | undefined;
  return Number(rows?.[0]?.cost) || 0;
}
