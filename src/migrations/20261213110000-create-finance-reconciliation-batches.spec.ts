import { QueryRunner } from 'typeorm';
import { CreateFinanceReconciliationBatches20261213110000 } from './20261213110000-create-finance-reconciliation-batches';

describe('CreateFinanceReconciliationBatches20261213110000', () => {
  const run = async (direction: 'up' | 'down') => {
    const query = jest.fn(() => Promise.resolve([]));
    await new CreateFinanceReconciliationBatches20261213110000()[direction]({
      query,
    } as unknown as QueryRunner);
    return query.mock.calls.map((c: unknown[]) => c[0] as string).join('\n');
  };

  it('up() tạo bảng lô và thêm batch_id vào sổ', async () => {
    const sql = await run('up');
    expect(sql).toContain(
      'CREATE TABLE IF NOT EXISTS "finance_reconciliation_batches"',
    );
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS "batch_id"');
  });

  it('down() gỡ cột và bảng', async () => {
    const sql = await run('down');
    expect(sql).toContain('DROP COLUMN IF EXISTS "batch_id"');
    expect(sql).toContain('DROP TABLE IF EXISTS');
  });
});
