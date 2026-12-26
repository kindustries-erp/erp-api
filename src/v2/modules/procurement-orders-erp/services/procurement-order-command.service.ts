import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { ApprovalEventService } from '@/v2/modules/approval-management/services/approval-event.service';
import {
  AbstractProcurementOrderCommandService,
  type OrderActor,
  type OrderDraftHeaderInput,
  type OrderDraftLineFields,
  type OrderHeaderPatch,
} from '@/v2/core/data/procurement-orders/services/abstract-procurement-order-command.service';
import type { OrderDraftLineInput } from '@/v2/core/data/procurement-orders/services/procurement-order-engine.service';
import type { RequestLinkPort } from '@/v2/core/data/procurement-orders/services/request-link.port';
import { findBranchSummaries } from '@/v2/core/platform/branches';
import { runInOptionalTransaction } from '@/v2/core/platform/base/helpers/run-in-optional-transaction.util';
import { ProcurementOrder } from '../entities/procurement-order.entity';
import { ProcurementOrderLine } from '../entities/procurement-order-line.entity';
import { normalizeAssetLines } from '../helpers/asset-lines.rules';
import { PROCUREMENT_REQUEST_LINK } from './procurement-request-link.adapter';

type BranchInput = { branchId?: string | null };
type DraftLine = OrderDraftLineInput & OrderDraftLineFields;

@Injectable()
export class ProcurementOrderCommandService extends AbstractProcurementOrderCommandService<
  ProcurementOrder,
  ProcurementOrderLine
> {
  protected readonly headerEntity = ProcurementOrder;
  protected readonly lineEntity = ProcurementOrderLine;
  protected readonly lineForeignKey = 'orderId' as const;
  protected readonly docType = 'PROCUREMENT_ORDER';
  protected readonly numberPrefix = 'DMH';
  protected readonly restrictApproverToDecision = true;
  protected readonly extraLineFields = ['assetClass', 'assetCategoryId'];

  constructor(
    dataSource: DataSource,
    events: ApprovalEventService,
    @Inject(PROCUREMENT_REQUEST_LINK) link: RequestLinkPort,
  ) {
    super(dataSource, events, link);
  }

  /** Đơn mua chung luôn thuộc một chi nhánh: bút toán và quyền xem đều theo chi nhánh này. */
  async createDraft(
    actor: OrderActor,
    input: OrderDraftHeaderInput & BranchInput,
    lines: DraftLine[],
    outerManager?: EntityManager,
  ): Promise<ProcurementOrder> {
    return runInOptionalTransaction(this.dataSource, outerManager, async (m) =>
      super.createDraft(
        actor,
        { ...input, ...(await this.branchOf(m, input.branchId)) },
        lines,
        m,
      ),
    );
  }

  async updateHeader<P extends OrderHeaderPatch>(
    id: string,
    patch: P & BranchInput,
    outerManager?: EntityManager,
  ): Promise<ProcurementOrder> {
    if (patch.branchId === undefined) {
      return super.updateHeader(id, patch, outerManager);
    }
    return runInOptionalTransaction(this.dataSource, outerManager, async (m) =>
      super.updateHeader(
        id,
        { ...patch, ...(await this.branchOf(m, patch.branchId)) },
        m,
      ),
    );
  }

  protected prepareLines(
    _manager: EntityManager,
    lines: DraftLine[],
  ): Promise<DraftLine[]> {
    return Promise.resolve(normalizeAssetLines(lines));
  }

  private async branchOf(
    m: EntityManager,
    branchId: string | null | undefined,
  ): Promise<{ branchId: string; branchName: string }> {
    if (!branchId) {
      throw new BadRequestException('Chọn chi nhánh của đơn mua');
    }
    const branch = (await findBranchSummaries(m, [branchId])).get(branchId);
    if (!branch) throw new BadRequestException('Chi nhánh không tồn tại.');
    return { branchId, branchName: branch.name };
  }
}
