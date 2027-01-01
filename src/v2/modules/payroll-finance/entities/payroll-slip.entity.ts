import { Column, Entity, Unique } from 'typeorm';
import { CoreAuditedEntity } from '@/v2/core/platform/base/entities/core-audited.entity';
import type { PayrollLine, SlipStatus } from '../payroll.types';

/** Phiếu lương đã gửi cho nhân viên: giữ nguyên số lúc gửi, gửi lại thì ghi đè và phải xác nhận lại. */
@Entity('payroll_slips_finance')
@Unique('ux_payroll_slips_employee_period', ['employeeId', 'period'])
export class PayrollSlip extends CoreAuditedEntity {
  @Column({ name: 'employee_id', type: 'uuid' })
  employeeId: string;

  @Column({ name: 'branch_id', type: 'uuid' })
  branchId: string;

  @Column({ name: 'period', type: 'date' })
  period: string;

  @Column({ name: 'detail', type: 'jsonb' })
  detail: PayrollLine;

  @Column({ name: 'status', type: 'varchar', length: 16 })
  status: SlipStatus;

  @Column({ name: 'sent_by', type: 'uuid', nullable: true })
  sentBy: string | null;

  @Column({ name: 'sent_at', type: 'timestamptz' })
  sentAt: Date;

  @Column({ name: 'answered_by', type: 'uuid', nullable: true })
  answeredBy: string | null;

  @Column({ name: 'answered_at', type: 'timestamptz', nullable: true })
  answeredAt: Date | null;

  /** Nhân viên ký giấy, HCNS ghi nhận thay; `answeredBy` là người ghi. */
  @Column({ name: 'on_paper', type: 'boolean', default: false })
  onPaper: boolean;

  @Column({ name: 'reason', type: 'text', nullable: true })
  reason: string | null;

  /** Lời giải thích của HCNS khi gửi lại sau khiếu nại. */
  @Column({ name: 'reply', type: 'text', nullable: true })
  reply: string | null;
}
