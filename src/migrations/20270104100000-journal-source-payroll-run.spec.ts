import type { QueryRunner } from 'typeorm';
import { JournalSourcePayrollRun20270104100000 } from './20270104100000-journal-source-payroll-run';

const runner = (count = 0) => {
  const query = jest.fn((sql: string) =>
    Promise.resolve(sql.includes('count(*)') ? [{ count }] : []),
  );
  return { query, q: { query } as unknown as QueryRunner };
};
const allSql = (query: jest.Mock) =>
  (query.mock.calls as [string][]).map(([sql]) => sql).join('\n');

describe('JournalSourcePayrollRun20270104100000', () => {
  const migration = new JournalSourcePayrollRun20270104100000();

  it('up() thêm PAYROLL_RUN, giữ các nguồn cũ', async () => {
    const { query, q } = runner();
    await migration.up(q);
    for (const source of ['INVOICE', 'ASSET_MOVEMENT', 'PAYROLL_RUN']) {
      expect(allSql(query)).toContain(`'${source}'`);
    }
  });

  it('down() bỏ PAYROLL_RUN, dừng khi còn bút toán lương', async () => {
    const { query, q } = runner();
    await migration.down(q);
    const check = (query.mock.calls as [string][]).at(-1)![0];
    expect(check).not.toContain('PAYROLL_RUN');
    expect(check).toContain("'ASSET_MOVEMENT'");
    await expect(migration.down(runner(2).q)).rejects.toThrow(
      'còn 2 bút toán lương',
    );
  });
});
