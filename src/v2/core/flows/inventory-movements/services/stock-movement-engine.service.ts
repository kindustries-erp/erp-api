import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { costingStrategyFor } from '../costing/costing.factory';
import type {
  StockInvoiceFlag,
  StockLedgerConfig,
  StockMoveLine,
} from '../contracts/inventory-movements-core.contract';
import { roundTo, toNumber } from '../helpers/decimal.helper';
import {
  bucketsOf,
  compareItemCode,
  type LockedBucket,
  onHandOf,
  type PlannedTake,
  planTakes,
  type PostedStockLine,
  type StockAllocation,
  type StockDocumentContext,
  sumQty,
  summarize,
  toKey,
  validateLine,
  validateQty,
} from '../helpers/stock-movement-plan.helper';
import {
  CANCEL_SUFFIX,
  type WarehouseTransaction,
  writeReversal,
  writeTransaction,
} from '../helpers/stock-transaction-writer.helper';
import { StockBalanceService, StockLedgerKey } from './stock-balance.service';
import { StockWarehouseBalanceService } from './stock-warehouse-balance.service';

export type {
  PostedStockLine,
  StockAllocation,
  StockDocumentContext,
} from '../helpers/stock-movement-plan.helper';

/** Một dòng chuyển hàng giữa hai kho của cùng chi nhánh. */
export interface StockWarehouseMoveLine {
  itemCode: string;
  qty: number;
  fromWarehouseId: string;
  toWarehouseId: string;
}

/**
 * Điều phối cộng/trừ tồn cho một chứng từ. Chạy trong transaction của chứng từ (đã khóa header),
 * khóa từng dòng số dư theo thứ tự mã hàng để tránh deadlock, và ghi sổ giao dịch cho mỗi dòng.
 * Mỗi mã có thể có hai ngăn (có/không hóa đơn) với số lượng và giá riêng; xuất qua nhiều ngăn thì
 * mỗi ngăn một dòng trong sổ giao dịch. Tồn âm không được phép: xuất thiếu thì ném lỗi, không cắt về 0.
 */
