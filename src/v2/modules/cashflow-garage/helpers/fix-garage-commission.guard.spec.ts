import {
  assertExpectations,
  CommissionFixGuardError,
  resolveCommissionFixMode,
} from './fix-garage-commission.guard';

describe('resolveCommissionFixMode', () => {
  it('mặc định và --dry-run là dry-run', () => {
    expect(resolveCommissionFixMode([], 'erp_greenway_staging').write).toBe(
      false,
    );
    expect(
      resolveCommissionFixMode(
        ['--apply', '--dry-run', '--confirm=erp_greenway_staging'],
        'erp_greenway_staging',
      ).write,
    ).toBe(false);
  });

  it('ghi ở mọi DB đều cần --confirm đúng tên', () => {
    expect(() =>
      resolveCommissionFixMode(['--apply'], 'erp_greenway_test'),
    ).toThrow(CommissionFixGuardError);
    expect(() =>
      resolveCommissionFixMode(
        ['--apply', '--confirm=erp_greenway_staging'],
        'erp_greenway_test',
      ),
    ).toThrow('--confirm=erp_greenway_test');
    expect(
      resolveCommissionFixMode(
        ['--apply', '--confirm=erp_greenway_test'],
        'erp_greenway_test',
      ).write,
    ).toBe(true);
  });
});

describe('assertExpectations', () => {
  it('khớp thì qua, số tiền cho lệch làm tròn', () => {
    expect(() =>
      assertExpectations(['--expect-rows=3', '--expect-amount=1000.2'], {
        rows: 3,
        amount: 1000,
      }),
    ).not.toThrow();
  });

  it('thiếu hoặc lệch thì báo đủ từng khóa', () => {
    expect(() =>
      assertExpectations(['--expect-rows=2'], { rows: 3, amount: 10 }),
    ).toThrow(
      'Không ghi: --expect-rows=2 nhưng tính lại ra 3; thiếu --expect-amount=10',
    );
    expect(() =>
      assertExpectations(['--expect-rows=abc'], { rows: 3 }),
    ).toThrow(CommissionFixGuardError);
  });
});
