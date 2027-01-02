import { BadRequestException, ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import {
  dateOf,
  daysInMonth,
  WORK_VALUE,
  type AttendanceCode,
} from '@/v2/core/engines/payroll';
import type { CellInput } from '../attendance.types';
import type { EntrySource } from '../entities/attendance-entry.entity';
import type { AttendanceSheet } from '../entities/attendance-sheet.entity';
import { loadMembers } from './attendance.sql';

const keyOf = (employeeId: string, date: string) => `${employeeId}|${date}`;

/** Ô gửi lên phải nằm trong tháng, không lặp, và của nhân viên thuộc bảng công này. */
export function assertCells(
  month: string,
  cells: CellInput[],
  memberIds: Set<string>,
): void {
  const seen = new Set<string>();
  for (const cell of cells) {
    if (cell.day < 1 || cell.day > daysInMonth(month)) {
      throw new BadRequestException(`Tháng này không có ngày ${cell.day}`);
    }
    if (!memberIds.has(cell.employeeId)) {
      throw new BadRequestException(
        'Có nhân viên không thuộc chi nhánh của bảng công',
      );
    }
    const key = keyOf(cell.employeeId, String(cell.day));
    if (seen.has(key)) throw new BadRequestException('Một ô bị gửi hai lần');
    seen.add(key);
  }
}

/** Ghi các ô vào bảng đã mở; ngày đã chấm ở chi nhánh khác thì dừng, không ghi ô nào. */
export async function writeCells(
  m: EntityManager,
  sheet: AttendanceSheet,
  cells: CellInput[],
  options: { actorId: string | null; source: EntrySource },
): Promise<{ saved: number; removed: number }> {
  const month = sheet.period.slice(0, 7);
  const members = await loadMembers(m, month, sheet.branchId);
  assertCells(month, cells, new Set(members.map((r) => r.employeeId)));
  const cleared = cells.filter((c) => c.code === null);
  const filled = cells.filter(
    (c): c is CellInput & { code: AttendanceCode } => c.code !== null,
  );
  if (cleared.length) {
    await m.query(
      `DELETE FROM attendance_entries_management a
        USING unnest($2::uuid[], $3::date[]) AS c(employee_id, work_date)
        WHERE a.sheet_id = $1 AND a.employee_id = c.employee_id AND a.work_date = c.work_date`,
      [
        sheet.id,
        cleared.map((c) => c.employeeId),
        cleared.map((c) => dateOf(month, c.day)),
      ],
    );
  }
  if (filled.length) {
    const saved: { employee_id: string; day: number }[] = await m.query(
      `INSERT INTO attendance_entries_management AS a
         (sheet_id, employee_id, work_date, code, work_value, overtime_hours, raw_value, source, updated_by)
       SELECT $1, c.employee_id, c.work_date, c.code, c.work_value, c.overtime_hours, c.raw_value, $8, $9
         FROM unnest($2::uuid[], $3::date[], $4::text[], $5::numeric[], $6::numeric[], $7::text[])
           AS c(employee_id, work_date, code, work_value, overtime_hours, raw_value)
       ON CONFLICT (employee_id, work_date) DO UPDATE
         SET code = EXCLUDED.code, work_value = EXCLUDED.work_value,
             overtime_hours = EXCLUDED.overtime_hours, raw_value = EXCLUDED.raw_value,
             source = EXCLUDED.source, updated_by = EXCLUDED.updated_by, updated_at = now()
         WHERE a.sheet_id = EXCLUDED.sheet_id
       RETURNING a.employee_id, extract(day FROM a.work_date)::int AS day`,
      [
        sheet.id,
        filled.map((c) => c.employeeId),
        filled.map((c) => dateOf(month, c.day)),
        filled.map((c) => c.code),
        filled.map((c) => WORK_VALUE[c.code]),
        filled.map((c) => c.overtimeHours ?? 0),
        filled.map((c) => c.rawValue ?? null),
        options.source,
        options.actorId,
      ],
    );
    assertAllSaved(filled, saved, (id) => {
      const member = members.find((r) => r.employeeId === id);
      return member?.fullName ?? id;
    });
  }
  return { saved: filled.length, removed: cleared.length };
}

function assertAllSaved(
  wanted: CellInput[],
  saved: { employee_id: string; day: number }[],
  nameOf: (employeeId: string) => string,
): void {
  if (saved.length === wanted.length) return;
  const done = new Set(saved.map((r) => keyOf(r.employee_id, String(r.day))));
  const taken = wanted
    .filter((c) => !done.has(keyOf(c.employeeId, String(c.day))))
    .slice(0, 5)
    .map((c) => `${nameOf(c.employeeId)} ngày ${c.day}`);
  throw new ConflictException(
    `Đã chấm ở chi nhánh khác: ${taken.join(', ')}. Chưa ghi ô nào`,
  );
}
