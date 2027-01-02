import type { AttendanceSheet } from '../entities/attendance-sheet.entity';
import type { EntryRow, MemberRow } from '../attendance.types';
import { buildGrid, expectedDays } from './attendance-grid.helper';

const branch = { id: 'dt', code: 'ĐT', name: 'Đào Trí' };
const member = (over: Partial<MemberRow> = {}): MemberRow => ({
  employeeId: 'e1',
  employeeCode: 'NV1',
  fullName: 'An',
  employmentType: 'OFFICIAL',
  startDate: null,
  leaveDate: null,
  ...over,
});
const entry = (over: Partial<EntryRow>): EntryRow => ({
  employeeId: 'e1',
  sheetId: 's1',
  branchName: 'Đào Trí',
  day: 1,
  code: 'X',
  overtimeHours: 0,
  ...over,
});
const sheet = {
  id: 's1',
  status: 'LOCKED',
  standardDays: 25,
  lockedAt: null,
} as AttendanceSheet;

describe('lưới công', () => {
  it('ngày phải đi làm tính từ ngày vào tới ngày nghỉ, bỏ Chủ nhật', () => {
    expect(expectedDays('2027-04', member())).toHaveLength(26);
    expect(
      expectedDays(
        '2027-04',
        member({ startDate: '2027-04-02', leaveDate: '2027-04-05' }),
      ),
    ).toEqual([2, 3, 5]);
  });

  it('ngày đã chấm ở chi nhánh khác hiện tên nơi chấm, không cộng công và không báo thiếu', () => {
    const grid = buildGrid(
      '2027-04',
      branch,
      sheet,
      [member()],
      [
        entry({ day: 1, overtimeHours: 2 }),
        entry({ day: 2, sheetId: 's2', branchName: 'Lê Văn Lương' }),
      ],
    );
    expect(grid.members[0].cells[1].elsewhere).toBe('Lê Văn Lương');
    expect(grid.totals).toEqual({
      work: 1,
      unpaid: 0,
      overtime: 2,
      missing: 24,
    });
    expect(grid).toMatchObject({ standardDays: 25, calendarDays: 26 });
  });

  it('chưa có bảng công: nháp, công chuẩn theo lịch', () => {
    const grid = buildGrid('2027-02', branch, null, [], []);
    expect(grid).toMatchObject({
      sheetId: null,
      status: 'DRAFT',
      standardDays: 24,
      days: 28,
    });
  });
});
