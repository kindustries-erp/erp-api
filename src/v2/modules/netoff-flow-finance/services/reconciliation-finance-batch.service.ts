import { Injectable } from '@nestjs/common';

import { AbstractReconciliationBatchService } from '@/v2/core/engines/reconciliation';

import { ReconciliationBatchFinance } from '../entities/reconciliation-batch-finance.entity';

/** Vòng đời lô đối chiếu sao kê / sổ quỹ (khóa, bỏ, áp, hoàn tác) theo core. */
@Injectable()
export class ReconciliationFinanceBatchService extends AbstractReconciliationBatchService<ReconciliationBatchFinance> {
  constructor() {
    super(ReconciliationBatchFinance);
  }
}
