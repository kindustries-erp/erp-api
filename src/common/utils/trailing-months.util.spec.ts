import { trailingMonths } from './trailing-months.util';

describe('trailingMonths', () => {
  it('đủ 12 tháng liên tiếp, qua năm trước', () => {
    const months = trailingMonths('2026-03-31');
    expect(months).toHaveLength(12);
    expect(months[0]).toBe('2025-04');
    expect(months[11]).toBe('2026-03');
  });

  it('nhận số tháng tùy chọn', () => {
    expect(trailingMonths('2026-01-15', 2)).toEqual(['2025-12', '2026-01']);
  });
});
