import { Column, Entity } from 'typeorm';
import { CoreAuditedEntity } from '@/v2/core/platform/base/entities/core-audited.entity';
import type { CountResult } from '../fixed-assets.constants';

/** Phiếu kiểm kê tài sản của một chi nhánh. */
@Entity('fixed_asset_counts_finance')
export class FixedAssetCount extends CoreAuditedEntity {
  @Column({ name: 'count_no', type: 'varchar', length: 32 })
  countNo: string;

  @Column({ name: 'count_date', type: 'date' })
  countDate: string;

  @Column({ name: 'branch_id', type: 'uuid' })
  branchId: string;

  @Column({ name: 'status', type: 'varchar', length: 16, default: 'DRAFT' })
  status: 'DRAFT' | 'CLOSED';

  @Column({ name: 'note', type: 'text', nullable: true })
  note: string | null;

  @Column({ name: 'closed_by', type: 'uuid', nullable: true })
  closedBy: string | null;

  @Column({ name: 'closed_at', type: 'timestamptz', nullable: true })
  closedAt: Date | null;

  @Column({ name: 'is_deleted', type: 'boolean', default: false })
  isDeleted: boolean;

  @Column({ name: 'created_by', type: 'uuid', nullable: true })
  createdBy: string | null;
}

/** Kết quả kiểm kê từng tài sản; null là chưa kiểm. */
@Entity('fixed_asset_count_lines_finance')
export class FixedAssetCountLine extends CoreAuditedEntity {
  @Column({ name: 'count_id', type: 'uuid' })
  countId: string;

  @Column({ name: 'asset_id', type: 'uuid' })
  assetId: string;

  @Column({ name: 'result', type: 'varchar', length: 16, nullable: true })
  result: CountResult | null;

  @Column({ name: 'note', type: 'text', nullable: true })
  note: string | null;
}
