import {
  nextPeriod,
  periodStartOf,
  planRecurrencePeriods,
  resolveAnchorId,
  resolveRecurrenceEnd,
} from './recurrence.rules';

const row = (over = {}) => ({
  id: 'r-1',
  periodYear: 2026,
  periodMonth: 11,
  ...over,
});

describe('recurrence.rules', () => {
  it('scope this không trải tháng nào', () => {
    expect(
      planRecurrencePeriods(row(), 'this', { untilYear: 2027, untilMonth: 3 }),
    ).toEqual([]);
  });

  it('this_and_future trải từ kỳ kế tiếp đến hạn, qua năm, gồm kỳ hạn', () => {
    expect(
      planRecurrencePeriods(row(), 'this_and_future', {
        untilYear: 2027,
        untilMonth: 2,
      }),
    ).toEqual([
      { year: 2026, month: 12 },
      { year: 2027, month: 1 },
      { year: 2027, month: 2 },
    ]);
  });

  it('không có hạn thì mặc định +12 tháng (giống V1)', () => {
    const periods = planRecurrencePeriods(row(), 'this_and_future');
    expect(periods).toHaveLength(12);
    expect(periods[0]).toEqual({ year: 2026, month: 12 });
    expect(periods[11]).toEqual({ year: 2027, month: 11 });
  });

  it('ưu tiên hạn truyền vào, rồi hạn đã lưu trên dòng', () => {
    const saved = row({ recurrenceUntilYear: 2027, recurrenceUntilMonth: 1 });
    expect(resolveRecurrenceEnd(saved)).toEqual({ year: 2027, month: 1 });
    expect(
      resolveRecurrenceEnd(saved, { untilYear: 2027, untilMonth: 6 }),
    ).toEqual({ year: 2027, month: 6 });
    expect(planRecurrencePeriods(saved, 'this_and_future')).toHaveLength(2);
  });

  it('hạn không sau kỳ hiện tại thì rỗng', () => {
    expect(
      planRecurrencePeriods(row(), 'this_and_future', {
        untilYear: 2026,
        untilMonth: 11,
      }),
    ).toEqual([]);
    expect(
      planRecurrencePeriods(row(), 'this_and_future', {
        untilYear: 2026,
        untilMonth: 5,
      }),
    ).toEqual([]);
  });

  it('helper kỳ và neo', () => {
    expect(nextPeriod({ year: 2026, month: 12 })).toEqual({
      year: 2027,
      month: 1,
    });
    expect(periodStartOf({ year: 2027, month: 3 })).toBe('2027-03-01');
    expect(resolveAnchorId(row())).toBe('r-1');
    expect(resolveAnchorId(row({ recurrenceAnchorId: 'a-0' }))).toBe('a-0');
  });
});
