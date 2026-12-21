import { Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import {
  FileCategory,
  FileOwnerRegistry,
  FileOwnerType,
  type FileOwnerPolicyPort,
} from '@/v2/core/platform/file-attachments';

import { ReconciliationBatch } from '../entities/reconciliation-batch.entity';

/** Owner `NETOFF_RECONCILIATION`: mỗi lô đối chiếu giữ một file, không có đường xóa. */
@Injectable()
export class ReconciliationFileOwnerPolicy
  implements FileOwnerPolicyPort, OnModuleInit
{
  readonly ownerType = FileOwnerType.NETOFF_RECONCILIATION;

  constructor(
    @InjectRepository(ReconciliationBatch)
    private readonly batches: Repository<ReconciliationBatch>,
    private readonly registry: FileOwnerRegistry,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  allowedCategories(): FileCategory[] {
    return [FileCategory.KHAC];
  }

  maxFilesPerOwner(): number {
    return 1;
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
