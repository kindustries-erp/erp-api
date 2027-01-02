import {
  calendarWorkDays,
  dateOf,
  daysInMonth,
  isSunday,
  sumAttendance,
} from '@/v2/core/engines/payroll';
import type { AttendanceSheet } from '../entities/attendance-sheet.entity';
import type {
  AttendanceBranch,
  AttendanceGrid,
  EntryRow,
  GridMember,
  MemberRow,
} from '../attendance.types';

/** Ngày trong tháng mà nhân viên phải đi làm: thứ Hai đến thứ Bảy, từ ngày vào tới ngày nghỉ. */
export function expectedDays(month: string, member: MemberRow): number[] {
  return Array.from({ length: daysInMonth(month) }, (_, i) => i + 1).filter(
    (day) => {
      const date = dateOf(month, day);
      return (
        !isSunday(month, day) &&
        (!member.startDate || date >= member.startDate) &&
        (!member.leaveDate || date <= member.leaveDate)
      );
    },
  );
}

function memberOf(
  month: string,
  sheetId: string | null,
  member: MemberRow,
  entries: EntryRow[],
): GridMember {
  const own = entries.filter((e) => e.sheetId === sheetId);
  const filled = new Set(entries.map((e) => e.day));
  return {
    ...member,
    cells: entries.map((e) => ({
      day: e.day,
      code: e.code,
      overtimeHours: e.overtimeHours,
      ...(e.sheetId === sheetId ? {} : { elsewhere: e.branchName }),
    })),
    totals: sumAttendance(month, own),
    missing: expectedDays(month, member).filter((d) => !filled.has(d)).length,
  };
}

/** Ghép nhân viên với ô công thành lưới tháng. Ngày đã chấm ở chi nhánh khác không cộng vào đây. */
export function buildGrid(
  month: string,
  branch: AttendanceBranch,
  sheet: AttendanceSheet | null,
  members: MemberRow[],
  entries: EntryRow[],
): AttendanceGrid {
  const sheetId = sheet?.id ?? null;
  const byEmployee = new Map<string, EntryRow[]>();
  for (const entry of entries) {
    const list = byEmployee.get(entry.employeeId);
    if (list) list.push(entry);
    else byEmployee.set(entry.employeeId, [entry]);
  }
  const rows = members.map((m) =>
    memberOf(month, sheetId, m, byEmployee.get(m.employeeId) ?? []),
  );
  const total = (pick: (row: GridMember) => number) =>
    Math.round(rows.reduce((sum, row) => sum + pick(row), 0) * 100) / 100;
  const calendarDays = calendarWorkDays(month);
  return {
    period: month,
    branch,
    sheetId,
    status: sheet?.status ?? 'DRAFT',
    lockedAt: sheet?.lockedAt ?? null,
    days: daysInMonth(month),
    standardDays: sheet?.standardDays ?? calendarDays,
    calendarDays,
    members: rows,
    totals: {
      work: total((r) => r.totals.work),
      unpaid: total((r) => r.totals.unpaid),
      overtime: total((r) => r.totals.overtimeTotal),
      missing: total((r) => r.missing),
    },
  };
}
