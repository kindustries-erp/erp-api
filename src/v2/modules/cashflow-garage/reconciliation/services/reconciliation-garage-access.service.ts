import { ForbiddenException, Injectable } from '@nestjs/common';

import {
  ErpAction,
  ErpResource,
  RbacAccessService,
} from '@/v2/core/platform/rbac';

import type { ReconciliationBatchGarage } from '../entities/reconciliation-batch-garage.entity';
import { detachesLink } from '../helpers/reconciliation-garage-changes.helper';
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
   * Cấn, đổi, gỡ chứng từ cần đúng quyền như khi làm trên màn hình công nợ và thu chi.
   * Không truyền `changeIds` là hoàn tác: xét các dòng lô đã áp.
   */
  async assertCanAllocate(
    userId: string | null,
    batch: ReconciliationBatchGarage,
    changeIds?: string[],
  ): Promise<void> {
    const wanted = changeIds && new Set(changeIds);
    const changes = batch.changes as ReconciliationGarageAppliedChange[];
    const own = changes.filter((c) => (wanted ? wanted.has(c.id) : c.applied));
    const edits = own.filter(detachesLink);
    if (
      edits.length &&
      !(await this.can(userId, ErpResource.GARAGE_CASHFLOW))
    ) {
      throw new ForbiddenException(
        'Cần quyền sửa thu chi garage để đổi hoặc gỡ chứng từ đã gắn',
      );
    }
    const hasInvoice =
      own.some((c) => c.debtId) || edits.some((c) => c.target === 'INVOICE');
    if (!hasInvoice) return;
    const allowed =
      (await this.sources.access(userId)).invoices &&
      (await this.can(userId, ErpResource.GARAGE_DEBTS));
    if (!allowed) {
      throw new ForbiddenException(
        'Cần quyền xem hóa đơn và sửa công nợ garage để gắn hoặc gỡ hóa đơn',
      );
    }
  }

  private async can(userId: string | null, resource: ErpResource) {
    return (
      !!userId &&
      this.rbac.hasAllPermissions(userId, [
        { resource, action: ErpAction.UPDATE },
      ])
    );
  }
}
