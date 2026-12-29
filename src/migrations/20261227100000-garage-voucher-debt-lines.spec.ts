import type { QueryRunner } from 'typeorm';
import { GarageVoucherDebtLines20261227100000 } from './20261227100000-garage-voucher-debt-lines';

it('chỉ thêm hai cột cho phép rỗng, down gỡ đúng hai cột', async () => {
  const query = jest.fn().mockResolvedValue([]);
  const runner = { query } as unknown as QueryRunner;
  const migration = new GarageVoucherDebtLines20261227100000();
  await migration.up(runner);
  const up = query.mock.calls.map((c) => c[0] as string).join('\n');
  expect(up).toContain('ADD COLUMN IF NOT EXISTS "debt_lines" jsonb');
  expect(up).toContain('ADD COLUMN IF NOT EXISTS "other_note" varchar(500)');
  expect(up).not.toMatch(/NOT NULL|UPDATE|INSERT/);
  query.mockClear();
  await migration.down(runner);
  const down = query.mock.calls.map((c) => c[0] as string).join('\n');
  expect(down).toContain('DROP COLUMN IF EXISTS "debt_lines"');
  expect(down).toContain('DROP COLUMN IF EXISTS "other_note"');
});
