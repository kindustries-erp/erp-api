import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { EntityManager } from 'typeorm';
import type {
  StockInvoiceFlag,
  StockLedgerConfig,
  StockMoveLine,
} from '../contracts/inventory-movements-core.contract';
import type { BaseStockBalanceEntity } from '../entities/ledger/base-stock-balance.entity';
import type { BaseStockTransactionEntity } from '../entities/ledger/base-stock-transaction.entity';
import { costingStrategyFor } from '../costing/costing.factory';
import { roundTo, toNumber } from '../helpers/decimal.helper';
import { StockBalanceService, StockLedgerKey } from './stock-balance.service';

/** Thông tin chứng từ gốc của một lần ghi sổ hoặc đảo sổ. */
export interface StockDocumentContext {
  branchId: string | null;
  documentType: string;
  documentId: string;
  transactionDate: Date;
  createdBy: string | null;
}

/** Phần của một dòng đã ghi vào một ngăn tồn. */
export interface StockAllocation {
  invoiceFlag: StockInvoiceFlag;
  qty: number;
  unitCost: number;
}

export interface PostedStockLine extends StockMoveLine {
  /** Giá đơn vị thực tế đã ghi sổ: giá nhập với IN, giá vốn (bình quân các ngăn) với OUT. */
  appliedUnitCost: number;
  /** Giá trị đã ghi sổ, bằng tổng số lượng × giá của từng ngăn. */
  appliedAmount: number;
  allocations: StockAllocation[];
}

const CANCEL_SUFFIX = '_CANCEL';

/**
 * Điều phối cộng/trừ tồn cho một chứng từ. Chạy trong transaction của chứng từ (đã khóa header),
 * khóa từng dòng số dư theo thứ tự mã hàng để tránh deadlock, và ghi sổ giao dịch cho mỗi dòng.
 * Mỗi mã có thể có hai ngăn (có/không hóa đơn) với số lượng và giá riêng; xuất qua nhiều ngăn thì
 * mỗi ngăn một dòng trong sổ giao dịch. Tồn âm không được phép: xuất thiếu thì ném lỗi, không cắt về 0.
 */
@Injectable()
export class StockMovementEngineService {
  constructor(private readonly balances: StockBalanceService) {}

  async post(
    manager: EntityManager,
    config: StockLedgerConfig,
    ctx: StockDocumentContext,
    lines: StockMoveLine[],
  ): Promise<PostedStockLine[]> {
    const results = new Map<number, PostedStockLine>();

    const ordered = lines
      .map((line, index) => ({ line, index }))
      .sort((a, b) => compareItemCode(a.line.itemCode, b.line.itemCode));

    for (const { line, index } of ordered) {
      validateLine(line);
      const allocations =
        line.direction === 'OUT'
          ? await this.issue(manager, config, ctx, line)
          : await this.receive(manager, config, ctx, line);
      results.set(index, summarize(line, allocations));
    }

    return lines.map((_, index) => results.get(index) as PostedStockLine);
  }

  /** Nhập vào một ngăn: ngăn khai báo trên dòng, không có thì ngăn đầu của sổ. */
  private async receive(
    manager: EntityManager,
    config: StockLedgerConfig,
    ctx: StockDocumentContext,
    line: StockMoveLine,
  ): Promise<StockAllocation[]> {
    const flag = line.invoiceFlag ?? bucketsOf(config)[0];
    const key = toKey(config, ctx, line.itemCode, flag);
    await this.balances.ensureRow(
      manager,
      config.tables,
      key,
      line.itemName,
      line.unit,
    );
    const balance = await this.balances.lockRow(manager, config.tables, key);
    const unitCost = toNumber(line.unitCost);
    await costingStrategyFor(config.costingMethod).receive(
      {
        manager,
        balance,
        transactionDate: ctx.transactionDate,
        tables: config.tables,
      },
      line.qty,
      unitCost,
    );
    await manager.save(config.tables.balance, balance);
    await this.writeTransaction(
      manager,
      config,
      ctx,
      key,
      line,
      line.qty,
      unitCost,
      'IN',
    );
    return [{ invoiceFlag: flag, qty: line.qty, unitCost }];
  }

  /** Xuất lần lượt từng ngăn. Khóa và cộng đủ các ngăn trước, thiếu thì từ chối cả dòng. */
  private async issue(
    manager: EntityManager,
    config: StockLedgerConfig,
    ctx: StockDocumentContext,
    line: StockMoveLine,
  ): Promise<StockAllocation[]> {
    const flags =
      line.invoiceFlag !== undefined
        ? [line.invoiceFlag]
        : line.bucketOrder?.length
          ? line.bucketOrder
          : bucketsOf(config);
    const rows: { key: StockLedgerKey; balance: BaseStockBalanceEntity }[] = [];
    for (const flag of flags) {
      const key = toKey(config, ctx, line.itemCode, flag);
      const balance = await this.balances.lockRowIfExists(
        manager,
        config.tables,
        key,
      );
      if (balance) rows.push({ key, balance });
    }
    const onHand = roundTo(
      rows.reduce((sum, row) => sum + toNumber(row.balance.qtyOnHand), 0),
      3,
    );
    if (onHand < line.qty) {
      throw new BadRequestException(
        `Tồn kho không đủ cho ${line.itemCode}: còn ${onHand}, cần ${line.qty}`,
      );
    }

    const strategy = costingStrategyFor(config.costingMethod);
    const allocations: StockAllocation[] = [];
    let need = line.qty;
    for (const { key, balance } of rows) {
      const take = roundTo(Math.min(toNumber(balance.qtyOnHand), need), 3);
      if (take <= 0) continue;
      const unitCost = await strategy.issue(
        {
          manager,
          balance,
          transactionDate: ctx.transactionDate,
          tables: config.tables,
        },
        take,
      );
      await manager.save(config.tables.balance, balance);
      await this.writeTransaction(
        manager,
        config,
        ctx,
        key,
        line,
        take,
        unitCost,
        'OUT',
      );
      allocations.push({ invoiceFlag: key.invoiceFlag, qty: take, unitCost });
      need = roundTo(need - take, 3);
      if (need <= 0) break;
    }
    return allocations;
  }

