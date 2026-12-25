import { InventoryMovementsGarageLedgerModule } from '@/v2/modules/inventory-movements-garage-ledger/inventory-movements-garage-ledger.module';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ApprovalManagementModule } from '@/v2/modules/approval-management/approval-management.module';
import { InventoryMovementsCoreModule } from '@/v2/core/flows/inventory-movements';
import { GoodsReceiptsCoreModule } from '@/v2/core/data/goods-receipts';
import { InventoryMovementsGarageIssue } from './entities/inventory-movements-garage-issue.entity';
import { InventoryMovementsGarageIssueLine } from './entities/inventory-movements-garage-issue-line.entity';
import { InventoryMovementsGarageIssueController } from './controllers/inventory-movements-garage-issue.controller';
import { InventoryMovementsGarageIssueCommandService } from './services/inventory-movements-garage-issue-command.service';
import { InventoryMovementsGarageIssueQueryService } from './services/inventory-movements-garage-issue-query.service';
import { InventoryMovementsGarageIssuesService } from './inventory-movements-garage-issues.service';
import { CASE_STOCK_ISSUE_SYNC } from '@/v2/modules/cases-garage/helpers/case-stock-issue.notify';
import { GarageCaseIssueWarehouseService } from './services/garage-case-issue-warehouse.service';
import { GarageCaseStockIssueService } from './services/garage-case-stock-issue.service';
import { ItemsGarageModule } from '@/v2/modules/items-garage/items-garage.module';

/** Module xuất kho Garage: ghép lõi inventory-movements-core (sổ tồn) và goods-receipts-core (đánh số phiếu). */
@Module({
  imports: [
    InventoryMovementsGarageLedgerModule,
    TypeOrmModule.forFeature([
      InventoryMovementsGarageIssue,
      InventoryMovementsGarageIssueLine,
    ]),
    ApprovalManagementModule,
    InventoryMovementsCoreModule,
    ItemsGarageModule,
    GoodsReceiptsCoreModule,
  ],
  controllers: [InventoryMovementsGarageIssueController],
  providers: [
    InventoryMovementsGarageIssueCommandService,
    InventoryMovementsGarageIssueQueryService,
    InventoryMovementsGarageIssuesService,
    GarageCaseStockIssueService,
    GarageCaseIssueWarehouseService,
    // Cổng cho cases-garage tìm lười qua ModuleRef, không import module này.
    {
      provide: CASE_STOCK_ISSUE_SYNC,
      useExisting: GarageCaseStockIssueService,
    },
  ],
  exports: [
    InventoryMovementsGarageIssuesService,
    GarageCaseStockIssueService,
    CASE_STOCK_ISSUE_SYNC,
  ],
})
export class InventoryMovementsGarageIssuesModule {}
