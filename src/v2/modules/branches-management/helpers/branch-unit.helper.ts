import type { EntityManager } from 'typeorm';
import { findGarageDefaultBranch } from './garage-branch.helper';

/** Nhóm đơn vị trên menu web; thêm nhóm mới thì khai ở đây và ở `V2_BRANCH_UNITS` của erp-web. */
export const BRANCH_UNIT_KEYS = ['garage', 'dao-tri', 'le-van-luong'] as const;
export type BranchUnitKey = (typeof BRANCH_UNIT_KEYS)[number];

export const BRANCH_UNIT_LABELS: Record<BranchUnitKey, string> = {
  garage: 'Garage',
  'dao-tri': 'Đào Trí',
  'le-van-luong': 'Lê Văn Lương',
};

/** Một nhóm và chi nhánh đang gắn; `branchId` là `null` khi chưa chọn. */
export interface BranchUnitFields {
  unitKey: BranchUnitKey;
  branchId: string | null;
  branchName: string | null;
}

/** Mọi nhóm theo thứ tự menu. Garage dùng chung quy tắc với chứng từ garage để menu và API luôn khớp. */
export async function readBranchUnits(
  m: Pick<EntityManager, 'query'>,
): Promise<BranchUnitFields[]> {
  const rows = (await m.query(
    `SELECT u.unit_key AS "unitKey", b.id::text AS "branchId", b.name AS "branchName"
       FROM branch_units_management u
       JOIN branches_management b ON b.id = u.branch_id AND b.is_deleted = false`,
  )) as Array<{ unitKey: string; branchId: string; branchName: string }>;
  const garage = await findGarageDefaultBranch(m);
  return BRANCH_UNIT_KEYS.map((unitKey) => {
    const found =
      unitKey === 'garage' ? garage : rows.find((r) => r.unitKey === unitKey);
    return {
      unitKey,
      branchId: found?.branchId ?? null,
      branchName: found?.branchName ?? null,
    };
  });
}

/** Các nhóm đang gắn với một chi nhánh. */
export const unitKeysOfBranch = (
  units: readonly BranchUnitFields[],
  branchId: string,
): BranchUnitKey[] =>
  units.filter((u) => u.branchId === branchId).map((u) => u.unitKey);
