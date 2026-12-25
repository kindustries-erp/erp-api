import type { QueryRunner } from 'typeorm';
import { JournalSourceStockTransfer20261225170000 } from './20261225170000-journal-source-stock-transfer';

const runner = (count = 0) => {
  const query = jest.fn((sql: string) =>
    Promise.resolve(sql.includes('count(*)') ? [{ count }] : []),
  );
  return { query, q: { query } as unknown as QueryRunner };
};

describe('JournalSourceStockTransfer20261225170000', () => {
  const migration = new JournalSourceStockTransfer20261225170000();

  it('up() cho phép nguồn STOCK_TRANSFER và giữ các nguồn cũ', async () => {
    const { query, q } = runner();
    await migration.up(q);
    const sql = query.mock.calls.map(([s]) => s).join('\n');
    expect(sql).toContain("'STOCK_TRANSFER'");
    expect(sql).toContain("'GARAGE_PAYMENT'");
  });

  it('down() bỏ nguồn mới; còn bút toán điều chuyển thì dừng', async () => {
    const { query, q } = runner();
    await migration.down(q);
    const added = query.mock.calls
      .map(([s]) => s)
      .slice(1)
      .join('\n');
    expect(added).not.toContain("'STOCK_TRANSFER'");
    await expect(migration.down(runner(2).q)).rejects.toThrow('còn 2 bút toán');
  });
});
