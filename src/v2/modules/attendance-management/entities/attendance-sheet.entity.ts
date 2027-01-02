import { Column, Entity, Unique } from 'typeorm';
import { CoreAuditedEntity } from '@/v2/core/platform/base/entities/core-audited.entity';
import { NUMBER_TRANSFORMER } from './number.transformer';

export const SHEET_STATUSES = ['DRAFT', 'LOCKED'] as const;
export type SheetStatus = (typeof SHEET_STATUSES)[number];

/** Bảng công một tháng của một chi nhánh. Chốt rồi thì không sửa ô nào nữa. */
@Entity('attendance_sheets_management')
@Unique('ux_attendance_sheets_branch_period', ['branchId', 'period'])
export class AttendanceSheet extends CoreAuditedEntity {
  @Column({ name: 'branch_id', type: 'uuid' })
  branchId: string;

  /** Ngày 1 của tháng. */
  @Column({ name: 'period', type: 'date' })
  period: string;

  @Column({
    name: 'standard_days',
    type: 'numeric',
    precision: 4,
    scale: 1,
    transformer: NUMBER_TRANSFORMER,
  })
  standardDays: number;

  @Column({ name: 'status', type: 'varchar', length: 16, default: 'DRAFT' })
  status: SheetStatus;

  @Column({ name: 'locked_by', type: 'uuid', nullable: true })
  lockedBy: string | null;

  @Column({ name: 'locked_at', type: 'timestamptz', nullable: true })
  lockedAt: Date | null;

  @Column({ name: 'reopened_by', type: 'uuid', nullable: true })
  reopenedBy: string | null;

  @Column({ name: 'reopened_at', type: 'timestamptz', nullable: true })
  reopenedAt: Date | null;

  @Column({ name: 'reopen_reason', type: 'text', nullable: true })
  reopenReason: string | null;

  @Column({ name: 'created_by', type: 'uuid', nullable: true })
  createdBy: string | null;
}