  /**
   * Đảo toàn bộ tồn đã ghi của một chứng từ. Mỗi dòng gốc được đảo đúng số lượng và giá đã ghi,
   * nên giá trị tồn quay về đúng như trước khi ghi sổ. Ghi thêm bút toán _CANCEL, không xóa bút toán gốc.
   */
  async reverse(
    manager: EntityManager,
    config: StockLedgerConfig,
    ctx: StockDocumentContext,
  ): Promise<void> {
    const txRepo = manager.getRepository(config.tables.transaction);
    const originals = await txRepo.find({
      where: {
        ledgerScope: config.ledgerScope,
        documentType: ctx.documentType,
        documentId: ctx.documentId,
      },
      order: { itemCode: 'ASC', createdAt: 'ASC', id: 'ASC' },
    });
    if (originals.some((row) => row.transactionType.endsWith(CANCEL_SUFFIX))) {
      throw new ConflictException('Chứng từ đã được đảo sổ trước đó');
    }

    const strategy = costingStrategyFor(config.costingMethod);
    for (const row of originals) {
      const key: StockLedgerKey = {
        ledgerScope: row.ledgerScope,
        branchId: row.branchId,
        itemCode: row.itemCode,
        invoiceFlag: row.invoiceFlag as StockInvoiceFlag,
      };
      const balance = await this.balances.lockRow(manager, config.tables, key);
      const txCtx = {
        manager,
        balance,
        transactionDate: ctx.transactionDate,
        tables: config.tables,
      };
      const qtyIn = toNumber(row.qtyIn);
      const qtyOut = toNumber(row.qtyOut);
      const unitCost = toNumber(row.unitCost);

      if (qtyIn > 0) {
        if (toNumber(balance.qtyOnHand) < qtyIn) {
          throw new BadRequestException(
            `Không thể hủy: tồn ${row.itemCode} không đủ để hoàn nhập ${qtyIn}`,
          );
        }
        await strategy.withdrawReceived(txCtx, qtyIn, unitCost);
        await manager.save(config.tables.balance, balance);
        // Đảo phiếu nhập là một lần xuất: ghi vào cột qtyOut.
        await this.writeReversal(manager, config, row, ctx, 0, qtyIn, unitCost);
      } else if (qtyOut > 0) {
        await strategy.receive(txCtx, qtyOut, unitCost);
        await manager.save(config.tables.balance, balance);
        // Đảo phiếu xuất là một lần nhập lại: ghi vào cột qtyIn.
        await this.writeReversal(
          manager,
          config,
          row,
          ctx,
          qtyOut,
          0,
          unitCost,
        );
      }
    }
  }

  private async writeTransaction(
    manager: EntityManager,
    config: StockLedgerConfig,
    ctx: StockDocumentContext,
    key: StockLedgerKey,
    line: StockMoveLine,
    qty: number,
    unitCost: number,
    side: 'IN' | 'OUT',
  ): Promise<void> {
    await manager.getRepository(config.tables.transaction).insert({
      ledgerScope: config.ledgerScope,
      branchId: key.branchId,
      itemCode: key.itemCode,
      invoiceFlag: key.invoiceFlag,
      transactionType: line.transactionType,
      documentType: ctx.documentType,
      documentId: ctx.documentId,
      qtyIn: String(side === 'IN' ? qty : 0),
      qtyOut: String(side === 'OUT' ? qty : 0),
      unitCost: String(roundTo(unitCost, 2)),
      transactionDate: ctx.transactionDate,
      createdBy: ctx.createdBy,
    });
  }

  private async writeReversal(
    manager: EntityManager,
    config: StockLedgerConfig,
    original: BaseStockTransactionEntity,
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
    });
  }
}

function toKey(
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

function bucketsOf(config: StockLedgerConfig): readonly StockInvoiceFlag[] {
  return config.invoiceBuckets?.length ? config.invoiceBuckets : [0];
}

function summarize(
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

function validateLine(line: StockMoveLine): void {
  if (!line.itemCode) {
    throw new BadRequestException('Dòng phiếu thiếu mã hàng');
  }
  if (!(line.qty > 0)) {
    throw new BadRequestException(
      `Số lượng của ${line.itemCode} phải lớn hơn 0`,
    );
  }
  if (
    line.direction === 'IN' &&
    (line.unitCost === undefined || line.unitCost === null || line.unitCost < 0)
  ) {
    throw new BadRequestException(
      `Dòng nhập ${line.itemCode} thiếu giá hợp lệ`,
    );
  }
}

function compareItemCode(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
