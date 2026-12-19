/** Cặp cột chi nhánh của phiếu thu chi sau khi chuẩn hóa. */
export interface VoucherBranchColumns {
  branchId: string | null;
  branchIds: string[];
}

/**
 * Chuẩn hóa `(branchId, branchIds)`: bỏ trùng và rỗng, `branchId` luôn nằm đầu `branchIds`;
 * thiếu `branchId` thì lấy phần tử đầu của `branchIds`.
 */
export function normalizeBranchColumns(input: {
  branchId?: string | null;
  branchIds?: string[] | null;
}): VoucherBranchColumns {
  const ids = (input.branchIds ?? []).filter(
    (id): id is string => typeof id === 'string' && id.length > 0,
  );
  const primary = input.branchId || ids[0] || null;
  const rest = ids.filter((id) => id !== primary);
  return {
    branchId: primary,
    branchIds: primary ? [primary, ...new Set(rest)] : [...new Set(rest)],
  };
}

/** Giá trị lọc "không có chi nhánh" của bảng V2. */
export const VOUCHER_BRANCH_BLANK = '__BLANK__';

/** Điều kiện chi nhánh: một chi nhánh (header `x-erp-branch-id`) hoặc danh sách (bộ lọc cột). */
export interface VoucherBranchScope {
  branchId?: string | null;
  branchIds?: string[] | null;
}

interface WhereBuilder {
  andWhere(condition: string, params?: Record<string, unknown>): unknown;
}

/**
 * Lọc phiếu theo chi nhánh trên cặp cột `branchId` / `branchIds` của lõi.
 * - `branchId`: phiếu có chi nhánh chính là nó hoặc chứa nó trong `branchIds`.
 * - `branchIds`: giao với danh sách; `__BLANK__` khớp phiếu chưa có chi nhánh.
 * Không truyền gì thì không lọc.
 */
export function applyVoucherBranchScope(
  qb: WhereBuilder,
  alias: string,
  scope: VoucherBranchScope,
  param = 'cf_branch',
): void {
  if (scope.branchId) {
    qb.andWhere(
      `(${alias}.branchId = :${param} OR CAST(:${param} AS uuid) = ANY(${alias}.branchIds))`,
      { [param]: scope.branchId },
    );
  }
  const list = scope.branchIds ?? [];
  if (!list.length) return;
  const ids = list.filter((id) => id && id !== VOUCHER_BRANCH_BLANK);
  const parts: string[] = [];
  const params: Record<string, unknown> = {};
  if (ids.length) {
    parts.push(`${alias}.branchIds && CAST(:${param}_ids AS uuid[])`);
    params[`${param}_ids`] = ids;
  }
  if (list.includes(VOUCHER_BRANCH_BLANK)) {
    parts.push(`cardinality(${alias}.branchIds) = 0`);
  }
  qb.andWhere(`(${parts.join(' OR ')})`, params);
}
