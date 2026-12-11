import { BadRequestException } from '@nestjs/common';
import type { EntityManager, ObjectLiteral, SelectQueryBuilder } from 'typeorm';

/**
 * Lọc theo chi nhánh ERP khi có chọn: thêm `<alias>.branch_id = :param`. Không có `branchId` thì giữ nguyên
 * (xem mọi chi nhánh, kể cả bản ghi chưa gán chi nhánh). `param` đặt riêng để không đụng tham số khác của query.
 */
export function applyBranchScope<T extends ObjectLiteral>(
  qb: SelectQueryBuilder<T>,
  alias: string,
  branchId?: string | null,
  param = 'scopeBranchId',
): SelectQueryBuilder<T> {
  if (!branchId) return qb;
  return qb.andWhere(`${alias}.branch_id = :${param}`, { [param]: branchId });
}

/** Điều kiện `where` cho `find*`: `{ branchId }` khi có chọn chi nhánh, ngược lại rỗng. */
export function branchWhere(branchId?: string | null): { branchId?: string } {
  return branchId ? { branchId } : {};
}

/**
 * Trước khi ghi `branch_id` lấy từ header: chi nhánh phải tồn tại và chưa xóa, nếu không trả 400
 * (thay vì lỗi FK 500). Không có `branchId` thì bỏ qua.
 */
export async function assertErpBranchExists(
  m: Pick<EntityManager, 'query'>,
  branchId?: string | null,
): Promise<void> {
  if (!branchId) return;
  const rows: unknown[] = await m.query(
    'SELECT 1 FROM branches_management WHERE id = $1 AND is_deleted = false LIMIT 1',
    [branchId],
  );
  if (!rows.length) {
    throw new BadRequestException('Chi nhánh không tồn tại.');
  }
}

/** Chi nhánh rút gọn để hiển thị (mã, tên). */
export interface BranchSummaryRow {
  id: string;
  code: string;
  name: string;
}

/**
 * Nạp các chi nhánh chưa xóa theo danh sách id (một query cho cả trang dữ liệu).
 * Dùng cho bản ghi lưu nhiều chi nhánh dạng mảng `branch_ids` (không có quan hệ ORM).
 */
export async function findBranchSummaries(
  m: Pick<EntityManager, 'query'>,
  branchIds: string[],
): Promise<Map<string, BranchSummaryRow>> {
  const ids = [...new Set(branchIds.filter(Boolean))];
  if (!ids.length) return new Map();
  const rows: BranchSummaryRow[] = await m.query(
    'SELECT id, code, name FROM branches_management WHERE id = ANY($1::uuid[]) AND is_deleted = false',
    [ids],
  );
  return new Map(rows.map((r) => [r.id, r]));
}

/**
 * Trước khi ghi mảng `branch_ids`: mọi chi nhánh phải tồn tại và chưa xóa, nếu không trả 400
 * (cột mảng không có FK). Mảng rỗng hoặc không gửi thì bỏ qua.
 */
export async function assertBranchIdsExist(
  m: Pick<EntityManager, 'query'>,
  branchIds?: string[] | null,
): Promise<void> {
  const ids = [...new Set((branchIds ?? []).filter(Boolean))];
  if (!ids.length) return;
  const found = await findBranchSummaries(m, ids);
  const missing = ids.filter((id) => !found.has(id));
  if (missing.length) {
    throw new BadRequestException(
      `Chi nhánh không tồn tại hoặc đã xóa (${missing.length})`,
    );
  }
}
