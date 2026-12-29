import type { EntityManager } from 'typeorm';
import { INVENTORY_MOVEMENTS_GARAGE_LEDGER } from '@/v2/modules/inventory-movements-garage-ledger/config/inventory-movements-garage-ledger.config';
import {
  onSiteWarehouseIds,
  pickingWarehouseIds,
} from '@/v2/modules/warehouses-garage/helpers/garage-warehouse-lookup.helper';
import type { GarageIssuePendingDto } from '../dto/inventory-movements-garage-issue-response.dto';
import type { PlannedIssueLine } from './case-stock-issue.planner';

/**
 * Lý do phiếu xuất của phiếu dịch vụ chưa ghi sổ được: mã chưa có trong danh mục, hoặc các kho được lấy
 * không đủ hàng (cộng cả hàng có và không có hóa đơn). Kho khác cùng chi nhánh còn đủ thì báo riêng, vì chỉ
 * cần điều chuyển hoặc đổi kho chứ không phải mua thêm.
 */
export async function findCaseIssueBlocker(
  m: EntityManager,
  place: { branchId: string; warehouseId: string | null },
  lines: PlannedIssueLine[],
  unknownCodes: string[],
): Promise<GarageIssuePendingDto | null> {
  if (unknownCodes.length > 0) {
    return { reason: 'ITEM_NOT_IN_CATALOG', itemCodes: unknownCodes };
  }
  const allowed = new Set(
    place.warehouseId
      ? [place.warehouseId]
      : await pickingWarehouseIds(m, place.branchId),
  );
  const rows = (await m.query(
    `SELECT "warehouse_id" AS "warehouseId", "item_code" AS "itemCode",
            SUM("qty_on_hand")::float8 AS "qty"
       FROM "garage_stock_warehouse_balances"
      WHERE "ledger_scope" = $1 AND "warehouse_id" = ANY($2::uuid[])
        AND "item_code" = ANY($3::text[])
      GROUP BY 1, 2`,
    [
      INVENTORY_MOVEMENTS_GARAGE_LEDGER.ledgerScope,
      await onSiteWarehouseIds(m, place.branchId),
      lines.map((line) => line.itemCode),
    ],
  )) as { warehouseId: string; itemCode: string; qty: number }[];
  const onHand = (code: string, onlyAllowed: boolean) =>
    rows
      .filter(
        (row) =>
          row.itemCode === code &&
          (!onlyAllowed || allowed.has(row.warehouseId)),
      )
      .reduce((sum, row) => sum + Number(row.qty), 0);
  const short = lines.filter((line) => onHand(line.itemCode, true) < line.qty);
  if (short.length === 0) return null;
  const elsewhere = short.every(
    (line) => onHand(line.itemCode, false) >= line.qty,
  );
  return {
    reason: elsewhere ? 'STOCK_IN_OTHER_WAREHOUSE' : 'INSUFFICIENT_STOCK',
    itemCodes: short.map((line) => line.itemCode),
  };
}
