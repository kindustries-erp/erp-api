import { resolveGarageBranchId } from '@/v2/modules/branches-management/helpers/garage-branch.helper';
import { INVENTORY_MOVEMENTS_GARAGE_LEDGER } from '@/v2/modules/inventory-movements-garage-ledger/config/inventory-movements-garage-ledger.config';
import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ApprovalEventService } from '@/v2/modules/approval-management/services/approval-event.service';
import {
  StockDirection,
  StockMovementEngineService,
  StockTransactionType,
} from '@/v2/core/flows/inventory-movements';
import { AbstractStockLineVoucherCommandService } from '@/v2/core/flows/inventory-movements';
import type { BaseCreateStockVoucherLineDto } from '@/v2/core/flows/inventory-movements/dto/base-stock-voucher-line.dto';
import { GarageLineItemResolver } from '@/v2/modules/items-garage/services/garage-line-item-resolver.service';
import type { EntityManager } from 'typeorm';
import { InventoryMovementsGarageReceipt } from '../entities/inventory-movements-garage-receipt.entity';
import { InventoryMovementsGarageReceiptLine } from '../entities/inventory-movements-garage-receipt-line.entity';

@Injectable()
export class InventoryMovementsGarageReceiptCommandService extends AbstractStockLineVoucherCommandService<
  InventoryMovementsGarageReceipt,
  InventoryMovementsGarageReceiptLine
> {
  protected readonly headerEntity = InventoryMovementsGarageReceipt;
  protected readonly lineEntity = InventoryMovementsGarageReceiptLine;
  protected readonly docType = 'GARAGE_STOCK_RECEIPT';
  protected readonly ledger = INVENTORY_MOVEMENTS_GARAGE_LEDGER;
  protected readonly transactionType: StockTransactionType = 'RECEIPT';

  constructor(
    dataSource: DataSource,
    events: ApprovalEventService,
    engine: StockMovementEngineService,
    private readonly itemResolver: GarageLineItemResolver,
  ) {
    super(dataSource, events, engine);
  }

  /** Chứng từ kho garage luôn có chi nhánh: trống thì chi nhánh mặc định. */
  protected resolveBranchId(
    manager: EntityManager,
    branchId: string | null,
  ): Promise<string> {
    return resolveGarageBranchId(manager, branchId);
  }

  /** Phiếu nhập: chuẩn hóa mã theo danh mục garage, mã chưa có sẽ được tạo. */
  protected prepareLines(
    manager: EntityManager,
    lines: BaseCreateStockVoucherLineDto[],
  ): Promise<BaseCreateStockVoucherLineDto[]> {
    return this.itemResolver.resolveLines(manager, lines);
  }

  /** Phiếu nhập: mọi dòng là nhập. */
  protected resolveDirection(): StockDirection {
    return 'IN';
  }
}
