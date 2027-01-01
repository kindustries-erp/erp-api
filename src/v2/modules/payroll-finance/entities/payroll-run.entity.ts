import { Column, Entity, Index, Unique } from 'typeorm';
import type { StatutorySettings } from '@/v2/core/engines/payroll';
import { CoreAuditedEntity } from '@/v2/core/platform/base/entities/core-audited.entity';
import type { PayrollLine, PayrollTotals } from '../payroll.types';
import { MONEY_COLUMN } from './money.column';

/** Kỳ lương đã chốt của một chi nhánh. Bỏ chốt thì xóa mềm và giữ lý do. */
@Entity('payroll_runs_finance')
@Index('ux_payroll_runs_branch_period', ['branchId', 'period'], {
  unique: true,
  where: '"is_deleted" = false',
})
export class PayrollRun extends CoreAuditedEntity {
  @Column({ name: 'branch_id', type: 'uuid' })
  branchId: string;

  @Column({ name: 'period', type: 'date' })
  period: string;

  @Column({
    name: 'standard_days',
    type: 'numeric',
    precision: 4,
    scale: 1,
    transformer: MONEY_COLUMN.transformer,
  })
  standardDays: number;

  /** Mức pháp định lúc chốt. */
  @Column({ name: 'rules', type: 'jsonb' })
  rules: StatutorySettings;

  @Column({ name: 'totals', type: 'jsonb' })
  totals: PayrollTotals;

  @Column({ name: 'is_deleted', type: 'boolean', default: false })
  isDeleted: boolean;

  @Column({ name: 'locked_by', type: 'uuid', nullable: true })
  lockedBy: string | null;

  @Column({ name: 'locked_at', type: 'timestamptz' })
  lockedAt: Date;

  @Column({ name: 'reopened_by', type: 'uuid', nullable: true })
  reopenedBy: string | null;

  @Column({ name: 'reopened_at', type: 'timestamptz', nullable: true })
  reopenedAt: Date | null;

  @Column({ name: 'reopen_reason', type: 'text', nullable: true })
  reopenReason: string | null;
}

/** Phiếu lương một người trong kỳ đã chốt; `detail` giữ nguyên đầu vào và kết quả lúc chốt. */
@Entity('payroll_run_lines_finance')
@Unique('ux_payroll_lines_employee_period', ['employeeId', 'period'])
@Index('ix_payroll_lines_run', ['runId'])
export class PayrollRunLine extends CoreAuditedEntity {
  @Column({ name: 'run_id', type: 'uuid' })
  runId: string;

  @Column({ name: 'employee_id', type: 'uuid' })
  employeeId: string;

  @Column({ name: 'period', type: 'date' })
  period: string;

  @Column({ name: 'gross', ...MONEY_COLUMN })
  gross: number;

  @Column({ name: 'net', ...MONEY_COLUMN })
  net: number;

  @Column({ name: 'employer_cost', ...MONEY_COLUMN })
  employerCost: number;

  @Column({ name: 'detail', type: 'jsonb' })
  detail: PayrollLine;
}
