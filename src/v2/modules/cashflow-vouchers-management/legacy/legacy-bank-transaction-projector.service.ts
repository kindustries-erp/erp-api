import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';

import type { CashflowManagementSourceType } from '../entities/cashflow-voucher-management.entity';
import { ManagementVoucherCodeService } from '../services/management-voucher-code.service';
import {
  PROJECT_V1_TO_V2_SQL,
  V1_IDS_BY_IMPORT_BATCH_SQL,
  V1_PROJECT_CANDIDATES_SQL,
} from './legacy-bank-transaction.sql';

/** Tắt nhanh chiều V1 → V2 bằng `CASHFLOW_V2_PROJECTOR_ENABLED=false`. */
export function isCashflowProjectorEnabled(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return (
    (env.CASHFLOW_V2_PROJECTOR_ENABLED ?? 'true').toLowerCase() !== 'false'
  );
}

interface Candidate {
  id: string;
  sourceType: CashflowManagementSourceType;
  transDate: string;
  exists: boolean;
}

/**
 * Chiều V1 → V2: V1 vẫn ghi `erp_bank_transactions` (trang V1, import V1, script). Sau khi V1 commit,
 * service này chiếu các dòng đó sang `cashflow_vouchers_management` trong transaction riêng, idempotent theo id.
 * Dòng mới được cấp mã `BNK|CSH-yyyymmdd-NNNN`; dòng đã có giữ mã và trạng thái V2.
 */
@Injectable()
export class LegacyBankTransactionProjectorService {
  private readonly logger = new Logger(
    LegacyBankTransactionProjectorService.name,
  );

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly codes: ManagementVoucherCodeService,
  ) {}

  /** Chiếu các dòng V1 `ids`; trả số dòng đã chiếu. Không làm gì khi cờ tắt. */
  async project(ids: string[]): Promise<number> {
    const unique = [...new Set(ids.filter(Boolean))];
    if (!unique.length || !isCashflowProjectorEnabled()) return 0;
    return this.dataSource.transaction(async (manager) => {
      const rows = (await manager.query(V1_PROJECT_CANDIDATES_SQL, [
        unique,
      ])) as Candidate[];
      if (!rows.length) return 0;
      const reserved = new Set<string>();
      const codes: (string | null)[] = [];
      for (const r of rows) {
        codes.push(
          r.exists
            ? null
            : await this.codes.next(
                manager,
                r.sourceType,
                r.transDate,
                reserved,
              ),
        );
      }
      await manager.query(PROJECT_V1_TO_V2_SQL, [rows.map((r) => r.id), codes]);
      return rows.length;
    });
  }

  /** Gọi sau khi V1 commit: lỗi chiếu chỉ ghi log, không làm hỏng lệnh V1 đã xong. */
  async projectSafely(ids: string[]): Promise<void> {
    try {
      await this.project(ids);
    } catch (error) {
      this.logger.error(
        `Chiếu V1 → V2 lỗi cho ${ids.length} dòng: ${(error as Error).message}`,
      );
    }
  }

  /** Chiếu cả lô import V1 (sau import hoặc rollback lô). Lỗi chỉ ghi log. */
  async projectImportBatchSafely(importBatchId: string): Promise<void> {
    if (!importBatchId || !isCashflowProjectorEnabled()) return;
    try {
      const rows = (await this.dataSource.query(V1_IDS_BY_IMPORT_BATCH_SQL, [
        importBatchId,
      ])) as { id: string }[];
      await this.project(rows.map((r) => r.id));
    } catch (error) {
      this.logger.error(
        `Chiếu lô V1 ${importBatchId} → V2 lỗi: ${(error as Error).message}`,
      );
    }
  }
}
