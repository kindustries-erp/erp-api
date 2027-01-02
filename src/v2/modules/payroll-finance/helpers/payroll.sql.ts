import type { EntityManager } from 'typeorm';
import {
  type AttendanceDay,
  dateOf,
  daysInMonth,
  type ItemKind,
  type StatutorySettings,
} from '@/v2/core/engines/payroll';
import type {
  PayrollBranch,
  PayrollEmployee,
  PayrollSheet,
  ProfileRow,
} from '../payroll.types';

type Db = Pick<EntityManager, 'query'>;

const VN_DAY = (column: string) =>
  `to_char(${column} AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD')`;
const EMPLOYEE = `e.id AS "employeeId", e.employee_code AS "employeeCode",
  e.full_name AS "fullName", e.employment_type AS "employmentType"`;
/** Đang làm trong khoảng $2 đến $3; người nghỉ giữa tháng vẫn được trả lương tháng đó. */
const WORKING = `e.is_deleted = false
  AND (e.start_date IS NULL OR ${VN_DAY('e.start_date')} <= $3)
  AND CASE WHEN e.leave_date IS NULL THEN e.status = 'ACTIVE'
           ELSE ${VN_DAY('e.leave_date')} >= $2 END`;
export const PROFILE_COLUMNS = `p.id, p.employee_id AS "employeeId", p.branch_id AS "branchId",
  to_char(p.effective_from, 'YYYY-MM') AS "effectiveFrom", p.base_salary::float8 AS "baseSalary",
  p.insured, p.insurance_salary::float8 AS "insuranceSalary", p.allowances, p.dependents,
  p.tax_method AS "taxMethod", p.cost_splits AS "costSplits", p.note`;

const bounds = (month: string) => [
  dateOf(month, 1),
  dateOf(month, daysInMonth(month)),
];

export function loadBranches(
  db: Db,
  branchId?: string,
): Promise<PayrollBranch[]> {
  return db.query(
    `SELECT id, code, name FROM branches_management
      WHERE is_deleted = false AND ($1::uuid IS NULL OR id = $1)
      ORDER BY branch_no NULLS LAST, code`,
    [branchId ?? null],
  );
}

/** Nhân viên thuộc chi nhánh hoặc đang được chi nhánh này trả lương trong tháng. */
export function loadEmployees(
  db: Db,
  month: string,
  branchId: string,
  paidIds: string[],
): Promise<PayrollEmployee[]> {
  return db.query(
    `SELECT ${EMPLOYEE} FROM employees_management e
      WHERE ${WORKING} AND ($1::uuid = ANY(e.branch_ids) OR e.id = ANY($4::uuid[]))
      ORDER BY e.employee_code`,
    [branchId, ...bounds(month), paidIds],
  );
}

/** Hồ sơ đang hiệu lực trong tháng: bản mới nhất có ngày hiệu lực không sau tháng đó. */
export function loadProfiles(db: Db, month: string): Promise<ProfileRow[]> {
  return db.query(
    `SELECT DISTINCT ON (p.employee_id) ${PROFILE_COLUMNS} FROM payroll_profiles_finance p
      WHERE p.is_deleted = false AND p.effective_from <= $1::date
      ORDER BY p.employee_id, p.effective_from DESC`,
    [dateOf(month, 1)],
  );
}

export interface PayEntry extends AttendanceDay {
  employeeId: string;
  sheetStatus: 'DRAFT' | 'LOCKED';
  sheetBranchId: string;
  branchName: string;
}

/** Công trong tháng ở mọi chi nhánh, vì người làm nhiều nơi chỉ lãnh lương một nơi. */
export function loadPayEntries(
  db: Db,
  month: string,
  employeeIds: string[],
): Promise<PayEntry[]> {
  return db.query(
    `SELECT a.employee_id AS "employeeId", extract(day FROM a.work_date)::int AS day, a.code,
            a.overtime_hours::float8 AS "overtimeHours", s.status AS "sheetStatus",
            s.branch_id AS "sheetBranchId", b.name AS "branchName"
       FROM attendance_entries_management a
       JOIN attendance_sheets_management s ON s.id = a.sheet_id
       JOIN branches_management b ON b.id = s.branch_id
      WHERE s.period = $1::date AND a.employee_id = ANY($2::uuid[])`,
    [dateOf(month, 1), employeeIds],
  );
}

export interface PaySheetRow {
  status: 'DRAFT' | 'LOCKED';
  standardDays: number;
}

export async function loadAttendanceSheet(
  db: Db,
  month: string,
  branchId: string,
): Promise<PaySheetRow | null> {
  const [row] = (await db.query(
    `SELECT status, standard_days::float8 AS "standardDays" FROM attendance_sheets_management
      WHERE branch_id = $1 AND period = $2::date`,
    [branchId, dateOf(month, 1)],
  )) as PaySheetRow[];
  return row ?? null;
}

export interface PayItemRow {
  employeeId: string;
  kind: ItemKind;
  amount: number;
  note: string | null;
}

export function loadItems(
  db: Db,
  month: string,
  employeeIds: string[],
): Promise<PayItemRow[]> {
  return db.query(
    `SELECT employee_id AS "employeeId", kind, amount::float8 AS amount, note
       FROM payroll_items_finance
      WHERE period = $1::date AND employee_id = ANY($2::uuid[]) ORDER BY kind`,
    [dateOf(month, 1), employeeIds],
  );
}

/** Người đang khiếu nại phiếu lương của tháng. */
export async function loadDisputed(db: Db, month: string): Promise<string[]> {
  const rows = (await db.query(
    `SELECT employee_id AS id FROM payroll_slips_finance
      WHERE period = $1::date AND status = 'DISPUTED'`,
    [dateOf(month, 1)],
  )) as { id: string }[];
  return rows.map((r) => r.id);
}

/** Bút toán lương chờ duyệt hoặc đã ghi sổ của một kỳ đã chốt. */
export async function loadRunJournal(
  db: Db,
  runId: string,
): Promise<PayrollSheet['journal']> {
  const [row] = (await db.query(
    `SELECT id, status FROM journal_entries_finance
      WHERE source_type = 'PAYROLL_RUN' AND source_id = $1 AND is_deleted = false
        AND status IN ('PENDING', 'POSTED')
      ORDER BY created_at DESC LIMIT 1`,
    [runId],
  )) as NonNullable<PayrollSheet['journal']>[];
  return row ?? null;
}

export interface ActiveSetting {
  rules: StatutorySettings;
  approved: boolean;
  month: string;
}

export async function loadSetting(
  db: Db,
  month: string,
): Promise<ActiveSetting | null> {
  const [row] = (await db.query(
    `SELECT rules, approved_at IS NOT NULL AS approved, to_char(effective_from, 'YYYY-MM') AS month
       FROM payroll_statutory_settings_finance
      WHERE effective_from <= $1::date ORDER BY effective_from DESC LIMIT 1`,
    [dateOf(month, 1)],
  )) as ActiveSetting[];
  return row ?? null;
}
