import {
  formatAttendanceCell,
  overtimeKindOf,
  parseAttendanceCell,
  sumAttendance,
} from './attendance-day.engine';
import {
  calendarWorkDays,
  daysInMonth,
  shiftMonth,
  vnMonth,
} from './work-calendar.engine';

describe('lịch công', () => {
  it('công chuẩn đếm thứ Hai đến thứ Bảy của từng tháng', () => {
    expect(calendarWorkDays('2027-02')).toBe(24);
    expect(calendarWorkDays('2027-04')).toBe(26);
    expect(daysInMonth('2028-02')).toBe(29);
  });

  it('lùi tiến tháng qua năm, tháng hiện tại theo giờ Việt Nam', () => {
    expect(shiftMonth('2027-01', -1)).toBe('2026-12');
    expect(shiftMonth('2027-12', 1)).toBe('2028-01');
    expect(vnMonth(new Date('2027-01-31T18:00:00Z'))).toBe('2027-02');
  });
});

describe('ô công', () => {
  it.each([
    ['x', 'X', 0],
    ['1', 'X', 0],
    ['0,5', 'N', 0],
    ['½', 'N', 0],
    ['X + 2,5h', 'X', 2.5],
    ['L+4', 'L', 4],
    ['+8', 'CN', 8],
    ['cn', 'CN', 0],
  ])('đọc "%s"', (raw, code, overtimeHours) => {
    expect(parseAttendanceCell(raw)).toEqual({ code, overtimeHours });
  });

  it.each(['', 'Z', 'X+', 'X+25', 'X+0', 'X+1+1', '2', '08:00'])(
    'không nhận "%s"',
    (raw) => expect(parseAttendanceCell(raw)).toBeNull(),
  );

  it('viết ra rồi đọc lại không đổi', () => {
    const cell = { code: 'X', overtimeHours: 2.5 } as const;
    expect(parseAttendanceCell(formatAttendanceCell(cell))).toEqual(cell);
  });

  it('chia giờ tăng ca theo ngày thường, ngày nghỉ, ngày lễ', () => {
    expect(overtimeKindOf('2027-04', { day: 4, code: 'X' })).toBe('restDay');
    const totals = sumAttendance('2027-04', [
      { day: 1, code: 'X', overtimeHours: 2 },
      { day: 2, code: 'N', overtimeHours: 0 },
      { day: 3, code: 'P', overtimeHours: 0 },
      { day: 4, code: 'CN', overtimeHours: 8 },
      { day: 5, code: 'K', overtimeHours: 0 },
      { day: 16, code: 'L', overtimeHours: 4 },
    ]);
    expect(totals).toEqual({
      work: 3.5,
      paidLeave: 1,
      holiday: 1,
      unpaid: 1,
      overtime: { weekday: 2, restDay: 8, holiday: 4 },
      overtimeTotal: 14,
    });
  });
});
