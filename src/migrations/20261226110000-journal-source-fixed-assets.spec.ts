import type { QueryRunner } from 'typeorm';
import { JournalSourceFixedAssets20261226110000 } from './20261226110000-journal-source-fixed-assets';

const runner = (count = 0) => {
  const query = jest.fn((sql: string, params?: string[]) =>
    Promise.resolve(params || !sql.includes('count(*)') ? [] : [{ count }]),
  );
  return { query, q: { query } as unknown as QueryRunner };
};
const updateParams = (query: jest.Mock) =>
  (query.mock.calls as [string, string[]?][]).find(([sql]) =>
    sql.startsWith('UPDATE'),
  )?.[1];

describe('JournalSourceFixedAssets20261226110000', () => {
  const migration = new JournalSourceFixedAssets20261226110000();

  it('up() thêm ba nguồn tài sản, giữ nguồn cũ, đổi phiếu chi mua tài sản 211 sang 331', async () => {
    const { query, q } = runner();
    await migration.up(q);
    const sql = query.mock.calls.map((c) => c[0]).join('\n');
    for (const source of [
      'ASSET_RECEIPT',
      'ASSET_DEPRECIATION',
      'ASSET_MOVEMENT',
      'RECEIPT_NO_INVOICE',
    ]) {
      expect(sql).toContain(`'${source}'`);
    }
    expect(updateParams(query)).toEqual(['211', '331']);
  });

  it('down() đảo lại quy tắc, dừng khi còn bút toán tài sản', async () => {
    const { query, q } = runner();
    await migration.down(q);
    expect(updateParams(query)).toEqual(['331', '211']);
    await expect(migration.down(runner(1).q)).rejects.toThrow(
      'còn 1 bút toán tài sản',
    );
  });
});
