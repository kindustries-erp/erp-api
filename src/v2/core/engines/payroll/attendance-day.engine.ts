import { isSunday } from './work-calendar.engine';

/**
 * Loại công của một ngày: X đủ công, N nửa công, P phép hưởng lương, L nghỉ lễ,
 * K nghỉ không lương, CN ngày nghỉ hằng tuần.
 */
export const ATTENDANCE_CODES = ['X', 'N', 'P', 'L', 'K', 'CN'] as const;
export type AttendanceCode = (typeof ATTENDANCE_CODES)[number];

/** Số công được tính lương của từng loại. */
export const WORK_VALUE: Record<AttendanceCode, number> = {
  X: 1,
  N: 0.5,
  P: 1,
  L: 1,
  K: 0,
  CN: 0,
};

export interface AttendanceDay {
  day: number;
  code: AttendanceCode;
  overtimeHours: number;
}

export interface OvertimeHours {
  weekday: number;
  restDay: number;
  holiday: number;
}

export interface AttendanceTotals {
  /** Công hưởng lương. */
  work: number;
  paidLeave: number;
  holiday: number;
  unpaid: number;
  overtime: OvertimeHours;
  overtimeTotal: number;
}

const ALIASES: Record<string, AttendanceCode> = {
  X: 'X',
  '1': 'X',
  N: 'N',
  '½': 'N',
  '1/2': 'N',
  'X/2': 'N',
  '0.5': 'N',
  P: 'P',
  L: 'L',
  K: 'K',
  '0': 'K',
  CN: 'CN',
};

const MAX_OVERTIME = 24;

/**
 * Đọc một ô công trong file: `X`, `N`, `P`, kèm giờ tăng ca sau dấu cộng (`X+2`, `L+4`).
 * Chỉ có giờ tăng ca (`+8`) là làm thêm vào ngày nghỉ. Không đọc được thì trả null.
 */
export function parseAttendanceCell(
  raw: string,
): Pick<AttendanceDay, 'code' | 'overtimeHours'> | null {
  const text = raw.trim().toUpperCase().replace(/\s+/g, '').replace(/,/g, '.');
  if (!text) return null;
  const [left, right, ...rest] = text.split('+');
  if (rest.length) return null;
  const code = left ? ALIASES[left] : 'CN';
  if (!code) return null;
  if (right === undefined) return { code, overtimeHours: 0 };
  const match = /^(\d+(?:\.\d+)?)H?$/.exec(right);
  const hours = match ? Number(match[1]) : NaN;
  if (!(hours > 0 && hours <= MAX_OVERTIME)) return null;
  return { code, overtimeHours: hours };
}

/** Viết ngược lại một ô công, dùng cho file mẫu đã điền sẵn. */
export const formatAttendanceCell = (
  cell: Pick<AttendanceDay, 'code' | 'overtimeHours'>,
): string =>
  cell.overtimeHours ? `${cell.code}+${cell.overtimeHours}` : cell.code;

/** Tăng ca của một ngày thuộc loại nào: lễ, ngày nghỉ hằng tuần hay ngày thường. */
export function overtimeKindOf(
  month: string,
  cell: Pick<AttendanceDay, 'day' | 'code'>,
): keyof OvertimeHours {
  if (cell.code === 'L') return 'holiday';
  return cell.code === 'CN' || isSunday(month, cell.day)
    ? 'restDay'
    : 'weekday';
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function sumAttendance(
  month: string,
  cells: AttendanceDay[],
): AttendanceTotals {
  const count = (code: AttendanceCode) =>
    cells.filter((c) => c.code === code).length;
  const overtime: OvertimeHours = { weekday: 0, restDay: 0, holiday: 0 };
  for (const cell of cells) {
    const kind = overtimeKindOf(month, cell);
    overtime[kind] = round2(overtime[kind] + cell.overtimeHours);
  }
  return {
    work: cells.reduce((sum, c) => sum + WORK_VALUE[c.code], 0),
    paidLeave: count('P'),
    holiday: count('L'),
    unpaid: count('K'),
    overtime,
    overtimeTotal: round2(
      overtime.weekday + overtime.restDay + overtime.holiday,
    ),
  };
}
