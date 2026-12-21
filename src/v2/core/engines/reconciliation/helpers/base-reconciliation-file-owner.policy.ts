import { NotFoundException, type OnModuleInit } from '@nestjs/common';
import type { Repository } from 'typeorm';

import {
  FileCategory,
  type FileOwnerPolicyPort,
  type FileOwnerRegistry,
  type FileOwnerType,
} from '../../../platform/file-attachments';
import type { BaseReconciliationBatchEntity } from '../entities/base-reconciliation-batch.entity';

/**
 * Owner file của lô đối chiếu: mỗi lô giữ file gốc và (lô upload đã áp) file kết quả, không có
 * đường xóa. Module kế thừa, gắn `@Injectable()` và truyền repo bảng lô của mình.
 */
export abstract class BaseReconciliationFileOwnerPolicy<
  T extends BaseReconciliationBatchEntity,
>
  implements FileOwnerPolicyPort, OnModuleInit
{
  protected constructor(
    readonly ownerType: FileOwnerType,
    protected readonly batches: Repository<T>,
    protected readonly registry: FileOwnerRegistry,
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
    if (!(await this.batches.exists({ where: { id: ownerId } as never }))) {
      throw new NotFoundException('Không tìm thấy lô đối chiếu');
    }
  }

  assertCanModify(): Promise<void> {
    return Promise.resolve();
  }
}