@Injectable()
export class StockMovementEngineService {
  constructor(
    private readonly balances: StockBalanceService,
    private readonly warehouseBalances: StockWarehouseBalanceService,
  ) {}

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
    const warehouseId = config.warehouses
      ? line.warehouseId ||
        (await config.warehouses.receiving(manager, key.branchId))
      : undefined;
    if (warehouseId) {
      await this.warehouseBalances.add(
        manager,
        config,
        { warehouseId, itemCode: line.itemCode, invoiceFlag: flag },
        line.qty,
      );
    }
    const allocation: StockAllocation = {
      invoiceFlag: flag,
      qty: line.qty,
      unitCost,
      ...(warehouseId && { warehouseId }),
    };
    await writeTransaction(
      manager,
      config,
      ctx,
      key,
      line.transactionType,
      allocation,
      'IN',
    );
    return [allocation];
  }

  /**
   * Xuất lần lượt từng ngăn; sổ theo dõi kho thì đi từng kho trước, trong kho mới tới thứ tự ngăn.
   * Khóa và cộng đủ trước, thiếu thì từ chối cả dòng.
   */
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
    const rows = await this.lockBuckets(
      manager,
      config,
      ctx,
      line.itemCode,
      flags,
    );
    const onHand = onHandOf(rows);
    if (onHand < line.qty) {
      throw new BadRequestException(
        `Tồn kho không đủ cho ${line.itemCode}: còn ${onHand}, cần ${line.qty}`,
      );
    }
    let takes: PlannedTake[];
    if (config.warehouses) {
      const order = line.warehouseId
        ? [line.warehouseId]
        : line.warehouseOrder?.length
          ? line.warehouseOrder
          : await config.warehouses.picking(manager, ctx.branchId ?? null);
      takes = await this.planWarehouseTakes(manager, config, rows, order, line);
    } else {
      takes = planTakes(rows, line.qty);
    }

    // Giá vốn tính một lần cho mỗi ngăn: lấy ở nhiều kho vẫn cùng một giá.
    const strategy = costingStrategyFor(config.costingMethod);
    const costs = new Map<StockInvoiceFlag, number>();
    for (const { key, balance } of rows) {
      const total = sumQty(takes.filter((take) => take.key === key));
      if (total <= 0) continue;
      costs.set(
        key.invoiceFlag,
        await strategy.issue(
          {
            manager,
            balance,
            transactionDate: ctx.transactionDate,
            tables: config.tables,
          },
          total,
        ),
      );
      await manager.save(config.tables.balance, balance);
    }

    const allocations: StockAllocation[] = [];
    for (const { key, qty, warehouseId } of takes) {
      const allocation: StockAllocation = {
        invoiceFlag: key.invoiceFlag,
        qty,
        unitCost: costs.get(key.invoiceFlag) ?? 0,
        ...(warehouseId && { warehouseId }),
      };
      if (warehouseId) {
        await this.warehouseBalances.take(
          manager,
          config,
          {
            warehouseId,
            itemCode: line.itemCode,
            invoiceFlag: key.invoiceFlag,
          },
          qty,
          `Kho không còn đủ ${qty} ${line.itemCode}`,
        );
      }
      await writeTransaction(
        manager,
        config,
        ctx,
        key,
        line.transactionType,
        allocation,
        'OUT',
      );
      allocations.push(allocation);
    }
    return allocations;
  }

  /**
   * Chuyển hàng giữa hai kho cùng chi nhánh: chỉ đổi số lượng theo kho, giữ nguyên ngăn hóa đơn, số dư và
   * giá vốn của chi nhánh. Ghi hai dòng `TRANSFER` (ra kho gửi, vào kho nhận) để thẻ kho từng kho đủ dấu vết.
   */
  async moveBetweenWarehouses(
    manager: EntityManager,
    config: StockLedgerConfig,
    ctx: StockDocumentContext,
    lines: StockWarehouseMoveLine[],
  ): Promise<StockAllocation[][]> {
    if (!config.warehouses) {
      throw new BadRequestException('Sổ này không theo dõi tồn theo kho');
    }
    const results: StockAllocation[][] = lines.map(() => []);
    const ordered = lines
      .map((line, index) => ({ line, index }))
      .sort((a, b) => compareItemCode(a.line.itemCode, b.line.itemCode));
    for (const { line, index } of ordered) {
      validateQty(line);
      const rows = await this.lockBuckets(
        manager,
        config,
        ctx,
        line.itemCode,
        bucketsOf(config),
      );
      const takes = await this.planWarehouseTakes(
        manager,
        config,
        rows,
        [line.fromWarehouseId],
        line,
      );
      for (const { key, qty } of takes) {
        const balance = rows.find((row) => row.key === key)!.balance;
        const part = {
          invoiceFlag: key.invoiceFlag,
          qty,
          unitCost: roundTo(
            toNumber(balance.inventoryValue) / toNumber(balance.qtyOnHand),
            2,
          ),
        };
        const from = { ...part, warehouseId: line.fromWarehouseId };
        const to = { ...part, warehouseId: line.toWarehouseId };
        const stock = { itemCode: line.itemCode, invoiceFlag: key.invoiceFlag };
        await this.warehouseBalances.take(
          manager,
          config,
          { ...stock, warehouseId: from.warehouseId },
          qty,
          `Kho gửi không còn đủ ${qty} ${line.itemCode}`,
        );
        await this.warehouseBalances.add(
          manager,
          config,
          { ...stock, warehouseId: to.warehouseId },
          qty,
        );
        for (const [side, allocation] of [
          ['OUT', from],
          ['IN', to],
        ] as const) {
          await writeTransaction(
            manager,
            config,
            ctx,
            key,
            'TRANSFER',
            allocation,
            side,
          );
        }
        results[index].push(to);
      }
    }
    return results;
  }

  /** Khóa số dư chi nhánh của một mã theo thứ tự ngăn; ngăn chưa có dòng thì bỏ qua. */
  private async lockBuckets(
    manager: EntityManager,
    config: StockLedgerConfig,
    ctx: StockDocumentContext,
    itemCode: string,
    flags: readonly StockInvoiceFlag[],
  ): Promise<LockedBucket[]> {
    const rows: LockedBucket[] = [];
    for (const flag of flags) {
      const key = toKey(config, ctx, itemCode, flag);
      const balance = await this.balances.lockRowIfExists(
        manager,
        config.tables,
        key,
      );
      if (balance) rows.push({ key, balance });
    }
    return rows;
  }

  /** Chia số cần lấy theo kho rồi theo ngăn. Các kho được phép không đủ thì 400, nêu số còn ở kho khác. */
  private async planWarehouseTakes(
    manager: EntityManager,
    config: StockLedgerConfig,
    rows: LockedBucket[],
    order: readonly string[],
    line: { itemCode: string; qty: number },
  ): Promise<PlannedTake[]> {
    const stock = await this.warehouseBalances.lock(
      manager,
      config,
      line.itemCode,
      order,
      rows.map((row) => row.key.invoiceFlag),
    );
    const takes = order.flatMap((warehouseId) =>
      planTakes(rows, line.qty, { warehouseId, stock }),
    );
    let need = line.qty;
    const planned: PlannedTake[] = [];
    for (const take of takes) {
      const qty = roundTo(Math.min(take.qty, need), 3);
      if (qty <= 0) break;
      planned.push({ ...take, qty });
      need = roundTo(need - qty, 3);
    }
    if (need > 0) {
      const available = sumQty(planned);
      const elsewhere = roundTo(onHandOf(rows) - available, 3);
      throw new BadRequestException(
        `Tồn kho không đủ cho ${line.itemCode}: kho lấy hàng còn ${available}, cần ${line.qty}` +
          (elsewhere > 0
            ? `; còn ${elsewhere} ở kho khác cùng chi nhánh, hãy điều chuyển trước`
            : ''),
      );
    }
    return planned;
  }

  /**
   * Đảo toàn bộ tồn đã ghi của một chứng từ. Mỗi dòng gốc được đảo đúng số lượng và giá đã ghi,
   * nên giá trị tồn quay về đúng như trước khi ghi sổ. Ghi thêm bút toán _CANCEL, không xóa bút toán gốc.
   * Bước ghi sau được đảo trước (phiếu điều chuyển ghi hai lần: lúc gửi và lúc nhận).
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
      order: { itemCode: 'ASC', createdAt: 'DESC', id: 'ASC' },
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
      await this.reverseWarehouse(manager, config, row, key);
      // Chuyển kho cùng chi nhánh không đụng số dư chi nhánh nên đảo cũng chỉ đổi số lượng theo kho.
      if (row.transactionType === 'TRANSFER') {
        await writeReversal(manager, config, row, ctx, qtyOut, qtyIn, unitCost);
        continue;
      }

      if (qtyIn > 0) {
        if (toNumber(balance.qtyOnHand) < qtyIn) {
          throw new BadRequestException(
            `Không thể hủy: tồn ${row.itemCode} không đủ để hoàn nhập ${qtyIn}`,
          );
        }
        await strategy.withdrawReceived(txCtx, qtyIn, unitCost);
        await manager.save(config.tables.balance, balance);
        // Đảo phiếu nhập là một lần xuất: ghi vào cột qtyOut.
        await writeReversal(manager, config, row, ctx, 0, qtyIn, unitCost);
      } else if (qtyOut > 0) {
        await strategy.receive(txCtx, qtyOut, unitCost);
        await manager.save(config.tables.balance, balance);
        // Đảo phiếu xuất là một lần nhập lại: ghi vào cột qtyIn.
        await writeReversal(manager, config, row, ctx, qtyOut, 0, unitCost);
      }
    }
  }

  /** Trả hàng về đúng kho gốc (đảo xuất) hoặc lấy lại hàng khỏi kho đã nhận (đảo nhập). */
  private async reverseWarehouse(
    manager: EntityManager,
    config: StockLedgerConfig,
    row: WarehouseTransaction,
    key: StockLedgerKey,
  ): Promise<void> {
    if (!config.warehouses) return;
    row.warehouseId ??= await config.warehouses.receiving(
      manager,
      row.branchId,
    );
    const qtyIn = toNumber(row.qtyIn);
    // Kho gốc đã đóng thì hàng về kho mặc định; dòng đảo ghi theo kho thật sự nhận.
    if (qtyIn <= 0) {
      row.warehouseId = await config.warehouses.returning(
        manager,
        row.branchId,
        row.warehouseId,
      );
    }
    const stock = {
      warehouseId: row.warehouseId,
      itemCode: row.itemCode,
      invoiceFlag: key.invoiceFlag,
    };
    if (qtyIn > 0) {
      await this.warehouseBalances.take(
        manager,
        config,
        stock,
        qtyIn,
        `Không thể hủy: kho đã nhận không còn đủ ${qtyIn} ${row.itemCode}. Hàng đã xuất hoặc đã chuyển sang kho khác.`,
      );
    } else {
      await this.warehouseBalances.add(
        manager,
        config,
        stock,
        toNumber(row.qtyOut),
      );
    }
  }
}
