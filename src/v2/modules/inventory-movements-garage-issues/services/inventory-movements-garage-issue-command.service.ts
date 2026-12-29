import { resolveGarageBranchId } from '@/v2/modules/branches-management/helpers/garage-branch.helper';
import {
  GARAGE_STOCK_VOUCHER_PREFIX,
  INVENTORY_MOVEMENTS_GARAGE_LEDGER,
} from '@/v2/modules/inventory-movements-garage-ledger/config/inventory-movements-garage-ledger.config';
import { assertSelectableWarehouse } from '@/v2/modules/warehouses-garage/helpers/garage-warehouse-lookup.helper';
import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ApprovalEventService } from '@/v2/modules/approval-management/services/approval-event.service';
import {
  StockDirection,
  type StockInvoiceFlag,
  StockMovementEngineService,
  StockTransactionType,
} from '@/v2/core/flows/inventory-movements';
import { AbstractStockLineVoucherCommandService } from '@/v2/core/flows/inventory-movements';
import type { BaseCreateStockVoucherLineDto } from '@/v2/core/flows/inventory-movements/dto/base-stock-voucher-line.dto';
import { GarageLineItemResolver } from '@/v2/modules/items-garage/services/garage-line-item-resolver.service';
import type { EntityManager } from 'typeorm';
import { GARAGE_ISSUE_SOURCE_CASE } from '../dto/inventory-movements-garage-issue-response.dto';
import { InventoryMovementsGarageIssue } from '../entities/inventory-movements-garage-issue.entity';
import { InventoryMovementsGarageIssueLine } from '../entities/inventory-movements-garage-issue-line.entity';

@Injectable()
export class InventoryMovementsGarageIssueCommandService extends AbstractStockLineVoucherCommandService<
  InventoryMovementsGarageIssue,
  InventoryMovementsGarageIssueLine
> {
  protected readonly headerEntity = InventoryMovementsGarageIssue;
  protected readonly lineEntity = InventoryMovementsGarageIssueLine;
  protected readonly docType = 'GARAGE_STOCK_ISSUE';
  protected readonly ledger = INVENTORY_MOVEMENTS_GARAGE_LEDGER;
  protected readonly voucherPrefix = GARAGE_STOCK_VOUCHER_PREFIX.issue;
  protected readonly transactionType: StockTransactionType = 'ISSUE';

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

  /** Kho chọn trên phiếu phải đang dùng và thuộc chi nhánh của phiếu. */
  protected prepareHeader(
    manager: EntityManager,
    header: InventoryMovementsGarageIssue,
  ): Promise<void> {
    return assertSelectableWarehouse(
      manager,
      header.branchId,
      header.warehouseId,
    );
  }

  /** Phiếu xuất: chỉ chuẩn hóa mã đã có trong danh mục, không tạo mã mới (tồn thiếu vẫn bị sổ kho chặn). */
  protected prepareLines(
    manager: EntityManager,
    lines: BaseCreateStockVoucherLineDto[],
  ): Promise<BaseCreateStockVoucherLineDto[]> {
    return this.itemResolver.resolveLines(manager, lines, { create: false });
  }

  /**
   * Phiếu xuất theo phiếu dịch vụ có đánh dấu khách muốn xuất hóa đơn: lấy ngăn có hóa đơn trước, để giá vốn
   * và hàng tồn nằm cùng sổ. Phiếu khác lấy ngăn không hóa đơn trước như cấu hình sổ.
   */
  protected override async issueBucketOrder(
    manager: EntityManager,
    header: InventoryMovementsGarageIssue,
  ): Promise<readonly StockInvoiceFlag[] | undefined> {
    if (header.sourceType !== GARAGE_ISSUE_SOURCE_CASE || !header.sourceId)
      return undefined;
    const rows = (await manager.query(
      `SELECT ("quote_detail"->>'wantsInvoice') = 'true' AS "wants"
         FROM "cases_garage" WHERE "id" = $1`,
      [header.sourceId],
    )) as { wants: boolean | null }[];
    return rows[0]?.wants ? [1, 0] : undefined;
  }

  /** Phiếu xuất: mọi dòng là xuất. */
  protected resolveDirection(): StockDirection {
    return 'OUT';
  }
}
