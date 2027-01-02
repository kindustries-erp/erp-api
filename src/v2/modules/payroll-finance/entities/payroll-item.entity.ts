import { Column, Entity, Unique } from 'typeorm';
import type { ItemKind } from '@/v2/core/engines/payroll';
import { CoreAuditedEntity } from '@/v2/core/platform/base/entities/core-audited.entity';
import { MONEY_COLUMN } from './money.column';

/** Khoản phát sinh trong tháng: mỗi người mỗi loại một dòng, nạp lại thì ghi đè. */
@Entity('payroll_items_finance')
@Unique('ux_payroll_items_employee_kind', ['employeeId', 'period', 'kind'])
export class PayrollItem extends CoreAuditedEntity {
  @Column({ name: 'employee_id', type: 'uuid' })
  employeeId: string;

  @Column({ name: 'branch_id', type: 'uuid' })
  branchId: string;

  @Column({ name: 'period', type: 'date' })
  period: string;

  @Column({ name: 'kind', type: 'varchar', length: 24 })
  kind: ItemKind;

  @Column({ name: 'amount', ...MONEY_COLUMN })
  amount: number;

  @Column({ name: 'note', type: 'text', nullable: true })
  note: string | null;

  @Column({ name: 'updated_by', type: 'uuid', nullable: true })
  updatedBy: string | null;
}
