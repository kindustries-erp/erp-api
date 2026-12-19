import type { QueryRunner } from 'typeorm';
import { CreateFinanceImportBatches20261218150000 } from './20261218150000-create-finance-import-batches';

describe('CreateFinanceImportBatches20261218150000', () => {
  const run = async (direction: 'up' | 'down') => {
    const query = jest.fn(() => Promise.resolve([]));
    await new CreateFinanceImportBatches20261218150000()[direction]({
      query,
    } as unknown as QueryRunner);
    return query.mock.calls.map((c: unknown[]) => c[0] as string).join('\n');
  };

  it('up() tạo bảng và dựng lô cũ từ dòng còn hiệu lực, chạy lại không nhân đôi', async () => {
    const sql = await run('up');
    expect(sql).toContain(
      'CREATE TABLE IF NOT EXISTS "finance_import_batches"',
    );
    expect(sql).toContain('v."is_deleted" = false');
    expect(sql).toContain('ON CONFLICT ("id") DO NOTHING');
  });

  it('down() chỉ xóa bảng lô, không đụng dòng tiền', async () => {
    const sql = await run('down');
    expect(sql).toBe('DROP TABLE IF EXISTS "finance_import_batches"');
  });
});
