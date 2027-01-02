import type { EntityManager } from 'typeorm';
import { dateOf, daysInMonth } from '@/v2/core/engines/payroll';
import type {
  AttendanceBranch,
  EntryRow,
  MemberRow,
} from '../attendance.types';

type Db = Pick<EntityManager, 'query'>;

const VN_DAY = (column: string) =>
  `to_char(${column} AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD')`;

export function loadBranches(
  db: Db,
  branchId?: string,
): Promise<AttendanceBranch[]> {
  return db.query(
    `SELECT id, code, name FROM branches_management
      WHERE is_deleted = false AND ($1::uuid IS NULL OR id = $1)
      ORDER BY branch_no NULLS LAST, code`,
    [branchId ?? null],
  );
}

/**
 * Nhân viên của chi nhánh trong tháng: đang làm, hoặc nghỉ từ đầu tháng trở đi,
 * cùng người đã có công trên bảng này dù sau đó chuyển chi nhánh.
 */
export function loadMembers(
  db: Db,
  month: string,
  branchId: string,
): Promise<MemberRow[]> {
  return db.query(
    `SELECT e.id AS "employeeId", e.employee_code AS "employeeCode",
            e.full_name AS "fullName", e.employment_type AS "employmentType",
            ${VN_DAY('e.start_date')} AS "startDate", ${VN_DAY('e.leave_date')} AS "leaveDate"
       FROM employees_management e
      WHERE (e.is_deleted = false AND $1::uuid = ANY(e.branch_ids)
             AND (e.start_date IS NULL OR ${VN_DAY('e.start_date')} <= $3)
             AND CASE WHEN e.leave_date IS NULL THEN e.status = 'ACTIVE'
                      ELSE ${VN_DAY('e.leave_date')} >= $2 END)
         OR EXISTS (
              SELECT 1 FROM attendance_entries_management a
                JOIN attendance_sheets_management s ON s.id = a.sheet_id
               WHERE a.employee_id = e.id AND s.branch_id = $1 AND s.period = $2::date)
      ORDER BY e.employee_code`,
    [branchId, dateOf(month, 1), dateOf(month, daysInMonth(month))],
  );
}

/** Công trong tháng của các nhân viên, kể cả ngày được chấm ở chi nhánh khác. */
export async function loadEntries(
  db: Db,
  month: string,
  employeeIds: string[],
): Promise<EntryRow[]> {
  if (!employeeIds.length) return [];
  return db.query(
    `SELECT a.employee_id AS "employeeId", a.sheet_id AS "sheetId", b.name AS "branchName",
            extract(day FROM a.work_date)::int AS day, a.code,
            a.overtime_hours::float8 AS "overtimeHours"
       FROM attendance_entries_management a
       JOIN attendance_sheets_management s ON s.id = a.sheet_id
       JOIN branches_management b ON b.id = s.branch_id
      WHERE s.period = $1::date AND a.employee_id = ANY($2::uuid[])
      ORDER BY a.work_date`,
    [dateOf(month, 1), employeeIds],
  );
}
