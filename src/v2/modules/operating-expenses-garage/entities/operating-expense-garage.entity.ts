import { Column, Entity, Index } from 'typeorm';

import { CoreSoftDeletableEntity } from '@/v2/core/platform/base';
import {
  OpexCostGroup,
  OpexRecurrenceType,
  OpexSource,
} from './operating-expense-garage.enums';

/**
 * Chi phí vận hành garage (v2), bảng `operating_expenses_garage`, tách khỏi `kgara_operating_expenses` (V1).
 * Dòng `KGARA_V1` là dữ liệu chép từ V1 trước khi tách; nay không còn đồng bộ.
 * Chi nhánh là mảng `branch_ids` (cùng kiểu employees-management), không FK; GIN index tạo trong migration.
 */
@Entity('operating_expenses_garage')
@Index('IDX_operating_expenses_garage_period', ['periodYear', 'periodMonth'])
export class OperatingExpenseGarage extends CoreSoftDeletableEntity {
  @Column({ type: 'smallint', name: 'period_year' })
  periodYear: number;

  @Column({ type: 'smallint', name: 'period_month' })
  periodMonth: number;

  /** Ngày 1 của kỳ, để lọc khoảng và sắp xếp. Luôn khớp `periodYear`/`periodMonth`. */
  @Index('IDX_operating_expenses_garage_period_start')
  @Column({ type: 'date', name: 'period_start' })
  periodStart: string;

  @Index('IDX_operating_expenses_garage_category_key')
  @Column({ type: 'varchar', length: 100, name: 'category_key' })
  categoryKey: string;

  @Column({ type: 'varchar', length: 255, name: 'category_name' })
  categoryName: string;

  @Index('IDX_operating_expenses_garage_cost_group')
  @Column({ type: 'varchar', length: 20, name: 'cost_group' })
  costGroup: OpexCostGroup;

  @Column({ type: 'numeric', precision: 18, scale: 2, default: 0 })
  amount: string;

  @Column({
    type: 'numeric',
    precision: 18,
    scale: 2,
    name: 'oj_amount',
    default: 0,
  })
  ojAmount: string;

  @Column({ type: 'text', nullable: true })
  note: string | null;

  @Column({
    type: 'varchar',
    length: 20,
    name: 'recurrence_type',
    nullable: true,
  })
  recurrenceType: OpexRecurrenceType | null;

  @Column({ type: 'smallint', name: 'recurrence_until_year', nullable: true })
  recurrenceUntilYear: number | null;

  @Column({ type: 'smallint', name: 'recurrence_until_month', nullable: true })
  recurrenceUntilMonth: number | null;

  @Index('IDX_operating_expenses_garage_recurrence_anchor')
  @Column({ type: 'uuid', name: 'recurrence_anchor_id', nullable: true })
  recurrenceAnchorId: string | null;

  @Column({
    type: 'varchar',
    length: 20,
    default: OpexSource.NATIVE,
  })
  source: OpexSource;

  /** Phiếu chi sinh ra dòng này (dòng chỉ đọc). Không FK sang bảng V1. */
  @Index('IDX_operating_expenses_garage_source_voucher')
  @Column({ type: 'uuid', name: 'source_cashflow_voucher_id', nullable: true })
  sourceCashflowVoucherId: string | null;

  /** Chi nhánh áp dụng. Mảng rỗng = chưa gán. */
  @Column({
    type: 'uuid',
    array: true,
    name: 'branch_ids',
    default: () => "'{}'",
  })
  branchIds: string[];

  @Column({ type: 'uuid', name: 'created_by', nullable: true })
  createdBy: string | null;

  @Column({ type: 'uuid', name: 'updated_by', nullable: true })
  updatedBy: string | null;
}
