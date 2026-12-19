import { Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import {
  FileCategory,
  FileOwnerRegistry,
  FileOwnerType,
  type FileOwnerPolicyPort,
} from '@/v2/core/platform/file-attachments';

import { FinanceImportBatch } from '../entities/finance-import-batch.entity';
import { MAX_IMPORT_FILES } from '../services/cashflow-import-reader.service';

/** Owner `CASHFLOW_IMPORT_BATCH`: mỗi lần import giữ các file sao kê gốc, không có đường xóa. */
@Injectable()
export class CashflowImportFileOwnerPolicy
  implements FileOwnerPolicyPort, OnModuleInit
{
  readonly ownerType = FileOwnerType.CASHFLOW_IMPORT_BATCH;

  constructor(
    @InjectRepository(FinanceImportBatch)
    private readonly batches: Repository<FinanceImportBatch>,
    private readonly registry: FileOwnerRegistry,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  allowedCategories(): FileCategory[] {
    return [FileCategory.KHAC];
  }

  maxFilesPerOwner(): number {
    return MAX_IMPORT_FILES;
  }

  async assertExists(ownerId: string): Promise<void> {
    if (!(await this.batches.exists({ where: { id: ownerId } }))) {
      throw new NotFoundException('Không tìm thấy lần import');
    }
  }

  assertCanModify(): Promise<void> {
    return Promise.resolve();
  }
}
