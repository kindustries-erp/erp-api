import type { DataSource } from 'typeorm';
import { PayrollSummaryService } from './payroll-summary.service';

const row = (key: string, over = {}) => ({
  key,
  runs: 1,
  employees: 2,
  costBorne: 40,
  ...over,
});

function setup(rows: object[]) {
  const query = jest.fn((sql: string, _params?: unknown[]) =>
    Promise.resolve(
      sql.startsWith('WITH')
        ? rows
        : [{ id: 'dt', code: 'ĐT', name: 'Đào Trí' }],
    ),
  );
  const source = { manager: { query } } as unknown as DataSource;
  return { query, service: new PayrollSummaryService(source) };
}

describe('PayrollSummaryService', () => {
  it('theo chi nhánh: gắn tên, chi phí chịu gộp theo chi nhánh được chia', async () => {
    const { service, query } = setup([row('dt')]);
    const out = await service.summary('2027-01', '2027-02', 'BRANCH');
    expect(out.rows[0]).toMatchObject({ label: 'ĐT · Đào Trí', costBorne: 40 });
    const [sql, params] = query.mock.calls[0];
    expect(sql).toContain(`SELECT c->>'branchId' AS key`);
    expect(params).toEqual(['2027-01-01', '2027-02-01', null]);
  });

  it('phòng ban của một chi nhánh: không trả phần do chi nhánh khác trả', async () => {
    const { service } = setup([row('Kho'), row('Sơn', { runs: 0 })]);
    const own = await service.summary('2027-01', '2027-01', 'DEPARTMENT', 'dt');
    expect(own.rows).toMatchObject([{ key: 'Kho', costBorne: null }]);
    const all = await service.summary('2027-01', '2027-01', 'DEPARTMENT');
    expect(all.rows).toHaveLength(2);
  });

  it('từ chối khoảng tháng ngược và tháng trước 01/2027', async () => {
    const { service, query } = setup([]);
    await expect(
      service.summary('2027-02', '2027-01', 'MONTH'),
    ).rejects.toThrow('phải trước');
    await expect(
      service.summary('2026-12', '2027-01', 'MONTH'),
    ).rejects.toThrow('từ tháng 01/2027');
    expect(query).not.toHaveBeenCalled();
  });
});
