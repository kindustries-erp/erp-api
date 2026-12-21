import { Injectable } from '@nestjs/common';

import { AbstractReconciliationBatchService } from '@/v2/core/engines/reconciliation';

import { ReconciliationBatchGarage } from '../entities/reconciliation-batch-garage.entity';

/** Vòng đời lô đối chiếu PDV (khóa, bỏ, áp, hoàn tác) trên bảng `reconciliation_batches_garage`. */
@Injectable()
export class ReconciliationGarageBatchService extends AbstractReconciliationBatchService<ReconciliationBatchGarage> {
  constructor() {
    super(ReconciliationBatchGarage);
  }
}
