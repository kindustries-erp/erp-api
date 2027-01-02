import { Column, Entity, Unique } from 'typeorm';
import { CoreAuditedEntity } from '@/v2/core/platform/base/entities/core-audited.entity';

/** Mã số BHXH của nhân viên, khóa chính để nối với C12. */
@Entity('social_insurance_codes_finance')
@Unique('ux_social_insurance_codes_employee', ['employeeId'])
@Unique('ux_social_insurance_codes_code', ['code'])
export class SocialInsuranceCode extends CoreAuditedEntity {
  @Column({ name: 'employee_id', type: 'uuid' })
  employeeId: string;

  @Column({ name: 'code', type: 'varchar', length: 20 })
  code: string;

  @Column({ name: 'updated_by', type: 'uuid', nullable: true })
  updatedBy: string | null;
}
