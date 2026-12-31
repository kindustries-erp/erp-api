import { ForbiddenException, Injectable } from '@nestjs/common';

import {
  ErpAction,
  ErpResource,
  RbacAccessService,
} from '@/v2/core/platform/rbac';

import type { ReconciliationBatchGarage } from '../entities/reconciliation-batch-garage.entity';
import type { ReconciliationGarageAppliedChange } from './reconciliation-garage-apply.service';
import { ReconciliationGarageQueryService } from './reconciliation-garage-query.service';
import { ReconciliationGarageSourcesService } from './reconciliation-garage-sources.service';
import type { ReconciliationGarageExportSnapshot } from '../helpers/reconciliation-garage.types';

/** Quyền theo dữ liệu nằm trong lô, ngoài quyền `GARAGE_CASHFLOW` đã kiểm ở controller. */
@Injectable()
export class ReconciliationGarageAccessService {
  constructor(
    private readonly rbac: RbacAccessService,
    private readonly sources: ReconciliationGarageSourcesService,
    private readonly query: ReconciliationGarageQueryService,
  ) {}

  /** File chứa hóa đơn, sao kê mà người tải ban đầu được xem: người tải lại phải có đủ các quyền đó. */
  async assertCanReadFile(
    userId: string | null,
    batch: ReconciliationBatchGarage,
  ): Promise<void> {
    const exported =
      batch.kind === 'EXPORT' || !batch.parentId
        ? batch
        : await this.query.require(batch.parentId);
    const { work } =
      exported.snapshot as unknown as Partial<ReconciliationGarageExportSnapshot>;
    if (!work) return;
    const now = await this.sources.access(userId);
    const { invoices, bank, cash } = work.access;
    if (
      (invoices && !now.invoices) ||
      (bank && !now.bank) ||
      (cash && !now.cash)
    ) {
      throw new ForbiddenException(
        'File có hóa đơn hoặc sao kê mà bạn không có quyền xem',
      );
    }
  }

  /**
   * Cấn hoặc gỡ hóa đơn theo khoản nợ cần đúng quyền như khi làm trên màn hình công nợ.
   * Không truyền `changeIds` là hoàn tác: xét các dòng lô đã áp.
   */
  async assertCanAllocate(
    userId: string | null,
    batch: ReconciliationBatchGarage,
    changeIds?: string[],
  ): Promise<void> {
    const wanted = changeIds && new Set(changeIds);
    const changes = batch.changes as ReconciliationGarageAppliedChange[];
    const hasInvoice = changes.some(
      (c) => c.debtId && (wanted ? wanted.has(c.id) : c.applied),
    );
    if (!hasInvoice) return;
    const allowed =
      !!userId &&
      (await this.sources.access(userId)).invoices &&
      (await this.rbac.hasAllPermissions(userId, [
        { resource: ErpResource.GARAGE_DEBTS, action: ErpAction.UPDATE },
      ]));
    if (!allowed) {
      throw new ForbiddenException(
        'Cần quyền xem hóa đơn và sửa công nợ garage để gắn hoặc gỡ hóa đơn',
      );
    }
  }
}
