import { QueryRunner } from 'typeorm';
import { CreateFinanceNetoffAllocations20261213100000 } from './20261213100000-create-finance-netoff-allocations';

describe('CreateFinanceNetoffAllocations20261213100000', () => {
  const makeRunner = () => {
    const query = jest.fn(() => Promise.resolve([]));
    return { runner: { query } as unknown as QueryRunner, query };
  };
  const sqlOf = (query: jest.Mock) =>
    query.mock.calls.map((c: unknown[]) => c[0] as string).join('\n');

  it('up() tạo sổ cấn trừ với khóa idempotent duy nhất và số tiền dương', async () => {
    const { runner, query } = makeRunner();
    await new CreateFinanceNetoffAllocations20261213100000().up(runner);
    const sql = sqlOf(query);

    expect(sql).toContain(
      'CREATE TABLE IF NOT EXISTS "finance_netoff_allocations"',
    );
    expect(sql).toContain('CHECK ("amount" > 0)');
    expect(sql).toContain('"UQ_finance_netoff_allocations_key"');
    expect(sql).toMatch(
      /"UQ_finance_netoff_allocations_reversal_of"[\s\S]*WHERE "reversal_of_id" IS NOT NULL/,
    );
  });

  it('up() không đụng bảng cấn trừ V1', async () => {
    const { runner, query } = makeRunner();
    await new CreateFinanceNetoffAllocations20261213100000().up(runner);
    const sql = sqlOf(query);

    expect(sql).not.toContain('INSERT');
    expect(sql).not.toContain('erp_invoice_voucher_netoff');
  });

  it('down() drop bảng', async () => {
    const { runner, query } = makeRunner();
    await new CreateFinanceNetoffAllocations20261213100000().down(runner);

    expect(sqlOf(query)).toContain(
      'DROP TABLE IF EXISTS "finance_netoff_allocations"',
    );
  });
});
