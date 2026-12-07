/**
 * Phiếu loại trừ (D7). Cột `classification` của `cases_garage` đã chép mã danh mục của phiếu
 * (danh mục nội bộ `KY_GUI_NOI_BO`, mã cũ `KY_GUI`/`NOI_BO`; xe ngoài `OJ`, mã cũ `OJ_NGOAI`).
 * Thêm tài khoản KGara `OJ` và phiếu `exclude_from_reports`.
 */
export const CARE_EXCLUDED_CLASSIFICATIONS = [
  'KY_GUI_NOI_BO',
  'KY_GUI',
  'NOI_BO',
  'OJ',
  'OJ_NGOAI',
] as const;
export const CARE_EXCLUDED_ACCOUNT_KEYS = ['OJ'] as const;

/** Trạng thái phiếu còn mở (xe còn trong xưởng): hoãn tin cảm ơn (Q4). */
export const CARE_OPEN_CASE_STATUSES = [
  'INTAKE',
  'QUOTED',
  'IN_PROGRESS',
] as const;

export interface CaseExclusionInput {
  classification: string | null;
  accountKey: string | null;
  excludeFromReports: boolean | null;
}

export function isExcludedCase(input: CaseExclusionInput): boolean {
  const code = (input.classification ?? '').trim().toUpperCase();
  return (
    Boolean(input.excludeFromReports) ||
    (CARE_EXCLUDED_CLASSIFICATIONS as readonly string[]).includes(code) ||
    (CARE_EXCLUDED_ACCOUNT_KEYS as readonly string[]).includes(
      (input.accountKey ?? '').trim().toUpperCase(),
    )
  );
}

/** Điều kiện SQL loại trừ phiếu (alias `c` = `cases_garage`), cùng quy tắc với `isExcludedCase`. */
export const CARE_CASE_NOT_EXCLUDED_SQL = `
  COALESCE(c.exclude_from_reports, false) = false
  AND UPPER(TRIM(COALESCE(c.classification, ''))) NOT IN (${CARE_EXCLUDED_CLASSIFICATIONS.map((v) => `'${v}'`).join(', ')})
  AND UPPER(TRIM(COALESCE(c.account_key, ''))) NOT IN (${CARE_EXCLUDED_ACCOUNT_KEYS.map((v) => `'${v}'`).join(', ')})`;

export interface DedupeCandidate {
  caseId: string;
  phone: string;
  anchorAt: Date;
}

/**
 * Cùng SĐT nhiều phiếu trong một đợt: gửi 1 tin cho phiếu giao sau cùng, các phiếu khác `SKIPPED_DEDUPE`
 * trỏ về phiếu đó (plan 4.1). Trả về map caseId → caseId của tin được gửi (chính nó nếu là tin gửi).
 */
export function pickLatestPerPhone<T extends DedupeCandidate>(
  candidates: T[],
): Map<string, string> {
  const winner = new Map<string, T>();
  for (const c of candidates) {
    const current = winner.get(c.phone);
    if (
      !current ||
      c.anchorAt > current.anchorAt ||
      (c.anchorAt.getTime() === current.anchorAt.getTime() &&
        c.caseId > current.caseId)
    ) {
      winner.set(c.phone, c);
    }
  }
  const result = new Map<string, string>();
  for (const c of candidates) {
    result.set(c.caseId, (winner.get(c.phone) as T).caseId);
  }
  return result;
}
