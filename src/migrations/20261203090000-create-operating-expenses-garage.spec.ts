import { QueryRunner } from 'typeorm';
import { CreateOperatingExpensesGarage20261203090000 } from './20261203090000-create-operating-expenses-garage';

describe('CreateOperatingExpensesGarage20261203090000', () => {
  const makeRunner = () => {
    const query = jest.fn(() => Promise.resolve([]));
    return { runner: { query } as unknown as QueryRunner, query };
  };
  const sqlOf = (query: jest.Mock) =>
    query.mock.calls.map((c: unknown[]) => c[0] as string).join('\n');

  it('up() tạo bảng đủ cột, branch_ids mảng uuid có GIN, xóa mềm', async () => {
    const { runner, query } = makeRunner();
    await new CreateOperatingExpensesGarage20261203090000().up(runner);
    const sql = sqlOf(query);

    expect(sql).toContain(
      'CREATE TABLE IF NOT EXISTS "operating_expenses_garage"',
    );
    for (const col of [
      '"period_start" date NOT NULL',
      '"cost_group" character varying(20) NOT NULL',
      '"amount" numeric(18,2) NOT NULL DEFAULT 0',
      '"oj_amount" numeric(18,2) NOT NULL DEFAULT 0',
      `"source" character varying(20) NOT NULL DEFAULT 'NATIVE'`,
      '"source_cashflow_voucher_id" uuid',
      `"branch_ids" uuid[] NOT NULL DEFAULT '{}'`,
      '"is_deleted" boolean NOT NULL DEFAULT false',
    ]) {
      expect(sql).toContain(col);
    }
    expect(sql).toContain('CHECK ("period_month" BETWEEN 1 AND 12)');
    expect(sql).toContain(
      '"IDX_operating_expenses_garage_branch_ids" ON "operating_expenses_garage" USING GIN ("branch_ids")',
    );
    expect(sql).not.toContain('kgara_operating_expenses');
  });

  it('down() xóa mọi index rồi xóa bảng', async () => {
    const { runner, query } = makeRunner();
    await new CreateOperatingExpensesGarage20261203090000().down(runner);
    const calls = query.mock.calls.map((c: unknown[]) => c[0] as string);

    expect(calls.filter((s) => s.startsWith('DROP INDEX'))).toHaveLength(8);
    expect(calls[calls.length - 1]).toBe(
      'DROP TABLE IF EXISTS "operating_expenses_garage"',
    );
  });
});
