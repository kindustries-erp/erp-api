import {
  classifyVoucher,
  previousPeriodRange,
  summarizeCashflow,
} from './period-cashflow.helper';

describe('period-cashflow.helper', () => {
  it.each([
    ['RECEIPT', null, 'ACTUAL_IN'],
    ['RECEIPT', 'PAID', 'ACTUAL_IN'],
    ['RECEIPT', 'EXPECTED', 'EXPECTED_IN'],
    ['RECEIPT', 'CANCELLED', null],
    ['PAYMENT', 'PENDING', 'PLANNED_OUT'],
    ['PAYMENT', 'APPROVED', 'PLANNED_OUT'],
    ['PAYMENT', 'PAID', 'ACTUAL_OUT'],
    ['PAYMENT', null, 'ACTUAL_OUT'],
    ['PAYMENT', 'EXPECTED', null],
    ['OTHER', null, null],
  ])('%s/%s → %s', (type, status, expected) => {
    expect(classifyVoucher(type, status)).toBe(expected);
  });

  it('cộng theo nhóm, ròng = thu − chi thực tế', () => {
    expect(
      summarizeCashflow([
        { category: 'ACTUAL_IN', amount: 100 },
        { category: 'ACTUAL_IN', amount: 50 },
        { category: 'EXPECTED_IN', amount: 7 },
        { category: 'ACTUAL_OUT', amount: 30 },
        { category: 'PLANNED_OUT', amount: 9 },
      ]),
    ).toEqual({
      actualIn: 150,
      expectedIn: 7,
      actualOut: 30,
      plannedOut: 9,
      net: 120,
    });
  });

  it('kỳ trước: trọn tháng so với tháng liền trước, kể cả nhiều tháng', () => {
    const base = '2026-07-01';
    expect(previousPeriodRange('2026-11-01', '2026-11-30', base)).toEqual({
      from: '2026-10-01',
      to: '2026-10-31',
    });
    expect(previousPeriodRange('2026-10-01', '2026-11-30', base)).toEqual({
      from: '2026-08-01',
      to: '2026-09-30',
    });
  });

  it('kỳ trước: lẻ ngày thì lấy khoảng cùng độ dài ngay trước', () => {
    expect(
      previousPeriodRange('2026-11-10', '2026-11-19', '2026-07-01'),
    ).toEqual({ from: '2026-10-31', to: '2026-11-09' });
  });

  it('kỳ trước: không có khi thiếu kỳ, kỳ ngược hoặc trước mốc', () => {
    expect(
      previousPeriodRange(undefined, '2026-11-30', '2026-07-01'),
    ).toBeUndefined();
    expect(
      previousPeriodRange('2026-11-30', '2026-11-01', '2026-07-01'),
    ).toBeUndefined();
    expect(
      previousPeriodRange('2026-07-01', '2026-07-31', '2026-07-01'),
    ).toBeUndefined();
  });
});
