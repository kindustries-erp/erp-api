import { Column, CreateDateColumn, Entity } from 'typeorm';
import { CoreAuditedEntity } from '@/v2/core/platform/base/entities/core-audited.entity';
import { CoreBaseEntity } from '@/v2/core/platform/base/entities/core-base.entity';
import type { CostSplit } from '../engines/cost-split.engine';
import { MONEY_COLUMN } from './money.column';

/** Kỳ khấu hao và phân bổ đã chốt của một chi nhánh. Bỏ chốt thì xóa mềm. */
@Entity('fixed_asset_runs_finance')
export class FixedAssetRun extends CoreAuditedEntity {
  @Column({ name: 'period', type: 'date' })
  period: string;

  @Column({ name: 'branch_id', type: 'uuid' })
  branchId: string;

  @Column({ name: 'total_amount', ...MONEY_COLUMN })
  totalAmount: number;

  @Column({ name: 'asset_count', type: 'int' })
  assetCount: number;

  @Column({ name: 'posted_by', type: 'uuid', nullable: true })
  postedBy: string | null;

  @Column({ name: 'posted_at', type: 'timestamptz' })
  postedAt: Date;

  @Column({ name: 'reopened_by', type: 'uuid', nullable: true })
  reopenedBy: string | null;

  @Column({ name: 'reopened_at', type: 'timestamptz', nullable: true })
  reopenedAt: Date | null;

  @Column({ name: 'reopen_reason', type: 'text', nullable: true })
  reopenReason: string | null;

  @Column({ name: 'is_deleted', type: 'boolean', default: false })
  isDeleted: boolean;
}

/** Số trích của một tài sản trong một tháng, kèm phần chia cho từng chi nhánh. */
@Entity('fixed_asset_run_lines_finance')
export class FixedAssetRunLine extends CoreBaseEntity {
  @Column({ name: 'run_id', type: 'uuid' })
  runId: string;

  @Column({ name: 'asset_id', type: 'uuid' })
  assetId: string;

  @Column({ name: 'period', type: 'date' })
  period: string;

  @Column({ name: 'amount', ...MONEY_COLUMN })
  amount: number;

  @Column({ name: 'accumulated_after', ...MONEY_COLUMN })
  accumulatedAfter: number;

  @Column({ name: 'invoice_flag', type: 'smallint' })
  invoiceFlag: 0 | 1;

  @Column({ name: 'accumulated_account_id', type: 'uuid' })
  accumulatedAccountId: string;

  @Column({ name: 'splits', type: 'jsonb' })
  splits: CostSplit[];

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
