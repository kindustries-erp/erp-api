import { Column, Entity, Unique } from 'typeorm';
import { CoreAuditedEntity } from '@/v2/core/platform/base/entities/core-audited.entity';
import type { C12Row } from '../social-insurance.types';

/** C12 đã nạp của một chi nhánh một tháng; nạp lại thì thay các dòng, giữ ghi chú. */
@Entity('social_insurance_statements_finance')
@Unique('ux_social_insurance_statements_month', ['branchId', 'period'])
export class SocialInsuranceStatement extends CoreAuditedEntity {
  @Column({ name: 'branch_id', type: 'uuid' })
  branchId: string;

  @Column({ name: 'period', type: 'date' })
  period: string;

  @Column({ name: 'file_name', type: 'varchar', length: 255 })
  fileName: string;

  @Column({ name: 'rows', type: 'jsonb' })
  rows: C12Row[];

  /** Ghi chú xử lý theo `CompareRow.key`. */
  @Column({ name: 'notes', type: 'jsonb', default: {} })
  notes: Record<string, string>;

  @Column({ name: 'uploaded_by', type: 'uuid', nullable: true })
  uploadedBy: string | null;

  @Column({ name: 'uploaded_at', type: 'timestamptz' })
  uploadedAt: Date;
}
