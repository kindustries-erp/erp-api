/** Tùy chọn lọc của một nguồn chứng từ trong hộp duyệt. */
export interface ApprovalInboxScopeOptions {
  /** Cột người duyệt được chỉ định; bỏ trống khi loại chứng từ không chỉ định người duyệt. */
  approverColumn?: string;
  /** Cột người tạo; bỏ trống khi loại chứng từ không cấm tự duyệt. */
  creatorColumn?: string;
}

/**
 * Chứng từ có nằm trong hộp duyệt của `actorId` không. Cùng luật với nút Duyệt:
 * `assertCanDecide` (chỉ định ai thì chỉ người đó) và `assertNotSelfApproval`
 * (người tạo không tự duyệt). Truyền `undefined` cho trường mà loại chứng từ không áp.
 */
export function isAwaitingDecisionBy(
  doc: { approverId?: string | null; createdBy?: string | null },
  actorId: string,
): boolean {
  if (doc.approverId && doc.approverId !== actorId) return false;
  if (doc.createdBy && doc.createdBy === actorId) return false;
  return true;
}

/**
 * Điều kiện SQL tương đương `isAwaitingDecisionBy`, dùng tham số vị trí `$n`
 * (giá trị là id người xem, kiểu uuid). Không có cột nào thì trả `TRUE`.
 */
export function approvalInboxScopeSql(
  alias: string,
  paramIndex: number,
  options: ApprovalInboxScopeOptions,
): string {
  const actor = `$${paramIndex}::uuid`;
  const parts: string[] = [];
  if (options.approverColumn) {
    const col = `${alias}.${options.approverColumn}`;
    parts.push(`(${col} IS NULL OR ${col} = ${actor})`);
  }
  if (options.creatorColumn) {
    const col = `${alias}.${options.creatorColumn}`;
    parts.push(`(${col} IS NULL OR ${col} <> ${actor})`);
  }
  return parts.length ? parts.join(' AND ') : 'TRUE';
}
