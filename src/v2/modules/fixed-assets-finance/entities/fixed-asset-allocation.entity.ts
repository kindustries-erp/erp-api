import { Column, Entity } from 'typeorm';
import { CoreAuditedEntity } from '@/v2/core/platform/base/entities/core-audited.entity';

/** Tỷ lệ chia chi phí của thẻ. Không có dòng nào thì chi phí thuộc chi nhánh của thẻ. */
@Entity('fixed_asset_allocations_finance')
export class FixedAssetAllocation extends CoreAuditedEntity {
  @Column({ type: 'uuid', name: 'asset_id' })
  assetId: string;

  @Column({ type: 'uuid', name: 'branch_id' })
  branchId: string;

  @Column({ type: 'uuid', name: 'expense_account_id', nullable: true })
  expenseAccountId: string | null;

  @Column({
    type: 'numeric',
    precision: 6,
    scale: 3,
    name: 'percent',
    transformer: {
      to: (value: number) => value,
      from: (value: string) => Number(value),
    },
  })
  percent: number;

  @Column({ type: 'int', name: 'sort', default: 0 })
  sort: number;
}
