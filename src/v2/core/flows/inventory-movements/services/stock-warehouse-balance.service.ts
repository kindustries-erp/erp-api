import { BadRequestException, Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type {
  StockInvoiceFlag,
  StockLedgerConfig,
  StockLedgerWarehouses,
} from '../contracts/inventory-movements-core.contract';
import { toNumber } from '../helpers/decimal.helper';

/** Khóa một dòng tồn theo kho. */
export interface StockWarehouseKey {
  warehouseId: string;
  itemCode: string;
  invoiceFlag: StockInvoiceFlag;
}

/** Số lượng của một mã đang nằm ở một kho, theo ngăn hóa đơn. */
export interface StockWarehouseQty {
  warehouseId: string;
  invoiceFlag: StockInvoiceFlag;
  qty: number;
}

/**
 * Số lượng tồn theo từng kho. Gọi sau khi đã khóa số dư chi nhánh của cùng mã hàng, nên hai chứng từ
 * không khóa chéo nhau. Không cho âm: trừ quá số đang có thì 400.
 */
@Injectable()
export class StockWarehouseBalanceService {
  /** Khóa và đọc tồn của một mã ở các kho đã cho, chỉ ở những ngăn mà số dư chi nhánh đã khóa. */
  async lock(
    manager: EntityManager,
    config: StockLedgerConfig,
    itemCode: string,
    warehouseIds: readonly string[],
    flags: readonly StockInvoiceFlag[],
  ): Promise<StockWarehouseQty[]> {
    if (warehouseIds.length === 0 || flags.length === 0) return [];
    const rows = (await manager.query(
      `SELECT "warehouse_id" AS "warehouseId", "invoice_flag" AS "invoiceFlag", "qty_on_hand" AS "qty"
         FROM "${this.table(manager, config)}"
        WHERE "ledger_scope" = $1 AND "item_code" = $2 AND "warehouse_id" = ANY($3::uuid[])
          AND "invoice_flag" = ANY($4::smallint[])
        ORDER BY "warehouse_id", "invoice_flag"
          FOR UPDATE`,
      [config.ledgerScope, itemCode, warehouseIds, flags],
    )) as { warehouseId: string; invoiceFlag: number; qty: string }[];
    return rows.map((row) => ({
      warehouseId: row.warehouseId,
      invoiceFlag: Number(row.invoiceFlag) === 1 ? 1 : 0,
      qty: toNumber(row.qty),
    }));
  }

  async add(
    manager: EntityManager,
    config: StockLedgerConfig,
    key: StockWarehouseKey,
    qty: number,
  ): Promise<void> {
    const table = this.table(manager, config);
    await manager.query(
      `INSERT INTO "${table}" AS w
         ("ledger_scope", "warehouse_id", "item_code", "invoice_flag", "qty_on_hand")
       VALUES ($1, $2, $3, $4, $5::numeric)
       ON CONFLICT ("ledger_scope", "warehouse_id", "item_code", "invoice_flag")
       DO UPDATE SET "qty_on_hand" = w."qty_on_hand" + EXCLUDED."qty_on_hand", "updated_at" = now()`,
      [
        config.ledgerScope,
        key.warehouseId,
        key.itemCode,
        key.invoiceFlag,
        String(qty),
      ],
    );
  }

  /** Trừ tồn; kho không còn đủ thì ném `shortage`. */
  async take(
    manager: EntityManager,
    config: StockLedgerConfig,
    key: StockWarehouseKey,
    qty: number,
    shortage: string,
  ): Promise<void> {
    const rows = (await manager.query(
      `WITH taken AS (
         UPDATE "${this.table(manager, config)}"
            SET "qty_on_hand" = "qty_on_hand" - $5::numeric, "updated_at" = now()
          WHERE "ledger_scope" = $1 AND "warehouse_id" = $2 AND "item_code" = $3
            AND "invoice_flag" = $4 AND "qty_on_hand" >= $5::numeric
         RETURNING 1
       ) SELECT count(*)::int AS "count" FROM taken`,
      [
        config.ledgerScope,
        key.warehouseId,
        key.itemCode,
        key.invoiceFlag,
        String(qty),
      ],
    )) as { count: number }[];
    if (!rows[0]?.count) throw new BadRequestException(shortage);
  }

  private table(manager: EntityManager, config: StockLedgerConfig): string {
    const warehouses = config.warehouses as StockLedgerWarehouses;
    return manager.connection.getMetadata(warehouses.balance).tableName;
  }
}
