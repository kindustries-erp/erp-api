import { InventoryMovementsGarageLedgerModule } from '@/v2/modules/inventory-movements-garage-ledger/inventory-movements-garage-ledger.module';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ApprovalManagementModule } from '@/v2/modules/approval-management/approval-management.module';
import { InventoryMovementsCoreModule } from '@/v2/core/flows/inventory-movements';
import { GoodsReceiptsCoreModule } from '@/v2/core/data/goods-receipts';
import { InventoryMovementsGarageTransfer } from './entities/inventory-movements-garage-transfer.entity';
import { InventoryMovementsGarageTransferLine } from './entities/inventory-movements-garage-transfer-line.entity';
import { InventoryMovementsGarageTransferController } from './controllers/inventory-movements-garage-transfer.controller';
import { InventoryMovementsGarageTransferCommandService } from './services/inventory-movements-garage-transfer-command.service';
import { InventoryMovementsGarageTransferQueryService } from './services/inventory-movements-garage-transfer-query.service';
import { InventoryMovementsGarageTransfersService } from './inventory-movements-garage-transfers.service';
import { ItemsGarageModule } from '@/v2/modules/items-garage/items-garage.module';

/** Module điều chuyển kho Garage: ghép lõi inventory-movements-core (sổ tồn) và goods-receipts-core (đánh số phiếu). */
@Module({
  imports: [
    InventoryMovementsGarageLedgerModule,
    TypeOrmModule.forFeature([
      InventoryMovementsGarageTransfer,
      InventoryMovementsGarageTransferLine,
    ]),
    ApprovalManagementModule,
    InventoryMovementsCoreModule,
    ItemsGarageModule,
    GoodsReceiptsCoreModule,
  ],
  controllers: [InventoryMovementsGarageTransferController],
  providers: [
    InventoryMovementsGarageTransferCommandService,
    InventoryMovementsGarageTransferQueryService,
    InventoryMovementsGarageTransfersService,
  ],
  exports: [InventoryMovementsGarageTransfersService],
})
export class InventoryMovementsGarageTransfersModule {}
