import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import {
  QueryStockBalanceColumnOptionsDto,
  QueryStockBalanceDto,
  QueryStockTransactionDto,
  StockLedgerQueryService,
} from '@/v2/core/flows/inventory-movements';
import type { GarageItemWarehouseDto } from './dto/garage-item-warehouse.dto';
import { INVENTORY_MOVEMENTS_GARAGE_LEDGER } from './config/inventory-movements-garage-ledger.config';

/** Facade đọc tồn kho Garage: số dư theo mã hàng và thẻ kho. Chỉ đọc. */
@Injectable()
export class InventoryMovementsGarageLedgerService {
  private readonly query: StockLedgerQueryService;

  constructor(@InjectDataSource() private readonly dataSource: DataSource) {
    this.query = new StockLedgerQueryService(
      dataSource,
      INVENTORY_MOVEMENTS_GARAGE_LEDGER,
    );
  }

  listBalances(query: QueryStockBalanceDto) {
    return this.query.listBalances(query);
  }

  stats(warehouseId?: string) {
    return this.query.getBalanceStats(warehouseId);
  }

  columnOptions(query: QueryStockBalanceColumnOptionsDto) {
    return this.query.findBalanceColumnOptions(query);
  }

  /** Một mã hàng đang nằm ở những kho nào; kho xếp theo chi nhánh, kho mặc định trước. */
  async warehousesOfItem(
    itemCode: string,
  ): Promise<{ items: GarageItemWarehouseDto[] }> {
    const items: GarageItemWarehouseDto[] = await this.dataSource.query(
      `SELECT w."id" AS "warehouseId", w."code", w."name", w."purpose",
              w."branch_id" AS "branchId", b."name" AS "branchName",
              SUM(s."qty_on_hand")::float8 AS "qtyOnHand",
              COALESCE(SUM(s."qty_on_hand") FILTER (WHERE s."invoice_flag" = 1), 0)::float8 AS "qtyWithInvoice"
         FROM "garage_stock_warehouse_balances" s
         JOIN "garage_warehouses" w ON w."id" = s."warehouse_id"
         LEFT JOIN "branches_management" b ON b."id" = w."branch_id"
        WHERE s."ledger_scope" = $1 AND s."item_code" = $2 AND s."qty_on_hand" > 0
        GROUP BY w."id", b."name"
        ORDER BY b."name", w."is_default" DESC, w."code"`,
      [INVENTORY_MOVEMENTS_GARAGE_LEDGER.ledgerScope, itemCode],
    );
    return { items };
  }

  listTransactions(query: QueryStockTransactionDto) {
    return this.query.listTransactions(query);
  }
}
