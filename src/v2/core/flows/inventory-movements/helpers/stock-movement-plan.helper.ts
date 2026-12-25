import { BadRequestException } from '@nestjs/common';
import type {
  StockInvoiceFlag,
  StockLedgerConfig,
  StockMoveLine,
} from '../contracts/inventory-movements-core.contract';
import type { BaseStockBalanceEntity } from '../entities/ledger/base-stock-balance.entity';
import type { StockLedgerKey } from '../services/stock-balance.service';
import type { StockWarehouseQty } from '../services/stock-warehouse-balance.service';
import { roundTo, toNumber } from './decimal.helper';

/** Thông tin chứng từ gốc của một lần ghi sổ hoặc đảo sổ. */
export interface StockDocumentContext {
  branchId: string | null;
  documentType: string;
  documentId: string;
  transactionDate: Date;
  createdBy: string | null;
}

/** Phần của một dòng đã ghi vào một ngăn tồn (và một kho, khi sổ theo dõi kho). */
export interface StockAllocation {
  invoiceFlag: StockInvoiceFlag;
  qty: number;
  unitCost: number;
  warehouseId?: string;
}

export interface PostedStockLine extends StockMoveLine {
  /** Giá đơn vị thực tế đã ghi sổ: giá nhập với IN, giá vốn (bình quân các ngăn) với OUT. */
  appliedUnitCost: number;
  /** Giá trị đã ghi sổ, bằng tổng số lượng × giá của từng ngăn. */
  appliedAmount: number;
  allocations: StockAllocation[];
}

/** Phần dự định lấy của một dòng xuất: ngăn nào, kho nào, bao nhiêu. */
export interface PlannedTake {
  key: StockLedgerKey;
  qty: number;
  warehouseId?: string;
}

export interface LockedBucket {
  key: StockLedgerKey;
  balance: BaseStockBalanceEntity;
}

export function toKey(
  config: StockLedgerConfig,
  ctx: StockDocumentContext,
  itemCode: string,
  invoiceFlag: StockInvoiceFlag,
): StockLedgerKey {
  return {
    ledgerScope: config.ledgerScope,
    branchId: ctx.branchId ?? null,
    itemCode,
    invoiceFlag,
  };
}

export function bucketsOf(
  config: StockLedgerConfig,
): readonly StockInvoiceFlag[] {
  return config.invoiceBuckets?.length ? config.invoiceBuckets : [0];
}

export function sumQty(parts: readonly { qty: number }[]): number {
  return roundTo(
    parts.reduce((sum, part) => sum + part.qty, 0),
    3,
  );
}

export function onHandOf(rows: readonly LockedBucket[]): number {
  return sumQty(rows.map((row) => ({ qty: toNumber(row.balance.qtyOnHand) })));
}

/** Chia số cần lấy theo thứ tự ngăn; có `from` thì mỗi ngăn chỉ lấy được phần nằm ở kho đó. */
export function planTakes(
  rows: readonly LockedBucket[],
  need: number,
  from?: { warehouseId: string; stock: readonly StockWarehouseQty[] },
): PlannedTake[] {
  const takes: PlannedTake[] = [];
  let left = need;
  for (const { key, balance } of rows) {
    const inWarehouse = from?.stock.find(
      (s) =>
        s.warehouseId === from.warehouseId && s.invoiceFlag === key.invoiceFlag,
    );
    const available = from
      ? (inWarehouse?.qty ?? 0)
      : toNumber(balance.qtyOnHand);
    const qty = roundTo(Math.min(available, left), 3);
    if (qty <= 0) continue;
    takes.push({ key, qty, ...(from && { warehouseId: from.warehouseId }) });
    left = roundTo(left - qty, 3);
    if (left <= 0) break;
  }
  return takes;
}

export function summarize(
  line: StockMoveLine,
  allocations: StockAllocation[],
): PostedStockLine {
  const appliedAmount = roundTo(
    allocations.reduce((sum, a) => sum + roundTo(a.qty * a.unitCost, 2), 0),
    2,
  );
  return {
    ...line,
    allocations,
    appliedAmount,
    appliedUnitCost:
      allocations.length === 1
        ? allocations[0].unitCost
        : roundTo(appliedAmount / line.qty, 2),
  };
}

export function validateQty(line: { itemCode: string; qty: number }): void {
  if (!line.itemCode) {
    throw new BadRequestException('Dòng phiếu thiếu mã hàng');
  }
  if (!(line.qty > 0)) {
    throw new BadRequestException(
      `Số lượng của ${line.itemCode} phải lớn hơn 0`,
    );
  }
}

export function validateLine(line: StockMoveLine): void {
  validateQty(line);
  if (
    line.direction === 'IN' &&
    (line.unitCost === undefined || line.unitCost === null || line.unitCost < 0)
  ) {
    throw new BadRequestException(
      `Dòng nhập ${line.itemCode} thiếu giá hợp lệ`,
    );
  }
}

export function compareItemCode(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
