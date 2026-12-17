/**
 * Đối chiếu sau migrate (bước `verify`): số phiếu, tổng tiền theo loại/trạng thái, và tiền đã trừ công nợ
 * từng vụ việc giữa V1 và V2. Hàm thuần; SQL phía V2 nằm cùng file.
 */

export interface VoucherTotalRow {
  type: string;
  status: string;
  n: number;
  amount: string | null;
}

export interface TotalsDiff {
  type: string;
  status: string;
  v1Count: number;
  v2Count: number;
  v1Amount: number;
  v2Amount: number;
  ok: boolean;
}

/** Tiền đã trừ nợ của một vụ việc: thu KH, thu BH, chi (không tính hoa hồng). */
export interface CaseSettledRow {
  case_id: string;
  case_code: string | null;
  kh: string | null;
  bh: string | null;
  paid: string | null;
}

/** Thêm số dư phải thu và số dòng phải trả của V2 để gợi ý nguyên nhân lệch. */
export interface V2CaseSettledRow extends CaseSettledRow {
  receivable_balance: string | null;
  payable_lines: number;
}

/**
 * - `KHONG_THEO_DOI_NO`: V2 không có dòng nợ của vụ (loại khỏi công nợ, báo giá, hủy).
 * - `CHIA_KH_BH`: tổng đã thu của vụ khớp, V2 chia KH/BH khác V1 (tiền vượt dòng của bên trả sang dòng kia,
 *   thường do chiết khấu TK521 làm dòng KH nhỏ hơn).
 * - `KHONG_CO_PHAI_TRA`: V1 trừ phiếu chi vào vụ nhưng V2 không có dòng phải trả.
 * - `THU_DU`: phải thu V2 âm.
 */
export type MismatchReason =
  | 'KHONG_THEO_DOI_NO'
  | 'CHIA_KH_BH'
  | 'KHONG_CO_PHAI_TRA'
  | 'THU_DU'
  | 'V2_TRU_THEM'
  | 'V2_TRU_THIEU';

export interface CaseMismatch {
  caseId: string;
  caseCode: string | null;
  field: 'kh' | 'bh' | 'paid';
  v1: number;
  v2: number;
  diff: number;
  reason: MismatchReason;
}

export const V2_VOUCHER_TOTALS_SQL = `
  SELECT voucher_type AS type, status, COUNT(*)::int AS n, SUM(amount)::text AS amount
  FROM cashflow_vouchers_garage WHERE source = 'LEGACY' AND is_deleted = false GROUP BY 1, 2`;

/** Đã trừ theo dòng nợ còn hiệu lực; chi không tính dòng hoa hồng (V1 trừ hoa hồng ở chỗ khác). */
export const V2_CASE_SETTLED_SQL = `
  SELECT d.case_id::text AS case_id, MAX(c.case_code) AS case_code,
    SUM(d.settled_amount) FILTER (WHERE d.direction = 'RECEIVABLE' AND d.party_type = 'CUSTOMER')::text AS kh,
    SUM(d.settled_amount) FILTER (WHERE d.direction = 'RECEIVABLE' AND d.party_type = 'INSURER')::text AS bh,
    SUM(d.settled_amount) FILTER (WHERE d.direction = 'PAYABLE' AND d.party_type NOT LIKE 'COMMISSION_%')::text AS paid,
    SUM(d.balance_amount) FILTER (WHERE d.direction = 'RECEIVABLE')::text AS receivable_balance,
    (COUNT(*) FILTER (WHERE d.direction = 'PAYABLE' AND d.party_type NOT LIKE 'COMMISSION_%'))::int AS payable_lines
  FROM debts_garage d
  LEFT JOIN cases_garage c ON c.id = d.case_id
  WHERE d.is_deleted = false AND d.status <> 'VOID' AND d.case_id IS NOT NULL
  GROUP BY d.case_id`;

const num = (v: string | number | null | undefined): number =>
  Math.round((Number(v) || 0) * 100) / 100;
const key = (r: { type: string; status: string }) => `${r.type}|${r.status}`;

export function compareTotals(
  v1: VoucherTotalRow[],
  v2: VoucherTotalRow[],
): TotalsDiff[] {
  const keys = [...new Set([...v1, ...v2].map(key))].sort();
  return keys.map((k) => {
    const a = v1.find((r) => key(r) === k);
    const b = v2.find((r) => key(r) === k);
    const [type, status] = k.split('|');
    const row = {
      type,
      status,
      v1Count: a?.n ?? 0,
      v2Count: b?.n ?? 0,
      v1Amount: num(a?.amount),
      v2Amount: num(b?.amount),
    };
    return {
      ...row,
      ok: row.v1Count === row.v2Count && row.v1Amount === row.v2Amount,
    };
  });
}

function mismatchReason(
  field: 'kh' | 'bh' | 'paid',
  diff: number,
  a: CaseSettledRow | undefined,
  b: V2CaseSettledRow | undefined,
): MismatchReason {
  if (!b) return 'KHONG_THEO_DOI_NO';
  if (field === 'paid') {
    return !b.payable_lines
      ? 'KHONG_CO_PHAI_TRA'
      : diff > 0
        ? 'V2_TRU_THEM'
        : 'V2_TRU_THIEU';
  }
  if (num(b.receivable_balance) < 0) return 'THU_DU';
  if (num(num(a?.kh) + num(a?.bh)) === num(num(b.kh) + num(b.bh)))
    return 'CHIA_KH_BH';
  return diff > 0 ? 'V2_TRU_THEM' : 'V2_TRU_THIEU';
}

/** Lệch tiền đã trừ theo vụ việc, kèm nguyên nhân gợi ý (`MismatchReason`). */
export function compareCaseSettled(
  v1: CaseSettledRow[],
  v2: V2CaseSettledRow[],
): CaseMismatch[] {
  const v1ById = new Map(v1.map((r) => [r.case_id, r]));
  const v2ById = new Map(v2.map((r) => [r.case_id, r]));
  const ids = [...new Set([...v1ById.keys(), ...v2ById.keys()])].sort();
  const out: CaseMismatch[] = [];
  for (const caseId of ids) {
    const a = v1ById.get(caseId);
    const b = v2ById.get(caseId);
    for (const field of ['kh', 'bh', 'paid'] as const) {
      const x = num(a?.[field]);
      const y = num(b?.[field]);
      if (x === y) continue;
      const diff = num(y - x);
      const reason = mismatchReason(field, diff, a, b);
      out.push({
        caseId,
        caseCode: b?.case_code ?? a?.case_code ?? null,
        field,
        v1: x,
        v2: y,
        diff,
        reason,
      });
    }
  }
  return out;
}

/** CSV (UTF-8, dấu phẩy) cho file báo cáo. */
export function toCsv(
  rows: Array<Record<string, string | number | boolean | null>>,
): string {
  if (!rows.length) return '';
  const headers = Object.keys(rows[0]);
  const cell = (v: string | number | boolean | null | undefined) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [
    headers.join(','),
    ...rows.map((r) => headers.map((h) => cell(r[h])).join(',')),
  ].join('\n');
}
