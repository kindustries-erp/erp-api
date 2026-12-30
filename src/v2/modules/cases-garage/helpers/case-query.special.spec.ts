import {
  applyCaseSpecialFilters,
  paymentStatusSql,
  receivableStatusSql,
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

  const due = { paid: 'p', total: 't', outstanding: 'o' };

  it('receivableStatusSql: theo số còn phải thu, phiếu chưa hoàn thành tách riêng', () => {
    const sql = (v: string) => receivableStatusSql(due, [v]);
    expect(sql('NOT_COMPLETED')).toBe('((t > 0 AND o IS NULL))');
    expect(sql('UNPAID')).toBe('((o > 0 AND p <= 0))');
    expect(sql('PARTIAL')).toBe('((o > 0 AND p > 0))');
    expect(sql('PAID')).toBe('((t > 0 AND o <= 0))');
    expect(receivableStatusSql(due, ['UNPAID', 'PARTIAL', 'UNPAID'])).toBe(
      '((o > 0 AND p <= 0) OR (o > 0 AND p > 0))',
    );
  });

  it('OVER chỉ có ở tổng cả phiếu; PAID của tổng không gồm phiếu thu dư', () => {
    expect(receivableStatusSql(due, ['OVER', 'toString'])).toBeNull();
    const whole = { ...due, over: 'v' };
    expect(receivableStatusSql(whole, ['OVER'])).toBe('((v > 0))');
    expect(receivableStatusSql(whole, ['PAID'])).toBe(
      '((t > 0 AND o <= 0 AND v <= 0))',
    );
  });

  it('lọc riêng tổng, khách, bảo hiểm; mỗi khóa một điều kiện', () => {
    const [total, ...rest] = where({ receivableStatus: ['PARTIAL'] });
    expect(rest).toHaveLength(0);
    expect(total).not.toContain('"c"."cost" IS NOT NULL');
    const [customer] = where({ customerReceivableStatus: ['PAID'] });
    expect(customer).toContain('"c"."customer_receivable_amount"');
    expect(customer).not.toContain('"c"."insurer_receivable_amount", 0)');
    const [insurer] = where({ insurerReceivableStatus: ['NOT_COMPLETED'] });
    expect(insurer).toContain('COALESCE("c"."insurer_receivable_amount", 0)');
    expect(
      where({
        customerReceivableStatus: ['PAID'],
        insurerReceivableStatus: ['UNPAID'],
      }),
    ).toHaveLength(2);
  });

  it('payableStatus chỉ xét phiếu đã có chi phí; giá trị lạ không thêm điều kiện', () => {
    const [sql] = where({ payableStatus: ['OVER'] });
    expect(sql.startsWith('("c"."cost" IS NOT NULL AND ')).toBe(true);
    expect(where({ payableStatus: ['NOPE'], receivableStatus: [] })).toEqual(
      [],
    );
  });
});
