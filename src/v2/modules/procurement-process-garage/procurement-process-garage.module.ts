import { Module } from '@nestjs/common';
import { FlowIdempotencyStore } from '@/v2/core/platform/flow-idempotency';
import { GoodsReceiptsCoreModule } from '@/v2/core/data/goods-receipts/goods-receipts-core.module';
import { InventoryMovementsCoreModule } from '@/v2/core/flows/inventory-movements/inventory-movements-core.module';
import { InventoryMovementsGarageLedgerModule } from '@/v2/modules/inventory-movements-garage-ledger/inventory-movements-garage-ledger.module';
import { NotificationsInboxModule } from '@/v2/modules/notifications-inbox/notifications-inbox.module';
import { GarageProcurementOrdersModule } from '@/v2/modules/procurement-orders-garage/procurement-orders-garage.module';
import { GarageProcurementProcessService } from './services/garage-procurement-process.service';
import { GarageProcurementProcessEventsService } from './services/garage-procurement-process-events.service';
import { GarageProcurementProcessStockAdapter } from './services/garage-procurement-process-stock.adapter';
import { ItemsGarageModule } from '@/v2/modules/items-garage/items-garage.module';

@Module({
  imports: [
    GarageProcurementOrdersModule,
    InventoryMovementsCoreModule,
    InventoryMovementsGarageLedgerModule,
    GoodsReceiptsCoreModule,
    NotificationsInboxModule,
    ItemsGarageModule,
  ],
  providers: [
    GarageProcurementProcessService,
    GarageProcurementProcessEventsService,
    FlowIdempotencyStore,
    GarageProcurementProcessStockAdapter,
  ],
  exports: [GarageProcurementProcessService],
})
export class GarageProcurementProcessModule {}
