import { Column, Entity } from 'typeorm';
import { CoreAuditedEntity } from '@/v2/core/platform/base/entities/core-audited.entity';
import { MONEY_COLUMN } from './money.column';
import type { MovementType } from '../fixed-assets.constants';

/** Phiếu biến động: điều chuyển, điều chỉnh giá gốc, thanh lý, báo mất. `before` giữ trạng thái thẻ để hủy phiếu. */
@Entity('fixed_asset_movements_finance')
export class FixedAssetMovement extends CoreAuditedEntity {
  @Column({ name: 'movement_no', type: 'varchar', length: 32 })
  movementNo: string;

  @Column({ name: 'movement_type', type: 'varchar', length: 16 })
  movementType: MovementType;

  @Column({ name: 'movement_date', type: 'date' })
  movementDate: string;

  @Column({ name: 'asset_id', type: 'uuid' })
  assetId: string;

  @Column({ name: 'branch_id', type: 'uuid' })
  branchId: string;

  @Column({ name: 'to_branch_id', type: 'uuid', nullable: true })
  toBranchId: string | null;

  @Column({ name: 'original_cost', ...MONEY_COLUMN })
  originalCost: number;

  @Column({ name: 'accumulated', ...MONEY_COLUMN })
  accumulated: number;

  @Column({ name: 'delta', ...MONEY_COLUMN, default: 0 })
  delta: number;

  @Column({ name: 'offset_account_id', type: 'uuid', nullable: true })
  offsetAccountId: string | null;

  @Column({ name: 'reason', type: 'text' })
  reason: string;

  @Column({ name: 'before', type: 'jsonb', default: {} })
  before: Record<string, unknown>;

  @Column({ name: 'status', type: 'varchar', length: 16, default: 'POSTED' })
  status: 'POSTED' | 'CANCELLED';

  @Column({ name: 'cancelled_by', type: 'uuid', nullable: true })
  cancelledBy: string | null;

  @Column({ name: 'cancelled_at', type: 'timestamptz', nullable: true })
  cancelledAt: Date | null;

  @Column({ name: 'cancel_reason', type: 'text', nullable: true })
  cancelReason: string | null;

  @Column({ name: 'is_deleted', type: 'boolean', default: false })
  isDeleted: boolean;

  @Column({ name: 'created_by', type: 'uuid', nullable: true })
  createdBy: string | null;
}
