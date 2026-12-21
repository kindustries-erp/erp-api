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
import { InventoryMovementsGarageAdjustment } from '../entities/inventory-movements-garage-adjustment.entity';
import { InventoryMovementsGarageAdjustmentLine } from '../entities/inventory-movements-garage-adjustment-line.entity';
import { CreateInventoryMovementsGarageAdjustmentLineDto } from '../dto/create-inventory-movements-garage-adjustment.dto';

@Injectable()
export class InventoryMovementsGarageAdjustmentCommandService extends AbstractStockLineVoucherCommandService<
  InventoryMovementsGarageAdjustment,
  InventoryMovementsGarageAdjustmentLine
> {
  protected readonly headerEntity = InventoryMovementsGarageAdjustment;
  protected readonly lineEntity = InventoryMovementsGarageAdjustmentLine;
  protected readonly docType = 'GARAGE_STOCK_ADJUSTMENT';
  protected readonly ledger = INVENTORY_MOVEMENTS_GARAGE_LEDGER;
  protected readonly transactionType: StockTransactionType = 'ADJUSTMENT';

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

  /** Phiếu điều chỉnh: dòng tăng tạo mã theo danh mục, dòng giảm chỉ chuẩn hóa mã đã có. */
  protected prepareLines(
    manager: EntityManager,
    lines: BaseCreateStockVoucherLineDto[],
  ): Promise<BaseCreateStockVoucherLineDto[]> {
    return this.itemResolver.resolveLinesBy(
      manager,
      lines,
      (line) =>
        this.resolveDirection(
          line as CreateInventoryMovementsGarageAdjustmentLineDto,
        ) === 'IN',
    );
  }

  /** Phiếu điều chỉnh: chiều của mỗi dòng do người lập chọn (IN tăng, OUT giảm). */
  protected resolveDirection(
    dto: CreateInventoryMovementsGarageAdjustmentLineDto,
  ): StockDirection {
    return dto.direction;
  }
}
