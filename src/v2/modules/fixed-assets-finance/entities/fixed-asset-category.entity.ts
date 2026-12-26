import { Column, Entity } from 'typeorm';
import { CoreAuditedEntity } from '@/v2/core/platform/base/entities/core-audited.entity';
import { MONEY_COLUMN } from './money.column';
import type { AssetClass } from '../fixed-assets.constants';

/** Nhóm tài sản: số tháng, ngưỡng giá trị và tài khoản mặc định của thẻ. */
@Entity('fixed_asset_categories_finance')
export class FixedAssetCategory extends CoreAuditedEntity {
  @Column({ name: 'code', type: 'varchar', length: 32 })
  code: string;

  @Column({ name: 'name', type: 'varchar', length: 255 })
  name: string;

  @Column({ name: 'asset_class', type: 'varchar', length: 16 })
  assetClass: AssetClass;

  @Column({ name: 'default_months', type: 'int' })
  defaultMonths: number;

  @Column({ name: 'threshold_amount', ...MONEY_COLUMN })
  thresholdAmount: number;

  @Column({ name: 'asset_account_id', type: 'uuid', nullable: true })
  assetAccountId: string | null;

  @Column({ name: 'accumulated_account_id', type: 'uuid', nullable: true })
  accumulatedAccountId: string | null;

  @Column({ name: 'expense_account_id', type: 'uuid', nullable: true })
  expenseAccountId: string | null;

  @Column({ name: 'note', type: 'text', nullable: true })
  note: string | null;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive: boolean;

  @Column({ name: 'is_deleted', type: 'boolean', default: false })
  isDeleted: boolean;

  @Column({ name: 'created_by', type: 'uuid', nullable: true })
  createdBy: string | null;
}
