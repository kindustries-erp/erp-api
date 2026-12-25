import { BadRequestException, ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type {
  ProcurementFlowFulfilmentItem,
  ProcurementFlowStockDocument,
  ProcurementFlowStockLine,
} from '@/v2/core/flows/procurement';
import { resolveGarageBranchId } from '@/v2/modules/branches-management/helpers/garage-branch.helper';
import { GarageGoodsReceipt } from '@/v2/modules/goods-receipts-garage/entities/garage-goods-receipt.entity';
import { GarageGoodsReceiptLine } from '@/v2/modules/goods-receipts-garage/entities/garage-goods-receipt-line.entity';
import { InventoryMovementsGarageTransaction } from '@/v2/modules/inventory-movements-garage-ledger/entities/inventory-movements-garage-transaction.entity';
import { GarageProcurementOrder } from '@/v2/modules/procurement-orders-garage/entities/procurement-order.entity';

/** Loại chứng từ ghi vào sổ tồn garage khi phiếu nhập kho được ghi sổ. */
export const GARAGE_GOODS_RECEIPT_DOC_TYPE = 'GOODS_RECEIPT_GARAGE';

/** Mỗi dòng phiếu nhập gắn đơn mua phải trỏ tới một dòng đơn mua. */
export function toFulfilmentItems(
  lines: GarageGoodsReceiptLine[],
): ProcurementFlowFulfilmentItem[] {
  return lines.map((line) => {
    if (!line.procurementOrderLineId) {
      throw new BadRequestException(
        `Dòng ${line.lineNo} chưa gắn dòng đơn mua`,
      );
    }
    return {
      orderLineId: line.procurementOrderLineId,
      qty: Number(line.qtyReceived || 0),
    };
  });
}

/** Dòng phiếu nhập → dòng nhập sổ tồn. Dòng thiếu mã hàng dùng tên hàng làm mã; cờ hóa đơn quyết định ngăn tồn. */
export function toStockLines(
  lines: GarageGoodsReceiptLine[],
  warehouseId?: string | null,
): ProcurementFlowStockLine[] {
  return lines.map((line) => ({
    itemCode: line.itemCode || line.itemName,
    itemName: line.itemName,
    unit: line.unit || 'Cái',
    qty: Number(line.qtyReceived || 0),
    unitCost: Number(line.unitCost || 0),
    invoiceFlag: line.hasInvoice === false ? 0 : 1,
    ...(warehouseId && { warehouseId }),
  }));
}

/**
 * Chứng từ gốc ghi vào sổ tồn: chính phiếu nhập. Chi nhánh trống ghi null.
 * `createdBy` là người ghi sổ hoặc hoàn nhập; thiếu thì lấy người lập phiếu.
 */
export function toStockDocument(
  receipt: GarageGoodsReceipt,
  actorId: string | null,
): ProcurementFlowStockDocument {
  const date = new Date(receipt.receiptDate);
  return {
    branchId: receipt.branchId ?? null,
    documentType: GARAGE_GOODS_RECEIPT_DOC_TYPE,
    documentId: receipt.id,
    transactionDate: Number.isNaN(date.getTime()) ? new Date() : date,
    createdBy: actorId ?? receipt.createdBy ?? null,
  };
}

/** Dòng phiếu nhập gắn đơn mua phải có dòng đơn mua tương ứng và cùng chi nhánh, NCC với đơn. */
export async function assertReceiptMatchesOrder(
  manager: EntityManager,
  receipt: GarageGoodsReceipt,
  lines: GarageGoodsReceiptLine[],
): Promise<void> {
  const order = await manager.findOne(GarageProcurementOrder, {
    where: {
      id: receipt.garageProcurementOrderId as string,
      isDeleted: false,
    },
  });
  if (!order) {
    throw new BadRequestException('Không tìm thấy đơn mua garage liên kết');
  }
  // Đơn cũ trống chi nhánh được hiểu là chi nhánh mặc định của garage.
  if (
    (await resolveGarageBranchId(manager, receipt.branchId)) !==
    (await resolveGarageBranchId(manager, order.branchId))
  ) {
    throw new BadRequestException('Phiếu nhập khác chi nhánh với đơn mua');
  }
  // Một bên còn trống thì `settleReceiptSupplier` chốt theo bên kia
  if (
    receipt.supplierId &&
    order.supplierId &&
    receipt.supplierId !== order.supplierId
  ) {
    throw new BadRequestException('Phiếu nhập khác nhà cung cấp với đơn mua');
  }
  toFulfilmentItems(lines);
}

export const GOODS_USED_MESSAGE =
  'Hàng đã xuất/điều chỉnh sau khi nhập kho, không thể hoàn nhập';

/** Chứng từ của giao dịch `t` còn làm lệch tồn ở đúng mã, ngăn và chi nhánh; hủy rồi thì tổng nhập xuất bằng 0. */
const STILL_IN_EFFECT = `(
  SELECT SUM(d.qty_in - d.qty_out) FROM garage_stock_transactions d
   WHERE d.document_type = t.document_type AND d.document_id = t.document_id
     AND d.ledger_scope = t.ledger_scope AND d.item_code = t.item_code
     AND d.invoice_flag = t.invoice_flag
     AND d.branch_id IS NOT DISTINCT FROM t.branch_id
) <> 0`;

/**
 * Lý do chặn hoàn nhập, hoặc null nếu hàng chưa dùng: sau lúc ghi sổ phiếu không có phiếu xuất/điều chỉnh/chuyển chi nhánh
 * nào còn hiệu lực của cùng mã hàng, ngăn hóa đơn và chi nhánh trong sổ garage_stock_transactions.
 * Phiếu xuất/điều chỉnh đã hủy (kho đã hoàn đủ) không tính là đã dùng hàng.
 */
export async function findReverseBlockedReason(
  manager: EntityManager,
  receipt: GarageGoodsReceipt,
  lines: GarageGoodsReceiptLine[],
): Promise<string | null> {
  const buckets = [
    ...new Set(
      toStockLines(lines).map((l) => `${l.invoiceFlag ?? 0}:${l.itemCode}`),
    ),
  ];
  if (buckets.length === 0) return null;
  const repo = manager.getRepository(InventoryMovementsGarageTransaction);
  const posted = await repo
    .createQueryBuilder('t')
    .select('MIN(t.createdAt)', 'at')
    .where('t.documentType = :dt AND t.documentId = :id', {
      dt: GARAGE_GOODS_RECEIPT_DOC_TYPE,
      id: receipt.id,
    })
    .andWhere("t.transactionType = 'RECEIPT'")
    .getRawOne<{ at: Date | null }>();
  if (!posted?.at) return null;
  const qb = repo
    .createQueryBuilder('t')
    .where("t.invoiceFlag || ':' || t.itemCode IN (:...buckets)", { buckets })
    .andWhere("t.transactionType IN ('ISSUE', 'ADJUSTMENT', 'TRANSFER_BRANCH')")
    .andWhere('t.createdAt > :at', { at: posted.at })
    .andWhere(STILL_IN_EFFECT);
  if (receipt.branchId) {
    qb.andWhere('t.branchId = :branch', { branch: receipt.branchId });
  } else {
    qb.andWhere('t.branchId IS NULL');
  }
  return (await qb.getCount()) > 0 ? GOODS_USED_MESSAGE : null;
}

/** Số các hóa đơn thay thế đang bù cho dòng của phiếu nhập (đã chuyển hàng hoặc công nợ sang sổ có hóa đơn). */
export async function findOffsettingInvoices(
  manager: EntityManager,
  receiptId: string,
): Promise<string[]> {
  const rows = (await manager.query(
    `SELECT DISTINCT inv."invoice_no" AS "invoiceNo"
       FROM "invoice_item_links_garage" l
       JOIN "goods_receipt_lines_garage" rl ON rl."id" = l."offset_receipt_line_id"
       JOIN "finance_invoices" inv ON inv."id" = l."invoice_id"
      WHERE rl."garage_goods_receipt_id" = $1 AND l."offset_posting_id" IS NOT NULL
      ORDER BY 1`,
    [receiptId],
  )) as { invoiceNo: string }[];
  return rows.map((row) => row.invoiceNo);
}

/** Phiếu có dòng đang chốt không có hóa đơn: hàng đã sang ngăn khác nên phải bỏ chốt trước khi hoàn nhập. */
export async function hasConfirmedNoInvoice(
  manager: EntityManager,
  receiptId: string,
): Promise<boolean> {
  const rows = (await manager.query(
    `SELECT 1 FROM "goods_receipt_no_invoice_garage" n
       JOIN "goods_receipt_lines_garage" rl ON rl."id" = n."receipt_line_id"
      WHERE rl."garage_goods_receipt_id" = $1 AND n."reverted_at" IS NULL LIMIT 1`,
    [receiptId],
  )) as unknown[];
  return rows.length > 0;
}

export const NO_INVOICE_CONFIRMED_MESSAGE =
  'Phiếu nhập có dòng đã chốt không có hóa đơn. Bấm Chờ lại hóa đơn trên phiếu trước khi hủy.';

/**
 * Chỉ cho hoàn nhập khi hàng của phiếu chưa xuất/điều chỉnh (đã dùng thì ném lỗi nghiệp vụ). Phiếu đang được
 * hóa đơn thay thế bù thì báo rõ hóa đơn cần gỡ bù trước, thay vì báo chung là hàng đã dùng.
 */
export async function assertGoodsUnused(
  manager: EntityManager,
  receipt: GarageGoodsReceipt,
  lines: GarageGoodsReceiptLine[],
): Promise<void> {
  const invoices = await findOffsettingInvoices(manager, receipt.id);
  if (invoices.length > 0) {
    throw new ConflictException(
      `Phiếu nhập đang được hóa đơn ${invoices.join(', ')} bù. Gỡ phần bù ở tab Ghép dòng hóa đơn trước khi hủy phiếu.`,
    );
  }
  if (await hasConfirmedNoInvoice(manager, receipt.id)) {
    throw new ConflictException(NO_INVOICE_CONFIRMED_MESSAGE);
  }
  const reason = await findReverseBlockedReason(manager, receipt, lines);
  if (reason) throw new ConflictException(reason);
}
