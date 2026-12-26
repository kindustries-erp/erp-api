import type { QueryRunner } from 'typeorm';
import { ProcurementOrdersErpAssetLines20261226100000 } from './20261226100000-procurement-orders-erp-asset-lines';

const runner = (count = 0) => {
  const query = jest.fn((sql: string) =>
    Promise.resolve(sql.includes('count(*)') ? [{ count }] : []),
  );
  return { query, q: { query } as unknown as QueryRunner };
};
const sqlOf = (query: jest.Mock) =>
  query.mock.calls.map((c: unknown[]) => c[0] as string).join('\n');

describe('ProcurementOrdersErpAssetLines20261226100000', () => {
  const migration = new ProcurementOrdersErpAssetLines20261226100000();

  it('up() mở loại dòng tài sản, buộc dòng ASSET có nhóm TSCĐ hoặc CCDC', async () => {
    const { query, q } = runner();
    await migration.up(q);
    const sql = sqlOf(query);
    expect(sql).toContain("('GOODS', 'SERVICE', 'ASSET', 'ASSET_COST')");
    expect(sql).toContain("IN ('FIXED_ASSET', 'TOOL')");
    expect(sql).toContain("IN ('PENDING', 'NONE')");
    expect(sql).not.toMatch(/UPDATE |DELETE FROM/);
  });

  it('down() trả loại dòng cũ, dừng khi còn dòng tài sản', async () => {
    const { query, q } = runner();
    await migration.down(q);
    expect(sqlOf(query)).toContain("IN ('GOODS', 'SERVICE'))");
    await expect(migration.down(runner(2).q)).rejects.toThrow(
      'còn 2 dòng tài sản',
    );
  });
});
