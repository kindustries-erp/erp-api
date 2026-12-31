import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

import { AbstractReconciliationBatchService } from '@/v2/core/engines/reconciliation';

import { ReconciliationBatchGarage } from '../entities/reconciliation-batch-garage.entity';
import type { ReconciliationGarageChange } from '../helpers/reconciliation-garage-changes.helper';
import { removeApplied } from '../helpers/reconciliation-garage-web-draft.rules';

/** Vòng đời lô đối chiếu PDV (khóa, bỏ, áp, hoàn tác) trên bảng `reconciliation_batches_garage`. */
@Injectable()
export class ReconciliationGarageBatchService extends AbstractReconciliationBatchService<ReconciliationBatchGarage> {
  constructor() {
    super(ReconciliationBatchGarage);
  }

  /** Lô kiểm từ phiên web: bỏ các ô vừa ghi khỏi nháp, cùng transaction, để không ghi lại lần nữa. */
  async clearAppliedDraft(
    manager: EntityManager,
    batch: ReconciliationBatchGarage,
    applied: ReconciliationGarageChange[],
  ): Promise<void> {
    if (batch.channel !== 'WEB' || !batch.parentId) return;
    const { draftKeys } = batch.snapshot as {
      draftKeys?: Record<string, string>;
    };
    if (!draftKeys) return;
    const repo = this.repo(manager);
    const session = await repo.findOne({
      where: { id: batch.parentId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!session?.draft) return;
    await repo.update({ id: session.id }, {
      draft: removeApplied(session.draft, applied, draftKeys),
      draftVersion: session.draftVersion + 1,
    } as never);
  }
}
