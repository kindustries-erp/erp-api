import type { QueryRunner } from 'typeorm';
import { GarageVoucherCaseOther20261228100000 } from './20261228100000-garage-voucher-case-other';

const setup = (used: unknown[] = []) => {
  const query = jest.fn((sql: string) =>
    Promise.resolve(sql.startsWith('SELECT') ? used : []),
  );
  const sql = () => query.mock.calls.map((c) => c[0]).join('\n');
  return { runner: { query } as unknown as QueryRunner, sql };
};
const migration = new GarageVoucherCaseOther20261228100000();

it('up: thêm hai cột, cho phần trừ nợ bằng 0 khi có tiền khác, không sửa dữ liệu', async () => {
  const { runner, sql } = setup();
  await migration.up(runner);
  expect(sql()).toContain('"other_amount" numeric(18,2) NOT NULL DEFAULT 0');
  expect(sql()).toContain('"other_note" varchar(500)');
  expect(sql()).toContain('"amount" + "other_amount" > 0');
  expect(sql()).not.toMatch(/UPDATE|INSERT|DELETE/);
});

it('down: trả lại ràng buộc cũ', async () => {
  const { runner, sql } = setup();
  await migration.down(runner);
  expect(sql()).toContain('DROP COLUMN IF EXISTS "other_amount"');
  expect(sql()).toContain('CHECK ("amount" > 0)');
});

it('down: dừng khi đã có tiền khác', async () => {
  const { runner, sql } = setup([{}]);
  await expect(migration.down(runner)).rejects.toThrow(/mất dữ liệu/);
  expect(sql()).not.toContain('DROP');
});
