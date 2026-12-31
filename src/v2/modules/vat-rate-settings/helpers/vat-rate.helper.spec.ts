import type { EntityManager } from 'typeorm';
import { findDefaultVatRate, pickVatRate, vnDay } from './vat-rate.helper';

const ROWS = [
  { rate: '8.00', effectiveFrom: '2025-07-01' },
  { rate: '10.00', effectiveFrom: '2027-01-01' },
];

describe('pickVatRate', () => {
  it.each([
    ['2024-01-01', 8],
    ['2025-07-01', 8],
    ['2026-12-31', 8],
    ['2027-01-01', 10],
    ['2030-05-05', 10],
  ])('ngày %s dùng mức %d%%', (day, rate) => {
    expect(pickVatRate(ROWS, day)).toBe(rate);
    expect(pickVatRate([...ROWS].reverse(), day)).toBe(rate);
  });

  it('chưa cài mức nào thì null, mức 0% vẫn là 0', () => {
    expect(pickVatRate([], '2027-01-01')).toBeNull();
    expect(
      pickVatRate(
        [{ rate: '0.00', effectiveFrom: '2020-01-01' }],
        '2027-01-01',
      ),
    ).toBe(0);
  });
});

describe('findDefaultVatRate', () => {
  const m = { find: jest.fn(async () => ROWS) } as unknown as EntityManager;

  it('chuyển mức đúng nửa đêm giờ Việt Nam', async () => {
    expect(vnDay(new Date('2026-12-31T17:00:00Z'))).toBe('2027-01-01');
    expect(await findDefaultVatRate(m, '2026-12-31T16:59:59Z')).toBe(8);
    expect(await findDefaultVatRate(m, '2026-12-31T17:00:00Z')).toBe(10);
  });

  it('không có ngày thì theo hôm nay', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2027-03-01T00:00:00Z'));
    expect(await findDefaultVatRate(m, null)).toBe(10);
    jest.useRealTimers();
  });
});
