import { Column, Entity } from 'typeorm';
import { CoreAuditedEntity } from '@/v2/core/platform/base/entities/core-audited.entity';
import { MONEY_COLUMN } from './money.column';
import type {
  AssetClass,
  AssetSource,
  AssetStatus,
} from '../fixed-assets.constants';

/** Thẻ tài sản. Mỗi thẻ một chi nhánh, một sổ (có hoặc không hóa đơn). */
@Entity('fixed_assets_finance')
export class FixedAsset extends CoreAuditedEntity {
  @Column({ name: 'asset_code', type: 'varchar', length: 32 })
  assetCode: string;

  @Column({ name: 'name', type: 'varchar', length: 255 })
  name: string;

  @Column({ name: 'asset_class', type: 'varchar', length: 16 })
  assetClass: AssetClass;

  @Column({ name: 'category_id', type: 'uuid', nullable: true })
  categoryId: string | null;

  @Column({ name: 'branch_id', type: 'uuid' })
  branchId: string;

  @Column({ name: 'invoice_flag', type: 'smallint' })
  invoiceFlag: 0 | 1;

  @Column({ name: 'status', type: 'varchar', length: 16, default: 'DRAFT' })
  status: AssetStatus;

  @Column({ name: 'source_type', type: 'varchar', length: 16 })
  sourceType: AssetSource;

  @Column({ name: 'order_id', type: 'uuid', nullable: true })
  orderId: string | null;

  @Column({ name: 'acceptance_id', type: 'uuid', nullable: true })
  acceptanceId: string | null;

  @Column({ name: 'unit_no', type: 'int', nullable: true })
  unitNo: number | null;

  @Column({ name: 'supplier_id', type: 'uuid', nullable: true })
  supplierId: string | null;

  @Column({
    name: 'supplier_name',
    type: 'varchar',
    length: 255,
    nullable: true,
  })
  supplierName: string | null;

  @Column({ name: 'original_cost', ...MONEY_COLUMN })
  originalCost: number;

  @Column({ name: 'months', type: 'int', nullable: true })
  months: number | null;

  @Column({ name: 'monthly_amount', ...MONEY_COLUMN, default: 0 })
  monthlyAmount: number;

  @Column({ name: 'in_use_date', type: 'date', nullable: true })
  inUseDate: string | null;

  @Column({ name: 'start_period', type: 'date', nullable: true })
  startPeriod: string | null;

  @Column({ name: 'opening_months', type: 'int', default: 0 })
  openingMonths: number;

  @Column({ name: 'opening_accumulated', ...MONEY_COLUMN, default: 0 })
  openingAccumulated: number;

  @Column({ name: 'accumulated', ...MONEY_COLUMN, default: 0 })
  accumulated: number;

  @Column({ name: 'charged_months', type: 'int', default: 0 })
  chargedMonths: number;

  @Column({ name: 'charged_through', type: 'date', nullable: true })
  chargedThrough: string | null;

  @Column({ name: 'asset_account_id', type: 'uuid', nullable: true })
  assetAccountId: string | null;

  @Column({ name: 'accumulated_account_id', type: 'uuid', nullable: true })
  accumulatedAccountId: string | null;

  @Column({ name: 'expense_account_id', type: 'uuid', nullable: true })
  expenseAccountId: string | null;

  @Column({ name: 'holder_employee_id', type: 'uuid', nullable: true })
  holderEmployeeId: string | null;

  @Column({ name: 'holder_name', type: 'varchar', length: 255, nullable: true })
  holderName: string | null;

  @Column({ name: 'location', type: 'varchar', length: 255, nullable: true })
  location: string | null;

  @Column({ name: 'serial_no', type: 'varchar', length: 128, nullable: true })
  serialNo: string | null;

  @Column({ name: 'note', type: 'text', nullable: true })
  note: string | null;

  @Column({ name: 'disposed_at', type: 'date', nullable: true })
  disposedAt: string | null;

  @Column({ name: 'is_deleted', type: 'boolean', default: false })
  isDeleted: boolean;

  @Column({ name: 'created_by', type: 'uuid', nullable: true })
  createdBy: string | null;
}
