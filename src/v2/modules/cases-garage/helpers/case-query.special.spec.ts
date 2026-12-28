import {
  applyCaseSpecialFilters,
  paymentStatusSql,
} from './case-query.special';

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
      'dm.cashflow_management_id IS NULL',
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

describe('applyCaseSpecialFilters: tình trạng thu/chi', () => {
  const where = (filters: Record<string, string[]>) => {
    const andWhere = jest.fn();
    applyCaseSpecialFilters({ andWhere } as never, filters);
    return andWhere.mock.calls.map(([sql]) => sql as string);
  };

  it('paymentStatusSql: bốn nhóm theo đã thu so với tổng, nối OR, bỏ giá trị lạ', () => {
    expect(paymentStatusSql('p', 't', ['UNPAID'])).toBe('((p <= 0 AND t > 0))');
    expect(paymentStatusSql('p', 't', ['PARTIAL', 'OVER'])).toBe(
      '((p > 0 AND p < t) OR (p > t))',
    );
    expect(paymentStatusSql('p', 't', ['PAID'])).toBe('((t > 0 AND p = t))');
    expect(paymentStatusSql('p', 't', ["x' OR 1=1", 'toString'])).toBeNull();
  });

  it('einvoices: khách, bảo hiểm (nháp và đã phát hành), chưa xuất; nối OR, bỏ giá trị lạ', () => {
    const [both] = where({ einvoices: ['CUSTOMER', 'INSURER', 'x'] });
    expect(both).toContain(`"e"."status" IN ('SENT', 'ISSUED')`);
    expect(both).toMatch(
      /"buyer_role" = 'CUSTOMER'\) OR EXISTS .*"buyer_role" = 'INSURER'\)\)$/,
    );
    const [none] = where({ einvoices: ['NONE'] });
    expect(none).toMatch(/^\(NOT EXISTS /);
    expect(none).not.toContain('buyer_role');
    expect(where({ einvoices: ["x' OR 1=1", 'toString'] })).toEqual([]);
  });

  it('có phần dư từng bên: OVER theo phần dư, PARTIAL gồm phiếu một bên dư một bên nợ', () => {
    const sql = (v: string) => paymentStatusSql('p', 't', [v], 'o');
    expect(sql('OVER')).toBe('((o > 0))');
    expect(sql('PARTIAL')).toBe('((p > 0 AND t - p + o > 0))');
    expect(sql('PAID')).toBe('((t > 0 AND p = t AND o <= 0))');
  });

  it('receivableStatus so đã thu với tổng phải thu', () => {
    const [sql] = where({ receivableStatus: ['PARTIAL'] });
    expect(sql).toContain('COALESCE("c"."total_amount_with_tax", 0)');
    expect(sql).not.toContain('"c"."cost" IS NOT NULL');
  });

  it('payableStatus chỉ xét phiếu đã có chi phí; giá trị lạ không thêm điều kiện', () => {
    const [sql] = where({ payableStatus: ['OVER'] });
    expect(sql.startsWith('("c"."cost" IS NOT NULL AND ')).toBe(true);
    expect(where({ payableStatus: ['NOPE'], receivableStatus: [] })).toEqual(
      [],
    );
  });
});
