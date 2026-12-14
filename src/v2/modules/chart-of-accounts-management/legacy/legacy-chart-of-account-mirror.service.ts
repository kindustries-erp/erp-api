import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { ChartOfAccount } from '../entities/chart-of-account.entity';

/**
 * Ranh giới duy nhất chạm bảng V1: soi một chiều tài khoản V2 sang
 * `erp_chart_of_accounts` (cùng `id`) trong transaction của lệnh ghi.
 * Gỡ file này khi 7 FK V1 đã chuyển sang bảng V2.
 */
@Injectable()
export class LegacyChartOfAccountMirrorService {
  async mirror(manager: EntityManager, account: ChartOfAccount): Promise<void> {
    await manager.query(
      `
      INSERT INTO erp_chart_of_accounts
        (id, account_code, account_name, account_type, parent_id, is_active, is_deleted)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      ON CONFLICT (id) DO UPDATE SET
        account_code = EXCLUDED.account_code,
        account_name = EXCLUDED.account_name,
        account_type = EXCLUDED.account_type,
        parent_id = EXCLUDED.parent_id,
        is_active = EXCLUDED.is_active,
        is_deleted = EXCLUDED.is_deleted,
        updated_at = now()
      `,
      [
        account.id,
        account.accountCode,
        account.accountName,
        account.accountType,
        account.parentId ?? null,
        account.isActive,
        account.isDeleted,
      ],
    );
  }
}
