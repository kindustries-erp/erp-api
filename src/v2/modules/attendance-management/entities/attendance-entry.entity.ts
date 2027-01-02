import { Column, Entity, Index, Unique } from 'typeorm';
import type { AttendanceCode } from '@/v2/core/engines/payroll';
import { CoreAuditedEntity } from '@/v2/core/platform/base/entities/core-audited.entity';
import { NUMBER_TRANSFORMER } from './number.transformer';

export type EntrySource = 'MANUAL' | 'IMPORT';

/** Công một ngày của một nhân viên, thuộc bảng công của chi nhánh đã chấm. */
@Entity('attendance_entries_management')
@Unique('ux_attendance_entries_employee_date', ['employeeId', 'workDate'])
@Index('ix_attendance_entries_sheet', ['sheetId'])
export class AttendanceEntry extends CoreAuditedEntity {
  @Column({ name: 'sheet_id', type: 'uuid' })
  sheetId: string;

  @Column({ name: 'employee_id', type: 'uuid' })
  employeeId: string;

  @Column({ name: 'work_date', type: 'date' })
  workDate: string;

  @Column({ name: 'code', type: 'varchar', length: 2 })
  code: AttendanceCode;

  @Column({
    name: 'work_value',
    type: 'numeric',
    precision: 3,
    scale: 2,
    transformer: NUMBER_TRANSFORMER,
  })
  workValue: number;

  @Column({
    name: 'overtime_hours',
    type: 'numeric',
    precision: 4,
    scale: 2,
    default: 0,
    transformer: NUMBER_TRANSFORMER,
  })
  overtimeHours: number;

  @Column({ name: 'source', type: 'varchar', length: 16, default: 'MANUAL' })
  source: EntrySource;

  /** Chữ gốc trong file Excel, để đối chiếu khi có người hỏi lại. */
  @Column({ name: 'raw_value', type: 'varchar', length: 64, nullable: true })
  rawValue: string | null;

  @Column({ name: 'updated_by', type: 'uuid', nullable: true })
  updatedBy: string | null;
}
