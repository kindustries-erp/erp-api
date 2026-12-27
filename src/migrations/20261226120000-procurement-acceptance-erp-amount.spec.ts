import type { QueryRunner } from 'typeorm';
import { ProcurementAcceptanceErpAmount20261226120000 } from './20261226120000-procurement-acceptance-erp-amount';

it('thêm và gỡ cột giá gốc của lần nhận', async () => {
  const query = jest.fn().mockResolvedValue([]);
  const runner = { query } as unknown as QueryRunner;
  const migration = new ProcurementAcceptanceErpAmount20261226120000();
  await migration.up(runner);
  await migration.down(runner);
  expect(query.mock.calls[0][0]).toContain('ADD COLUMN IF NOT EXISTS "amount"');
  expect(query.mock.calls[1][0]).toContain('DROP COLUMN IF EXISTS "amount"');
});
