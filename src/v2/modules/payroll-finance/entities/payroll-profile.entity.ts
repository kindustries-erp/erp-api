import { Column, Entity, Index } from 'typeorm';
import type { PayAllowance, TaxMethod } from '@/v2/core/engines/payroll';
import { CoreAuditedEntity } from '@/v2/core/platform/base/entities/core-audited.entity';
import { MONEY_COLUMN } from './money.column';

/** Phần chi phí một chi nhánh chịu, tính theo phần trăm. */
export interface CostShare {
  branchId: string;
  percent: number;
}

/** Hồ sơ lương có hiệu lực từ đầu một tháng cho tới khi có bản mới hơn. */
@Entity('payroll_profiles_finance')
@Index('ux_payroll_profiles_employee_month', ['employeeId', 'effectiveFrom'], {
  unique: true,
  where: '"is_deleted" = false',
})
export class PayrollProfile extends CoreAuditedEntity {
  @Column({ name: 'employee_id', type: 'uuid' })
  employeeId: string;

  /** Chi nhánh trả lương. */
  @Column({ name: 'branch_id', type: 'uuid' })
  branchId: string;

  @Column({ name: 'effective_from', type: 'date' })
  effectiveFrom: string;

  @Column({ name: 'base_salary', ...MONEY_COLUMN })
  baseSalary: number;

  @Column({ name: 'insured', type: 'boolean' })
  insured: boolean;

  @Column({ name: 'insurance_salary', ...MONEY_COLUMN, default: 0 })
  insuranceSalary: number;

  @Column({ name: 'allowances', type: 'jsonb', default: [] })
  allowances: PayAllowance[];

  @Column({ name: 'dependents', type: 'int', default: 0 })
  dependents: number;

  @Column({ name: 'tax_method', type: 'varchar', length: 16 })
  taxMethod: TaxMethod;

  /** Trống: chi nhánh trả lương chịu toàn bộ. */
  @Column({ name: 'cost_splits', type: 'jsonb', default: [] })
  costSplits: CostShare[];

  @Column({ name: 'note', type: 'text', nullable: true })
  note: string | null;

  @Column({ name: 'is_deleted', type: 'boolean', default: false })
  isDeleted: boolean;

  @Column({ name: 'updated_by', type: 'uuid', nullable: true })
  updatedBy: string | null;
}
