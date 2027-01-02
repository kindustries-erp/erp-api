import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

type Queryable = Pick<EntityManager, 'query'>;

/** Chi nhánh ghi trên chứng từ garage: id và tên hiển thị. */
export interface GarageBranchFields {
  branchId: string;
  branchName: string;
}

const DEFAULT_CODE = 'PQ';

/** Mã chi nhánh dùng khi chưa chọn chi nhánh mặc định trên màn hình; đổi được qua env. */
export function garageDefaultBranchCode(): string {
  return process.env.GARAGE_DEFAULT_BRANCH_CODE?.trim() || DEFAULT_CODE;
}

/** Chi nhánh mặc định đang áp dụng: chi nhánh được chọn trên màn hình, chưa chọn thì tìm theo mã. */
export async function findGarageDefaultBranch(
  m: Queryable,
): Promise<GarageBranchFields | null> {
  const [row] = (await m.query(
    `SELECT b.id::text AS id, b.name FROM branches_management b
       LEFT JOIN branch_units_management u
         ON u.branch_id = b.id AND u.unit_key = 'garage'
      WHERE (u.unit_key IS NOT NULL OR b.code = $1) AND b.is_deleted = false
      ORDER BY (u.unit_key IS NOT NULL) DESC LIMIT 1`,
    [garageDefaultBranchCode()],
  )) as Array<{ id: string; name: string }>;
  return row ? { branchId: row.id, branchName: row.name } : null;
}

/**
 * Chi nhánh của chứng từ garage: có chọn thì giữ, trống thì lấy chi nhánh mặc định.
 * Đây là giá trị mặc định, không phải ràng buộc: chi nhánh nào đang hoạt động cũng dùng được.
 */
export async function resolveGarageBranch(
  m: Queryable,
  branchId?: string | null,
): Promise<GarageBranchFields> {
  if (!branchId) {
    const found = await findGarageDefaultBranch(m);
    if (found) return found;
    throw new BadRequestException(
      'Chưa có chi nhánh mặc định của garage. Vào Danh mục Chi nhánh để chọn.',
    );
  }
  const [row] = (await m.query(
    `SELECT id::text AS id, name FROM branches_management
      WHERE id = $1 AND is_deleted = false LIMIT 1`,
    [branchId],
  )) as Array<{ id: string; name: string }>;
  if (!row) throw new BadRequestException('Chi nhánh không tồn tại.');
  return { branchId: row.id, branchName: row.name };
}

/** Chỉ cần id: đã có chi nhánh thì trả nguyên, không truy vấn. */
export async function resolveGarageBranchId(
  m: Queryable,
  branchId?: string | null,
): Promise<string> {
  return branchId || (await resolveGarageBranch(m)).branchId;
}

/** Điền cặp `branchId`, `branchName` còn thiếu; tên người dùng đã nhập cho chi nhánh đã chọn thì giữ. */
export async function fillGarageBranch(
  m: Queryable,
  current: { branchId?: string | null; branchName?: string | null },
): Promise<GarageBranchFields> {
  if (current.branchId && current.branchName) {
    return { branchId: current.branchId, branchName: current.branchName };
  }
  return resolveGarageBranch(m, current.branchId);
}
