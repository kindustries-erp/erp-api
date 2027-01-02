import { Column, Entity, Unique } from 'typeorm';
import type { StatutorySettings } from '@/v2/core/engines/payroll';
import { CoreAuditedEntity } from '@/v2/core/platform/base/entities/core-audited.entity';

/** Mức pháp định áp dụng từ đầu một tháng. Sửa thì phải duyệt lại. */
@Entity('payroll_statutory_settings_finance')
@Unique('ux_payroll_settings_month', ['effectiveFrom'])
export class PayrollSetting extends CoreAuditedEntity {
  @Column({ name: 'effective_from', type: 'date' })
  effectiveFrom: string;

  @Column({ name: 'rules', type: 'jsonb' })
  rules: StatutorySettings;

  @Column({ name: 'note', type: 'text', nullable: true })
  note: string | null;

  @Column({ name: 'updated_by', type: 'uuid', nullable: true })
  updatedBy: string | null;

  @Column({ name: 'approved_by', type: 'uuid', nullable: true })
  approvedBy: string | null;

  @Column({ name: 'approved_at', type: 'timestamptz', nullable: true })
  approvedAt: Date | null;
}
