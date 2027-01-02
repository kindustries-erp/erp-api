import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

import { AbstractReconciliationBatchService } from '@/v2/core/engines/reconciliation';

import { ReconciliationBatchFinance } from '../entities/reconciliation-batch-finance.entity';

/** Vòng đời lô đối chiếu sao kê / sổ quỹ (khóa, bỏ, áp, hoàn tác) theo core. */
@Injectable()
export class ReconciliationFinanceBatchService extends AbstractReconciliationBatchService<ReconciliationBatchFinance> {
  constructor() {
    super(ReconciliationBatchFinance);
  }

  /**
   * Lô kiểm từ phiên web: bỏ các mục vừa ghi khỏi nháp, cùng transaction, để không ghi lại lần nữa. Khóa nháp trùng id
   * thay đổi nên mục lỗi hoặc không chọn vẫn còn.
   */
  async clearAppliedDraft(
    manager: EntityManager,
    batch: ReconciliationBatchFinance,
    applied: ReadonlySet<string>,
  ): Promise<void> {
    if (batch.channel !== 'WEB' || !batch.parentId) return;
    const repo = this.repo(manager);
    const session = await repo.findOne({
      where: { id: batch.parentId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!session?.draft) return;
    await repo.update(
      { id: session.id },
      {
        draft: session.draft.filter((row) => !applied.has(row.id)),
        draftVersion: session.draftVersion + 1,
      },
    );
  }
}
