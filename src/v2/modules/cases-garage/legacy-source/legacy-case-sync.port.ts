import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import {
  KgaraBulkSyncService,
  type KgaraBulkSyncOptions,
  type KgaraBulkSyncState,
} from '@/kgara-api-core/services/kgara-bulk-sync.service';
import { KgaraSyncService } from '@/kgara-api-core/kgara-sync.service';
import type { KgaraAccountKey } from '@/kgara-api-core/enums/kgara-account.enum';

export type LegacySyncOptions = KgaraBulkSyncOptions;
export type LegacySyncState = KgaraBulkSyncState;

/**
 * Cổng tạm sang bộ đồng bộ KGara của V1: gỡ khi V2 có bộ đồng bộ riêng. Tra service lúc chạy để
 * không tạo vòng module; dùng đúng instance V1 nên chung khóa chạy với cron và màn V1.
 */
@Injectable()
export class LegacyCaseSync {
  constructor(private readonly moduleRef: ModuleRef) {}

  /** Chạy nền mọi chi nhánh; V1 ném 409 nếu đang có lượt khác. */
  startAll(options: LegacySyncOptions): LegacySyncState {
    return this.bulk().start(options);
  }

  status(): LegacySyncState {
    return this.bulk().getStatus();
  }

  /** Tải lại chi tiết một phiếu; V1 tự chiếu sang V2 sau khi ghi. */
  async syncDetail(
    branchExternalId: string,
    externalId: string,
    accountKey: string,
  ): Promise<void> {
    await this.moduleRef
      .get(KgaraSyncService, { strict: false })
      .syncCaseDetail(
        branchExternalId,
        externalId,
        accountKey as KgaraAccountKey,
      );
  }

  private bulk(): KgaraBulkSyncService {
    return this.moduleRef.get(KgaraBulkSyncService, { strict: false });
  }
}
