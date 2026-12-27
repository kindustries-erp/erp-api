import { GARAGE_STOCK_VOUCHER_PREFIX } from '@/v2/modules/inventory-movements-garage-ledger/config/inventory-movements-garage-ledger.config';
import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { BaseVoucherEngineService } from '@/v2/core/data/goods-receipts/services/base-voucher-engine.service';
import {
  AbstractStockLineVoucherQueryService,
  type StockVoucherListQuery,
} from '@/v2/core/flows/inventory-movements';
import { GARAGE_ISSUE_SOURCE_CASE } from '../dto/inventory-movements-garage-issue-response.dto';
import { InventoryMovementsGarageIssue } from '../entities/inventory-movements-garage-issue.entity';
import { InventoryMovementsGarageIssueLine } from '../entities/inventory-movements-garage-issue-line.entity';

@Injectable()
export class InventoryMovementsGarageIssueQueryService extends AbstractStockLineVoucherQueryService<
  InventoryMovementsGarageIssue,
  InventoryMovementsGarageIssueLine
> {
  protected readonly headerEntity = InventoryMovementsGarageIssue;
  protected readonly lineEntity = InventoryMovementsGarageIssueLine;
  protected readonly voucherPrefix = GARAGE_STOCK_VOUCHER_PREFIX.issue;

  constructor(dataSource: DataSource, voucherEngine: BaseVoucherEngineService) {
    super(dataSource, voucherEngine);
  }

  /** Lọc theo chứng từ nguồn khi client gửi `sourceId`. */
  protected override extraWhere(
    query: StockVoucherListQuery & { sourceId?: string },
  ): Record<string, unknown> {
    return query.sourceId ? { sourceId: query.sourceId } : {};
  }

  /** Mã chứng từ nguồn (số phiếu dịch vụ) theo `sourceId`, tra một lần cho cả trang. */
  async sourceCodes(
    issues: Pick<InventoryMovementsGarageIssue, 'sourceType' | 'sourceId'>[],
  ): Promise<Map<string, string>> {
    const caseIds = [
      ...new Set(
        issues
          .filter((issue) => issue.sourceType === GARAGE_ISSUE_SOURCE_CASE)
          .map((issue) => issue.sourceId)
          .filter((id): id is string => Boolean(id)),
      ),
    ];
    if (caseIds.length === 0) return new Map();
    const rows = (await this.dataSource.query(
      `SELECT "id", "case_code" FROM "cases_garage" WHERE "id" = ANY($1::uuid[])`,
      [caseIds],
    )) as { id: string; case_code: string }[];
    return new Map(rows.map((row) => [row.id, row.case_code]));
  }
}
