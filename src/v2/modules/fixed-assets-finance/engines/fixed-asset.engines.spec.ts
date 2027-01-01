import { allocationError, splitCost } from '@/v2/core/engines/allocation';
import { addMonths, lastDayOf, monthOf, vnToday } from './period.engine';
import {
  type ChargeableAsset,
  monthlyAmountOf,
  nextCharge,
  periodDue,
} from './straight-line.engine';

const asset = (over: Partial<ChargeableAsset> = {}): ChargeableAsset => ({
  originalCost: 48_000_000,
  accumulated: 0,
  months: 60,
  chargedMonths: 0,
  monthlyAmount: 800_000,
  startPeriod: '2027-01-01',
  chargedThrough: null,
  ...over,
});

/** Chạy hết vòng đời, trả từng số trích. */
function runAll(cost: number, months: number, opening = 0, used = 0) {
  const a = asset({
    originalCost: cost,
    accumulated: opening,
    months,
    chargedMonths: used,
    monthlyAmount: monthlyAmountOf(cost - opening, months - used),
  });
  const charges: number[] = [];
  for (let i = 0; i < months + 5; i += 1) {
    const amount = nextCharge(a);
    if (!amount) break;
    charges.push(amount);
    a.accumulated += amount;
    a.chargedMonths += 1;
  }
  return charges;
}

describe('đường thẳng', () => {
  it.each([
    [48_000_000, 60],
    [10_000_000, 36],
    [100, 3],
    [1_000_001, 7],
    [2, 5],
  ])('giá gốc %d chia %d tháng: tổng đúng giá gốc', (cost, months) => {
    const charges = runAll(cost, months);
    expect(charges.length).toBeLessThanOrEqual(months);
    expect(charges.reduce((s, v) => s + v, 0)).toBe(cost);
  });

  it('tháng cuối nhận phần lẻ', () => {
    expect(runAll(10_000_000, 3)).toEqual([3_333_333, 3_333_333, 3_333_334]);
  });

  it('đầu kỳ đã trích một phần thì chỉ trích phần còn lại', () => {
    const charges = runAll(36_000_000, 36, 11_000_000, 11);
    expect(charges).toHaveLength(25);
    expect(charges.reduce((s, v) => s + v, 0)).toBe(25_000_000);
  });

  it('không cho nhảy tháng, không tính lại tháng đã chốt', () => {
    expect(periodDue(asset(), '2027-01-01')).toBe('DUE');
    expect(periodDue(asset(), '2027-02-01')).toBe('MISSING_PRIOR');
    expect(periodDue(asset({ startPeriod: '2027-03-01' }), '2027-01-01')).toBe(
      'LATER',
    );
    const charged = asset({ chargedThrough: '2027-01-01' });
    expect(periodDue(charged, '2027-01-01')).toBe('DONE');
    expect(periodDue(charged, '2027-02-01')).toBe('DUE');
    expect(periodDue(asset({ accumulated: 48_000_000 }), '2027-05-01')).toBe(
      'DONE',
    );
  });
});

describe('chia chi phí', () => {
  const own = { branchId: 'pq', expenseAccountId: '6424' };

  it('không khai tỷ lệ thì về chi nhánh của thẻ', () => {
    expect(splitCost(100, own, [])).toEqual([{ ...own, amount: 100 }]);
  });

  it('chia ba phần, phần cuối nhận số lẻ, tổng không đổi', () => {
    const parts = splitCost(1_000_000, own, [
      { branchId: 'pq', expenseAccountId: null, percent: 33.333 },
      { branchId: 'dt', expenseAccountId: '6414', percent: 33.333 },
      { branchId: 'lvl', expenseAccountId: null, percent: 33.334 },
    ]);
    expect(parts.map((p) => p.amount)).toEqual([333_330, 333_330, 333_340]);
    expect(parts[1].expenseAccountId).toBe('6414');
  });

  it('tỷ lệ phải đủ 100% và không trùng dòng', () => {
    const share = { branchId: 'pq', expenseAccountId: null, percent: 50 };
    expect(allocationError([share])).toContain('100%');
    expect(allocationError([share, share])).toContain('một dòng');
    expect(allocationError([share, { ...share, branchId: 'dt' }])).toBeNull();
    expect(allocationError([])).toBeNull();
  });
});

it('tháng: cộng qua năm, ngày cuối tháng, giờ Việt Nam', () => {
  expect(addMonths('2026-12-01', 1)).toBe('2027-01-01');
  expect(addMonths('2027-01-01', -1)).toBe('2026-12-01');
  expect(lastDayOf('2028-02-01')).toBe('2028-02-29');
  expect(monthOf('2027-03-19')).toBe('2027-03-01');
  expect(vnToday(new Date('2026-12-31T18:00:00Z'))).toBe('2027-01-01');
});
