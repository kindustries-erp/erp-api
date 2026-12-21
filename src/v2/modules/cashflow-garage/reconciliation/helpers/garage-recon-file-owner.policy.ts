import { Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import {
  FileCategory,
  FileOwnerRegistry,
  FileOwnerType,
  type FileOwnerPolicyPort,
} from '@/v2/core/platform/file-attachments';

import { ReconciliationBatchGarage } from '../entities/reconciliation-batch-garage.entity';

/**
 * Owner `GARAGE_CASE_RECONCILIATION`: mỗi lô đối chiếu PDV giữ file gốc và (lô upload đã áp) file kết quả;
 * không có đường xóa.
 */
@Injectable()
export class GarageReconFileOwnerPolicy
  implements FileOwnerPolicyPort, OnModuleInit
{
  readonly ownerType = FileOwnerType.GARAGE_CASE_RECONCILIATION;

  constructor(
    @InjectRepository(ReconciliationBatchGarage)
    private readonly batches: Repository<ReconciliationBatchGarage>,
    private readonly registry: FileOwnerRegistry,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  allowedCategories(): FileCategory[] {
    return [FileCategory.KHAC];
  }

  maxFilesPerOwner(): number {
    return 2;
  }

  async assertExists(ownerId: string): Promise<void> {
    if (!(await this.batches.exists({ where: { id: ownerId } }))) {
      throw new NotFoundException('Không tìm thấy lô đối chiếu');
    }
  }

  assertCanModify(): Promise<void> {
    return Promise.resolve();
  }
}
