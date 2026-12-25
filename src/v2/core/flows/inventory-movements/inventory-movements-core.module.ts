import { Module } from '@nestjs/common';
import { StockBalanceService } from './services/stock-balance.service';
import { StockMovementEngineService } from './services/stock-movement-engine.service';
import { StockWarehouseBalanceService } from './services/stock-warehouse-balance.service';

/**
 * Module lõi họ inventory-movements-core: engine cộng/trừ tồn và dịch vụ số dư.
 * Không khai báo entity: bảng do module sở hữu, truyền vào qua StockLedgerConfig.tables.
 * Không có controller.
 */
@Module({
  providers: [
    StockBalanceService,
    StockWarehouseBalanceService,
    StockMovementEngineService,
  ],
  exports: [
    StockBalanceService,
    StockWarehouseBalanceService,
    StockMovementEngineService,
  ],
})
export class InventoryMovementsCoreModule {}
