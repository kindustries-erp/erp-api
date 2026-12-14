import { BadRequestException } from '@nestjs/common';
import { assertCaseSplits, sumCaseSplits } from './voucher-case-split.rules';

describe('voucher-case-split.rules', () => {
  const splits = [
    { caseId: 'c1', amount: 100000.1 },
    { caseId: 'c2', amount: 200000.2 },
  ];

  it('sumCaseSplits làm tròn tới đồng lẻ 2 chữ số', () => {
    expect(sumCaseSplits(splits)).toBe(300000.3);
    expect(sumCaseSplits([])).toBe(0);
  });

  it('tổng bằng hoặc nhỏ hơn số tiền phiếu thì qua (phần dư chưa cấn)', () => {
    expect(() =>
      assertCaseSplits({ amount: '300000.30', splits }),
    ).not.toThrow();
    expect(() => assertCaseSplits({ amount: 500000, splits })).not.toThrow();
    expect(() => assertCaseSplits({ amount: 1, splits: [] })).not.toThrow();
  });

  it('tổng vượt số tiền phiếu → 400', () => {
    expect(() => assertCaseSplits({ amount: 300000.29, splits })).toThrow(
      BadRequestException,
    );
  });

  it('gửi caseId khác phiếu DV đầu → 400; trùng phiếu đầu thì qua', () => {
    expect(() =>
      assertCaseSplits({ amount: 1e6, caseId: 'c9', splits }),
    ).toThrow(/caseId/);
    expect(() =>
      assertCaseSplits({ amount: 1e6, caseId: 'c1', splits }),
    ).not.toThrow();
  });
});
