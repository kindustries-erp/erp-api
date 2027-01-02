import type {
  AttendanceDay,
  AttendanceTotals,
} from '@/v2/core/engines/payroll';
import type { SheetStatus } from './entities/attendance-sheet.entity';

export interface AttendanceBranch {
  id: string;
  code: string;
  name: string;
}

export interface MemberRow {
  employeeId: string;
  employeeCode: string;
  fullName: string;
  employmentType: string | null;
  /** Ngày vào làm, nghỉ làm dạng `YYYY-MM-DD`. */
  startDate: string | null;
  leaveDate: string | null;
}

export interface EntryRow extends AttendanceDay {
  employeeId: string;
  sheetId: string;
  branchName: string;
}

/** Ô công trên lưới; `elsewhere` là tên chi nhánh khác đã chấm ngày đó. */
export interface GridCell extends AttendanceDay {
  elsewhere?: string;
}

export interface GridMember extends MemberRow {
  cells: GridCell[];
  totals: AttendanceTotals;
  /** Số ngày phải đi làm mà chưa chấm. */
  missing: number;
}

export interface AttendanceGrid {
  period: string;
  branch: AttendanceBranch;
  sheetId: string | null;
  status: SheetStatus;
  lockedAt: Date | null;
  days: number;
  standardDays: number;
  calendarDays: number;
  members: GridMember[];
  totals: {
    work: number;
    unpaid: number;
    overtime: number;
    missing: number;
  };
}

export interface CellInput {
  employeeId: string;
  day: number;
  /** `null`: xóa ô. */
  code: AttendanceDay['code'] | null;
  overtimeHours?: number;
  rawValue?: string | null;
}
