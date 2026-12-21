import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { BaseReconciliationFileOwnerPolicy } from '@/v2/core/engines/reconciliation';
import {
  FileOwnerRegistry,
  FileOwnerType,
} from '@/v2/core/platform/file-attachments';

import { ReconciliationBatchFinance } from '../entities/reconciliation-batch-finance.entity';

/** Owner `NETOFF_RECONCILIATION`: file gốc và file kết quả của lô đối chiếu, không có đường xóa. */
@Injectable()
export class ReconciliationFinanceFileOwnerPolicy extends BaseReconciliationFileOwnerPolicy<ReconciliationBatchFinance> {
  constructor(
    @InjectRepository(ReconciliationBatchFinance)
    batches: Repository<ReconciliationBatchFinance>,
    registry: FileOwnerRegistry,
  ) {
    super(FileOwnerType.NETOFF_RECONCILIATION, batches, registry);
  }
}
