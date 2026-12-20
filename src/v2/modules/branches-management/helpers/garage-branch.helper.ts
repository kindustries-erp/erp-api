import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

type Queryable = Pick<EntityManager, 'query'>;

/** Chi nhánh ghi trên chứng từ garage: id và tên hiển thị. */
export interface GarageBranchFields {
  branchId: string;
  branchName: string;
}

const DEFAULT_CODE = 'PQ';

/** Mã chi nhánh mặc định của garage (`branches_management.code`), đổi được qua env. */
export function garageDefaultBranchCode(): string {
  return process.env.GARAGE_DEFAULT_BRANCH_CODE?.trim() || DEFAULT_CODE;
}

/**
 * Chi nhánh của chứng từ garage: có chọn thì giữ, trống thì lấy chi nhánh mặc định.
 * Đây là giá trị mặc định, không phải ràng buộc: chi nhánh nào đang hoạt động cũng dùng được.
 */
export async function resolveGarageBranch(
  m: Queryable,
  branchId?: string | null,
): Promise<GarageBranchFields> {
  const code = garageDefaultBranchCode();
  const [row] = (await m.query(
    `SELECT id::text AS id, name FROM branches_management
      WHERE ${branchId ? 'id' : 'code'} = $1 AND is_deleted = false LIMIT 1`,
    [branchId || code],
  )) as Array<{ id: string; name: string }>;
  if (!row) {
    throw new BadRequestException(
      branchId
        ? 'Chi nhánh không tồn tại.'
        : `Không tìm thấy chi nhánh mặc định của garage (mã ${code}). Tạo chi nhánh này hoặc đặt GARAGE_DEFAULT_BRANCH_CODE.`,
    );
  }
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
