import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { DataSource, In } from 'typeorm';
import { KgaraBranch } from '@/kgara-api-core/entities/kgara_branch.entity';
import {
  KgaraBulkSyncService,
  resolveBulkSyncAccounts,
  type KgaraBulkSyncOptions,
  type KgaraBulkSyncState,
} from '@/kgara-api-core/services/kgara-bulk-sync.service';
import {
  assertKgaraApiEnabled,
  enabledKgaraAccounts,
} from '@/kgara-api-core/helpers/kgara-availability.helper';
import { KgaraSyncService } from '@/kgara-api-core/kgara-sync.service';
import { KgaraAccountKey } from '@/kgara-api-core/enums/kgara-account.enum';

export type LegacySyncOptions = KgaraBulkSyncOptions;
export type LegacySyncState = KgaraBulkSyncState;

export interface LegacyBranchRef {
  branchExternalId: string;
  accountKey: string;
}

export interface LegacyBranchName extends LegacyBranchRef {
  name: string | null;
  code: string | null;
}

const branchKey = (ref: LegacyBranchRef) =>
  `${ref.accountKey}:${ref.branchExternalId}`;

/**
 * @deprecated KGara đã ngừng (2026-12-20, KINDU-5634): đồng bộ ném 410 khi cờ tắt.
 * Từ KINDU-5733 cho phép riêng tài khoản bật trong `KGARA_SYNC_ACCOUNTS` (TK2 = OJ).
 *
 * Cổng tạm sang bộ đồng bộ KGara của V1: gỡ khi V2 có bộ đồng bộ riêng. Tra service lúc chạy để
 * không tạo vòng module; dùng đúng instance V1 nên chung khóa chạy với cron và màn V1.
 */
@Injectable()
export class LegacyCaseSync {
  constructor(private readonly moduleRef: ModuleRef) {}

  /** Chạy nền mọi chi nhánh; V1 ném 409 nếu đang có lượt khác. */
  startAll(options: LegacySyncOptions): LegacySyncState {
    // 410 ngay khi tài khoản yêu cầu (hoặc mọi tài khoản) chưa bật, trước khi tra service V1.
    resolveBulkSyncAccounts(options.accountKeys);
    return this.bulk().start(options);
  }

  /** Tài khoản KGara đang được phép đồng bộ (màn hình dùng để hiện nút). */
  enabledAccounts(): KgaraAccountKey[] {
    return enabledKgaraAccounts();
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
    assertKgaraApiEnabled(accountKey);
    await this.moduleRef
      .get(KgaraSyncService, { strict: false })
      .syncCaseDetail(
        branchExternalId,
        externalId,
        accountKey as KgaraAccountKey,
      );
  }

  /** Tên chi nhánh KGara. Một mã chi nhánh có thể thuộc nhiều tài khoản nên khớp cả hai. */
  async branchNames(refs: LegacyBranchRef[]): Promise<LegacyBranchName[]> {
    if (!refs.length) return [];
    const wanted = new Set(refs.map((r) => branchKey(r)));
    const rows = await this.moduleRef
      .get(DataSource, { strict: false })
      .getRepository(KgaraBranch)
      .find({
        where: { externalId: In(refs.map((r) => r.branchExternalId)) },
      });
    return rows
      .map((row) => ({
        branchExternalId: row.externalId,
        accountKey: row.accountKey,
        name: row.name,
        code: row.code,
      }))
      .filter((row) => wanted.has(branchKey(row)));
  }

  private bulk(): KgaraBulkSyncService {
    return this.moduleRef.get(KgaraBulkSyncService, { strict: false });
  }
}
