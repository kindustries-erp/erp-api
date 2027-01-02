import type { QueryRunner } from 'typeorm';
import {
  type StatutorySettings,
  statutoryError,
} from '@/v2/core/engines/payroll';
import {
  CreatePayrollFinance20270102100000,
  SEED_SETTINGS,
} from './20270102100000-create-payroll-finance';

const runnerOf = (count = 0) => {
  const query = jest.fn().mockResolvedValue([{ count }]);
  return {
    runner: { query } as unknown as QueryRunner,
    sql: () => query.mock.calls.map((c) => String(c[0])).join('\n'),
  };
};

describe('migration tính lương', () => {
  const migration = new CreatePayrollFinance20270102100000();

  it('lên: một người một bảng lương mỗi kỳ; mức pháp định nạp ở trạng thái chưa duyệt', async () => {
    const { runner, sql } = runnerOf();
    await migration.up(runner);
    expect(sql()).toContain(
      '"ux_payroll_lines_employee_period" UNIQUE ("employee_id", "period")',
    );
    const insert = sql()
      .split('\n')
      .find((l) => l.includes('INSERT INTO'));
    expect(insert).not.toContain('approved_at');
  });

  it('bộ mức nạp sẵn hợp lệ, công ty đóng 21,5% rồi 21,3% từ tháng 02', () => {
    const totals = SEED_SETTINGS.map(({ rules }) => {
      expect(statutoryError(rules as StatutorySettings)).toBeNull();
      const e = rules.employer;
      return e.social + e.health + e.unemployment + e.accident + e.union;
    });
    expect(totals).toEqual([21.5, 21.3]);
  });

  it('xuống: còn dữ liệu lương thì từ chối', async () => {
    const empty = runnerOf();
    await migration.down(empty.runner);
    expect(empty.sql()).toContain('DROP TABLE');
    const used = runnerOf(2);
    await expect(migration.down(used.runner)).rejects.toThrow('không gỡ bảng');
    expect(used.sql()).not.toContain('DROP TABLE');
  });
});
