import type { DataSource } from 'typeorm';
import { GARAGE_DEBT_BASELINE_DATE } from './garage-debt-sql.helper';
import { legacyKgaraDebtsAnalytics } from './legacy-kgara-analytics.helper';

function makeService() {
  const query = jest.fn((_sql: string, _params?: unknown[]) =>
    Promise.resolve([] as Record<string, unknown>[]),
  );
  const ds = { query } as unknown as DataSource;
  const service = {
    getAnalytics: (f: Parameters<typeof legacyKgaraDebtsAnalytics>[1]) =>
      legacyKgaraDebtsAnalytics(ds, f),
  };
  return { service, query };
}

/** Bản cũ tính từ `kgara_*` (@deprecated), giữ để đối chiếu cũ/mới. */
describe('legacyKgaraDebtsAnalytics', () => {
  it('chạy 5 truy vấn, tất cả lọc chi nhánh bằng tham số và bỏ phiếu loại khỏi công nợ', async () => {
    const { service, query } = makeService();

    await service.getAnalytics({ branchId: 'b1' });

    expect(query).toHaveBeenCalledTimes(5);
    for (const [sql, params] of query.mock.calls) {
      expect(params).toEqual([GARAGE_DEBT_BASELINE_DATE, 'b1']);
      expect(sql).toContain('= $2');
      expect(sql).toContain('c.kgara_deleted_at IS NULL');
      expect(sql).toContain('c.exclude_from_debt IS NOT TRUE');
      expect(sql).not.toContain('b1');
    }
  });

  it('lãi gộp nối LATERAL LIMIT 1 để không nhân dòng khi mã vụ việc trùng', async () => {
    const { service, query } = makeService();

    await service.getAnalytics({ branchId: 'b1' });

    const withGp = query.mock.calls
      .map(([sql]) => sql as string)
      .filter((sql) => sql.includes('kgara_gross_profit'));
    expect(withGp.length).toBeGreaterThan(0);
    for (const sql of withGp) {
      expect(sql).toContain('LEFT JOIN LATERAL');
      expect(sql).toContain('LIMIT 1');
      expect(sql).not.toMatch(/LEFT JOIN kgara_gross_profit gp/);
    }
  });

  it('"đã chi" cộng HH môi giới, giám định viên cạnh cấn trừ PAYMENT', async () => {
    const { service, query } = makeService();

    await service.getAnalytics({});

    const paidSql = query.mock.calls
      .map(([sql]) => sql as string)
      .filter((sql) => sql.includes('pay.paid'));
    expect(paidSql).toHaveLength(3);
    for (const sql of paidSql) {
      expect(sql).toContain("settlement_type = 'PAYMENT'");
      expect(sql).toContain('6.1. HH môi giới');
      expect(sql).toContain('6.2. HH giám định viên');
      expect(sql).not.toContain('6.3. HH chung');
    }
  });

  it('dateFrom trước mốc bị thay bằng mốc; dateTo chỉ có ngày thì lấy hết ngày', async () => {
    const { service, query } = makeService();

    await service.getAnalytics({
      branchId: 'b1',
      dateFrom: '2020-01-01',
      dateTo: '2026-09-30',
    });

    for (const [sql, params] of query.mock.calls) {
      expect(params).toEqual([
        GARAGE_DEBT_BASELINE_DATE,
        'b1',
        '2026-09-30 23:59:59.999',
      ]);
      expect(sql).toContain('<= $3');
    }
  });

  it('dateFrom sau mốc được giữ; không có dữ liệu vẫn trả cấu trúc đầy đủ', async () => {
    const { service, query } = makeService();

    const res = await service.getAnalytics({
      branchId: 'b1',
      dateFrom: '2026-10-01',
    });

    expect(query.mock.calls[0][1]).toEqual(['2026-10-01', 'b1']);
    expect(res).toEqual(expect.any(Object));
    expect(Object.keys(res).length).toBeGreaterThan(0);
  });

  it('top khách gộp theo (tài khoản KGara, mã khách), phiếu không mã đứng riêng', async () => {
    const { service, query } = makeService();

    await service.getAnalytics({});

    const sqls = query.mock.calls.map(([sql]) => sql as string);
    const [customers, suppliers] = sqls.filter((s) => s.includes('LIMIT 5'));
    expect(customers).toContain(
      "GROUP BY c.account_key, COALESCE(NULLIF(TRIM(c.khach_hang_code), ''), c.id::text)",
    );
    expect(customers).toContain('SELECT c.account_key,');
    expect(suppliers).toContain('c.account_key,');
    expect(suppliers).toContain('GROUP BY 1, 2, 3');
  });

  it('trả accountKey cho từng đối tác trong top', async () => {
    const { service, query } = makeService();
    query.mockImplementation((sql: string) =>
      Promise.resolve(
        sql.includes('LIMIT 5')
          ? ['MAIN', 'OJ'].map((account_key) => ({
              account_key,
              partner_code: 'KHA-1',
              partner_name: account_key,
            }))
          : [],
      ),
    );

    const res = await service.getAnalytics({});

    expect(
      res.topReceivableCustomers.map((p) => [p.accountKey, p.partnerCode]),
    ).toEqual([
      ['MAIN', 'KHA-1'],
      ['OJ', 'KHA-1'],
    ]);
  });
});
