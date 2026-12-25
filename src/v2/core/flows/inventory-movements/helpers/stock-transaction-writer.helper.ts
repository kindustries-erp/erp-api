import type { EntityManager } from 'typeorm';
import type {
  StockLedgerConfig,
  StockMoveLine,
} from '../contracts/inventory-movements-core.contract';
import type { BaseStockTransactionEntity } from '../entities/ledger/base-stock-transaction.entity';
import type { StockLedgerKey } from '../services/stock-balance.service';
import { roundTo } from './decimal.helper';
import type {
  StockAllocation,
  StockDocumentContext,
} from './stock-movement-plan.helper';

/** Sổ theo dõi kho có thêm cột kho trên dòng giao dịch; cột này do entity của module khai báo. */
export type WarehouseTransaction = BaseStockTransactionEntity & {
  warehouseId?: string | null;
};

export const CANCEL_SUFFIX = '_CANCEL';

/** Ghi một dòng sổ giao dịch cho phần đã nhập hoặc đã xuất. */
export async function writeTransaction(
  manager: EntityManager,
  config: StockLedgerConfig,
  ctx: StockDocumentContext,
  key: StockLedgerKey,
  transactionType: StockMoveLine['transactionType'],
  { qty, unitCost, warehouseId }: StockAllocation,
  side: 'IN' | 'OUT',
): Promise<void> {
  await manager.getRepository(config.tables.transaction).insert({
    ledgerScope: config.ledgerScope,
    branchId: key.branchId,
    itemCode: key.itemCode,
    invoiceFlag: key.invoiceFlag,
    transactionType,
    documentType: ctx.documentType,
    documentId: ctx.documentId,
    qtyIn: String(side === 'IN' ? qty : 0),
    qtyOut: String(side === 'OUT' ? qty : 0),
    unitCost: String(roundTo(unitCost, 2)),
    transactionDate: ctx.transactionDate,
    createdBy: ctx.createdBy,
    ...(warehouseId && { warehouseId }),
  });
}

/** Ghi dòng `_CANCEL` đảo một dòng gốc; không sửa dòng gốc. */
export async function writeReversal(
  manager: EntityManager,
  config: StockLedgerConfig,
  original: WarehouseTransaction,
  ctx: StockDocumentContext,
  qtyIn: number,
  qtyOut: number,
  unitCost: number,
): Promise<void> {
  await manager.getRepository(config.tables.transaction).insert({
    ledgerScope: original.ledgerScope,
    branchId: original.branchId,
    itemCode: original.itemCode,
    invoiceFlag: original.invoiceFlag,
    transactionType: `${original.transactionType}${CANCEL_SUFFIX}`,
    documentType: ctx.documentType,
    documentId: ctx.documentId,
    qtyIn: String(qtyIn),
    qtyOut: String(qtyOut),
    unitCost: String(roundTo(unitCost, 2)),
    transactionDate: ctx.transactionDate,
    createdBy: ctx.createdBy,
    ...(original.warehouseId && { warehouseId: original.warehouseId }),
  });
}
