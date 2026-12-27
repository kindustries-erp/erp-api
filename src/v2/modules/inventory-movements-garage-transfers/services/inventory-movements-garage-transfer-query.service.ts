import { GARAGE_STOCK_VOUCHER_PREFIX } from '@/v2/modules/inventory-movements-garage-ledger/config/inventory-movements-garage-ledger.config';
import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { BaseVoucherEngineService } from '@/v2/core/data/goods-receipts/services/base-voucher-engine.service';
import { AbstractStockLineVoucherQueryService } from '@/v2/core/flows/inventory-movements';
import { InventoryMovementsGarageTransfer } from '../entities/inventory-movements-garage-transfer.entity';
import { InventoryMovementsGarageTransferLine } from '../entities/inventory-movements-garage-transfer-line.entity';

@Injectable()
export class InventoryMovementsGarageTransferQueryService extends AbstractStockLineVoucherQueryService<
  InventoryMovementsGarageTransfer,
  InventoryMovementsGarageTransferLine
> {
  protected readonly headerEntity = InventoryMovementsGarageTransfer;
  protected readonly lineEntity = InventoryMovementsGarageTransferLine;
  protected readonly voucherPrefix = GARAGE_STOCK_VOUCHER_PREFIX.transfer;

  constructor(dataSource: DataSource, voucherEngine: BaseVoucherEngineService) {
    super(dataSource, voucherEngine);
  }
}
