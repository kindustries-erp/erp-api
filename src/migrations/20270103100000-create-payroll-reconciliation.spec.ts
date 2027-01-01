import type { QueryRunner } from 'typeorm';
import { CreatePayrollReconciliation20270103100000 } from './20270103100000-create-payroll-reconciliation';

const runnerOf = (count = 0) => {
  const query = jest.fn().mockResolvedValue([{ count }]);
  return {
    runner: { query } as unknown as QueryRunner,
    sql: () => query.mock.calls.map((c) => String(c[0])).join('\n'),
  };
};

describe('migration đối soát lương và BHXH', () => {
  const migration = new CreatePayrollReconciliation20270103100000();

  it('lên: một người một phiếu mỗi tháng, một khoản chi khớp một người một lần', async () => {
    const { runner, sql } = runnerOf();
    await migration.up(runner);
    expect(sql()).toContain(
      '"ux_payroll_slips_employee_period" UNIQUE ("employee_id", "period")',
    );
    expect(sql()).toContain(
      '"ux_payroll_payments_line_voucher" UNIQUE ("line_id", "voucher_id")',
    );
  });

  it('xuống: còn dữ liệu thì từ chối', async () => {
    const empty = runnerOf();
    await migration.down(empty.runner);
    expect(empty.sql()).toContain('DROP TABLE');
    const used = runnerOf(1);
    await expect(migration.down(used.runner)).rejects.toThrow('không gỡ bảng');
    expect(used.sql()).not.toContain('DROP TABLE');
  });
});
