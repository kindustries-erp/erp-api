import { QueryRunner } from 'typeorm';
import { CreateReconciliationBatchesGarage20261217100000 } from './20261217100000-create-reconciliation-batches-garage';

describe('CreateReconciliationBatchesGarage20261217100000', () => {
  const run = async (direction: 'up' | 'down') => {
    const query = jest.fn(() => Promise.resolve([]));
    await new CreateReconciliationBatchesGarage20261217100000()[direction]({
      query,
    } as unknown as QueryRunner);
    return query.mock.calls.map((c: unknown[]) => c[0] as string).join('\n');
  };

  it('up() tạo bảng lô đối chiếu garage và index', async () => {
    const sql = await run('up');
    expect(sql).toContain(
      'CREATE TABLE IF NOT EXISTS "reconciliation_batches_garage"',
    );
    expect(sql).toContain('"case_ids" jsonb');
    expect(sql).toContain('IDX_reconciliation_batches_garage_parent');
  });

  it('down() xóa bảng', async () => {
    expect(await run('down')).toContain(
      'DROP TABLE IF EXISTS "reconciliation_batches_garage"',
    );
  });
});
