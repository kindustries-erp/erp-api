import {
  formatAttendanceCell,
  parseAttendanceCell,
} from '@/v2/core/engines/payroll';
import type { ImportColumnDef, ImportSchema } from '@/v2/core/engines/xlsx';
import type { GridMember } from '../attendance.types';

export type AttendanceDayKey = `d${number}`;

/** Một dòng trong file: mã, tên nhân viên và chữ ở ô của từng ngày. */
export type AttendanceImportRow = {
  employeeCode: string;
  fullName: string | null;
} & Record<AttendanceDayKey, string | null>;

const MAX_DAYS = 31;
export const dayKey = (day: number): AttendanceDayKey => `d${day}`;
export const IMPORT_DAYS = Array.from({ length: MAX_DAYS }, (_, i) => i + 1);

const dayColumn = (day: number): ImportColumnDef<AttendanceImportRow> => ({
  key: dayKey(day),
  header: String(day),
  aliases: [
    String(day).padStart(2, '0'),
    `Ngày ${day}`,
    `Ngày ${String(day).padStart(2, '0')}`,
  ],
  type: 'string',
  maxLength: 64,
  width: 6,
  validate: (value) =>
    parseAttendanceCell(String(value))
      ? null
      : `không hiểu "${String(value)}", xem sheet Ky_hieu`,
});

export const TEMPLATE_SHEET = 'Cham_cong';

/** Không ép tên sheet: file của từng chi nhánh đặt tên khác nhau, lấy sheet đầu tiên. */
export const ATTENDANCE_SCHEMA: ImportSchema<AttendanceImportRow> = {
  uniqueBy: ['employeeCode'],
  columns: [
    {
      key: 'employeeCode',
      header: 'Mã nhân viên',
      aliases: ['Mã NV', 'MSNV'],
      type: 'string',
      required: true,
      maxLength: 64,
      transform: (v) => (typeof v === 'string' ? v.trim().toUpperCase() : v),
    },
    {
      key: 'fullName',
      header: 'Họ và tên',
      aliases: ['Họ tên', 'Tên nhân viên'],
      type: 'string',
      width: 28,
    },
    ...IMPORT_DAYS.map(dayColumn),
  ],
};

export const LEGEND_SHEET = {
  name: 'Ky_hieu',
  columns: [
    { header: 'Ký hiệu', width: 14 },
    { header: 'Ý nghĩa', width: 60 },
  ],
  rows: [
    ['X hoặc 1', 'Đủ công'],
    ['N hoặc 0,5', 'Nửa công'],
    ['P', 'Nghỉ phép hưởng lương'],
    ['L', 'Nghỉ lễ hưởng lương'],
    ['K hoặc 0', 'Nghỉ không lương'],
    ['CN', 'Ngày nghỉ hằng tuần'],
    ['X+2', 'Đủ công và tăng ca 2 giờ'],
    ['+8', 'Tăng ca 8 giờ vào ngày nghỉ'],
    ['Để trống', 'Không đổi ô đang có trên ERP'],
  ],
};

/** Dòng mẫu điền sẵn nhân viên của chi nhánh và công đã có. */
export function templateRowOf(
  member: GridMember,
): Partial<AttendanceImportRow> {
  return {
    employeeCode: member.employeeCode,
    fullName: member.fullName,
    ...Object.fromEntries(
      member.cells
        .filter((c) => !c.elsewhere)
        .map((c) => [dayKey(c.day), formatAttendanceCell(c)]),
    ),
  };
}
