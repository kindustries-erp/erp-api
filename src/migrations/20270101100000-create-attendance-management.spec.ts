import type { QueryRunner } from 'typeorm';
import { CreateAttendanceManagement20270101100000 } from './20270101100000-create-attendance-management';

const runnerOf = (count = 0) => {
  const query = jest.fn().mockResolvedValue([{ count }]);
  return {
    runner: { query } as unknown as QueryRunner,
    sql: () => query.mock.calls.map((c) => String(c[0])).join('\n'),
  };
};

describe('migration bảng công', () => {
  const migration = new CreateAttendanceManagement20270101100000();

  it('lên: một bảng mỗi chi nhánh mỗi tháng, một ô mỗi người mỗi ngày', async () => {
    const { runner, sql } = runnerOf();
    await migration.up(runner);
    expect(sql()).toContain('UNIQUE ("branch_id", "period")');
    expect(sql()).toContain('UNIQUE ("employee_id", "work_date")');
  });

  it('xuống: gỡ bảng trống, còn bảng công thì từ chối', async () => {
    const empty = runnerOf();
    await migration.down(empty.runner);
    expect(empty.sql()).toContain('DROP TABLE');
    const used = runnerOf(1);
    await expect(migration.down(used.runner)).rejects.toThrow(
      'không gỡ bảng được',
    );
    expect(used.sql()).not.toContain('DROP TABLE');
  });
});
