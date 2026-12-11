import { applyCaseSpecialFilters } from './case-query.special';

const run = (values: string[]) => {
  const andWhere = jest.fn();
  applyCaseSpecialFilters({ andWhere } as never, { dataWarnings: values });
  return andWhere.mock.calls as [string, Record<string, string>][];
};

describe('applyCaseSpecialFilters: cảnh báo', () => {
  it('mã lưu truyền qua tham số; nhiều mã nối bằng OR', () => {
    const [[sql, params]] = run(['COST_MISSING', 'SPLIT_MISMATCH']);
    expect(sql).toBe(
      '(jsonb_exists("c"."data_warnings", :warning0) OR jsonb_exists("c"."data_warnings", :warning1))',
    );
    expect(params).toEqual({
      warning0: 'COST_MISSING',
      warning1: 'SPLIT_MISMATCH',
    });
  });

  it('mã tính lúc đọc và ANY/NONE dùng SQL cố định', () => {
    expect(run(['SUSPECT_DUPLICATE_RECEIPT'])[0][0]).toContain(
      "dm.source_channel = 'OFF_SYSTEM_MANUAL'",
    );
    expect(run(['ANY'])[0][0]).toContain(
      'jsonb_array_length("c"."data_warnings")',
    );
    expect(run(['NONE'])[0][0]).toMatch(/= 0\)$/);
  });

  it('mã cảnh báo phiếu thu chi lọc bằng SQL trên cashflow_vouchers_garage, nối OR với mã khác', () => {
    const [[sql, params]] = run([
      'SUSPECT_VOUCHER_RECEIPT_OVER',
      'COST_MISSING',
    ]);
    expect(sql).toContain('"cashflow_vouchers_garage" "v"');
    expect(sql).toContain(' OR jsonb_exists("c"."data_warnings", :warning1)');
    expect(params).toEqual({ warning1: 'COST_MISSING' });
    expect(run(['SUSPECT_VOUCHER_ON_CANCELLED_CASE'])[0][0]).toContain(
      `"c"."status" = 'CANCELLED'`,
    );
  });

  it('mã lạ (kể cả tên thuộc tính có sẵn) không vào SQL', () => {
    expect(run(["x' OR 1=1 --", 'toString'])).toHaveLength(0);
  });
});
