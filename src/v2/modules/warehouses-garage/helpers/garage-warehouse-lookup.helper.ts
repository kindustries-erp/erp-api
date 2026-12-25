import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { resolveGarageBranchId } from '@/v2/modules/branches-management/helpers/garage-branch.helper';
import type { GarageWarehousePurpose } from '../entities/garage-warehouse.entity';

type Queryable = Pick<EntityManager, 'query'>;

export interface GarageWarehouseRow {
  id: string;
  branchId: string;
  code: string;
  name: string;
  purpose: GarageWarehousePurpose;
  isDefault: boolean;
  isActive: boolean;
}

/** Hai kho mọi chi nhánh đều có. */
const STANDARD_WAREHOUSES = `(VALUES
  ('KC', 'Kho chính', 'MAIN', true),
  ('DC', 'Hàng đang chuyển', 'TRANSIT', false)
) AS s("code", "name", "purpose", "is_default")`;

/**
 * Tạo Kho chính và kho Hàng đang chuyển còn thiếu của một chi nhánh, hoặc của mọi chi nhánh khi bỏ trống
 * (chi nhánh lập sau migration chưa có kho). Gọi lại nhiều lần không sinh thêm.
 */
export async function ensureGarageWarehouses(
  m: Queryable,
  branchId?: string,
): Promise<void> {
  await m.query(
    `INSERT INTO "garage_warehouses" ("branch_id", "code", "name", "purpose", "is_default")
     SELECT b."id", s."code", s."name", s."purpose", s."is_default"
       FROM "branches_management" b CROSS JOIN ${STANDARD_WAREHOUSES}
      WHERE b."is_deleted" = false AND ($1::uuid IS NULL OR b."id" = $1::uuid)
        AND NOT EXISTS (
          SELECT 1 FROM "garage_warehouses" w
           WHERE w."branch_id" = b."id" AND w."is_deleted" = false
             AND w."purpose" = s."purpose" AND (w."is_default" OR s."purpose" = 'TRANSIT')
        )
     ON CONFLICT DO NOTHING`,
    [branchId ?? null],
  );
}

/**
 * Kho đang dùng của một chi nhánh, theo thứ tự lấy hàng: xưởng, chính mặc định, chính khác, rồi kho còn lại.
 * Giữ khóa chia sẻ tới hết transaction: lệnh xóa hay ngừng dùng kho phải chờ chứng từ đang ghi sổ rồi mới
 * kiểm tồn, nên không có hàng vào kho vừa đóng. Khóa này không cản lệnh đổi kho mặc định.
 */
async function activeWarehouses(
  m: Queryable,
  branchId: string | null,
): Promise<GarageWarehouseRow[]> {
  const branch = await resolveGarageBranchId(m, branchId);
  const load = () =>
    m.query(
      `SELECT "id", "branch_id" AS "branchId", "code", "name", "purpose",
              "is_default" AS "isDefault", "is_active" AS "isActive"
         FROM "garage_warehouses"
        WHERE "branch_id" = $1 AND "is_deleted" = false AND "is_active"
        ORDER BY CASE "purpose" WHEN 'WORKSHOP' THEN 0 WHEN 'MAIN' THEN 1 ELSE 2 END,
                 "is_default" DESC, "code"
          FOR KEY SHARE`,
      [branch],
    ) as Promise<GarageWarehouseRow[]>;
  const rows = await load();
  const complete =
    rows.some((row) => row.isDefault) &&
    rows.some((row) => row.purpose === 'TRANSIT');
  if (complete) return rows;
  await ensureGarageWarehouses(m, branch);
  return load();
}

const required = (row: GarageWarehouseRow | undefined, label: string) => {
  if (!row) throw new BadRequestException(`Chi nhánh chưa có ${label}`);
  return row.id;
};

/** Kho nhận hàng mặc định của chi nhánh (Kho chính). */
export async function receivingWarehouseId(
  m: Queryable,
  branchId: string | null,
): Promise<string> {
  const rows = await activeWarehouses(m, branchId);
  return required(
    rows.find((row) => row.isDefault),
    'kho chính mặc định',
  );
}

/** Kho nhận lại hàng khi đảo phiếu xuất: đúng kho đã lấy, kho đó đã đóng thì về kho chính mặc định. */
export async function returningWarehouseId(
  m: Queryable,
  branchId: string | null,
  warehouseId: string,
): Promise<string> {
  const rows = await activeWarehouses(m, branchId);
  return required(
    rows.find((row) => row.id === warehouseId) ??
      rows.find((row) => row.isDefault),
    'kho chính mặc định',
  );
}

/** Kho chứa hàng đã gửi đi mà chi nhánh nhận chưa xác nhận. */
export async function transitWarehouseId(
  m: Queryable,
  branchId: string,
): Promise<string> {
  const rows = await activeWarehouses(m, branchId);
  return required(
    rows.find((row) => row.purpose === 'TRANSIT'),
    'kho hàng đang chuyển',
  );
}

/** Các kho cấp hàng cho phiếu xuất khi phiếu không chọn kho: kho xưởng trước, rồi kho chính. */
export async function pickingWarehouseIds(
  m: Queryable,
  branchId: string | null,
): Promise<string[]> {
  return (await activeWarehouses(m, branchId))
    .filter((row) => row.purpose === 'WORKSHOP' || row.purpose === 'MAIN')
    .map((row) => row.id);
}

/** Mọi kho đang giữ hàng tại chi nhánh, kể cả hàng lỗi; không tính hàng đang trên đường. */
export async function onSiteWarehouseIds(
  m: Queryable,
  branchId: string | null,
): Promise<string[]> {
  return (await activeWarehouses(m, branchId))
    .filter((row) => row.purpose !== 'TRANSIT')
    .map((row) => row.id);
}

/** Kho người dùng chọn trên phiếu: đang dùng, thuộc chi nhánh của phiếu và không phải kho đang chuyển. */
export async function findSelectableWarehouse(
  m: Queryable,
  branchId: string | null | undefined,
  warehouseId: string,
): Promise<GarageWarehouseRow | null> {
  const rows = await activeWarehouses(m, branchId ?? null);
  return (
    rows.find((row) => row.id === warehouseId && row.purpose !== 'TRANSIT') ??
    null
  );
}

/** Như `findSelectableWarehouse` nhưng không dùng được thì 400. Không chọn kho thì bỏ qua. */
export async function assertSelectableWarehouse(
  m: Queryable,
  branchId: string | null | undefined,
  warehouseId: string | null | undefined,
): Promise<void> {
  if (!warehouseId) return;
  if (!(await findSelectableWarehouse(m, branchId, warehouseId))) {
    throw new BadRequestException(
      'Kho đã chọn không thuộc chi nhánh của phiếu hoặc đã ngừng dùng. Hãy chọn lại kho.',
    );
  }
}
