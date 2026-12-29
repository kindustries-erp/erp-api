import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

import type { StockMovementEngineService } from '@/v2/core/flows/inventory-movements';
import { INVENTORY_MOVEMENTS_GARAGE_LEDGER as REAL_LEDGER } from '@/v2/modules/inventory-movements-garage-ledger/config/inventory-movements-garage-ledger.config';
import { onSiteWarehouseIds } from '@/v2/modules/warehouses-garage/helpers/garage-warehouse-lookup.helper';
import { bucketOnHandSql } from './receipt-offset.sql';

const EPS = 0.0005;
const round3 = (value: number) => Math.round(value * 1000) / 1000;

export interface InvoiceBucketMove {
  line: {
    itemCode: string | null;
    itemName: string;
    unit: string | null;
    branchId: string | null;
  };
  qty: number;
  /** Ngăn đang chứa hàng: 0 không hóa đơn, 1 có hóa đơn. Hàng sang ngăn còn lại. */
  from: 0 | 1;
  documentType: string;
  documentId: string;
  transactionDate: Date;
  actor: string | null;
  /** Động từ trong thông báo lỗi, ví dụ `bù`, `chốt`. */
  action: string;
}

/**
 * Chuyển hàng của một dòng phiếu nhập giữa hai ngăn hóa đơn trong sổ kho thật, giữ nguyên kho và giá vốn. Chỉ
 * chuyển phần còn trong kho; phần đã xuất trả về ở `issuedQty` để bút toán chuyển giữa hai sổ. Hàng đã điều
 * chuyển đi mà chưa xuất dùng thì 400. Phải gọi trong transaction đã khóa dòng phiếu nhập.
 */
export async function moveInvoiceBucket(
  m: EntityManager,
  engine: StockMovementEngineService,
  move: InvoiceBucketMove,
): Promise<{ moveQty: number; issuedQty: number }> {
  const { line, from } = move;
  const itemCode = line.itemCode || line.itemName;
  const [stock] = (await m.query(bucketOnHandSql(from), [
    itemCode,
    line.branchId,
  ])) as { onHand: string; movedAway: string; used: string }[];
  const moveQty = round3(
    Math.min(move.qty, Math.max(0, Number(stock?.onHand))),
  );
  const issuedQty = round3(move.qty - moveQty);
  // Hàng đã điều chuyển đi chưa hề xuất dùng: không chuyển giá vốn sang sổ kia cho phần đó được.
  if (Number(stock?.movedAway) > 0 && issuedQty > Number(stock.used) + EPS) {
    throw new BadRequestException(
      `Kho của chi nhánh nhập chỉ còn ${moveQty}, đã xuất dùng ${Number(stock.used)}; phần còn lại đang chuyển hoặc đã sang chi nhánh khác. Hãy chuyển hàng về trước hoặc giảm số lượng ${move.action}.`,
    );
  }
  if (moveQty <= 0) return { moveQty, issuedQty };

  const ctx = {
    branchId: line.branchId,
    documentType: move.documentType,
    documentId: move.documentId,
    transactionDate: move.transactionDate,
    createdBy: move.actor,
  };
  const base = {
    itemCode,
    itemName: line.itemName,
    unit: line.unit || 'Cái',
    qty: moveQty,
    transactionType: 'ADJUSTMENT' as const,
  };
  const to: 0 | 1 = from === 0 ? 1 : 0;
  // Hàng nằm ở kho nào cũng đổi ngăn được, kể cả kho hàng lỗi.
  const warehouseOrder = await onSiteWarehouseIds(m, line.branchId);
  try {
    await m.transaction(async (savepoint) => {
      const [out] = await engine.post(savepoint, REAL_LEDGER, ctx, [
        { ...base, direction: 'OUT', invoiceFlag: from, warehouseOrder },
      ]);
      await engine.post(
        savepoint,
        REAL_LEDGER,
        ctx,
        out.allocations.map((part) => ({
          ...base,
          qty: part.qty,
          warehouseId: part.warehouseId,
          direction: 'IN' as const,
          invoiceFlag: to,
          unitCost: part.unitCost,
        })),
      );
    });
  } catch (error) {
    if (!(error instanceof BadRequestException)) throw error;
    throw new BadRequestException(
      `Không chuyển được hàng sang ngăn ${to === 1 ? 'có' : 'không'} hóa đơn: ${error.message}`,
    );
  }
  return { moveQty, issuedQty };
}

/** Số lượng của một dòng hóa đơn đã khớp với phiếu nhập chờ hóa đơn. Liên kết chưa lưu thì là 0. */
export async function matchedQtyOfLink(
  m: EntityManager,
  linkId: string | undefined,
): Promise<number> {
  if (!linkId) return 0;
  const [row] = (await m.query(
    `SELECT COALESCE(SUM("qty"), 0) AS "matchedQty"
       FROM "goods_receipt_invoice_matches_garage"
      WHERE "link_id" = $1 AND "removed_at" IS NULL`,
    [linkId],
  )) as { matchedQty: string }[];
  return Number(row?.matchedQty ?? 0);
}
