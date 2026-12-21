import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { BaseReconciliationFileOwnerPolicy } from '@/v2/core/engines/reconciliation';
import {
  FileOwnerRegistry,
  FileOwnerType,
} from '@/v2/core/platform/file-attachments';

import { ReconciliationBatchGarage } from '../entities/reconciliation-batch-garage.entity';

/** Owner `GARAGE_CASE_RECONCILIATION`: file gốc và file kết quả của lô đối chiếu PDV. */
@Injectable()
export class ReconciliationGarageFileOwnerPolicy extends BaseReconciliationFileOwnerPolicy<ReconciliationBatchGarage> {
  constructor(
    @InjectRepository(ReconciliationBatchGarage)
    batches: Repository<ReconciliationBatchGarage>,
    registry: FileOwnerRegistry,
  ) {
    super(FileOwnerType.GARAGE_CASE_RECONCILIATION, batches, registry);
  }
}
