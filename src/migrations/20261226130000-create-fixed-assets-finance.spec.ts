import type { MigrationInterface, QueryRunner } from 'typeorm';
import { CreateFixedAssetsFinance20261226130000 } from './20261226130000-create-fixed-assets-finance';
import { CreateFixedAssetRunsFinance20261226140000 } from './20261226140000-create-fixed-asset-runs-finance';
import { CreateFixedAssetMovementsFinance20261226150000 } from './20261226150000-create-fixed-asset-movements-finance';

const runnerOf = (count = 0) => {
  const query = jest.fn().mockResolvedValue([{ count }]);
  return {
    runner: { query } as unknown as QueryRunner,
    sql: () => query.mock.calls.map((c) => String(c[0])).join('\n'),
  };
};

describe('migration tài sản và CCDC', () => {
  const cases: [string, MigrationInterface][] = [
    ['fixed_assets_finance', new CreateFixedAssetsFinance20261226130000()],
    [
      'fixed_asset_runs_finance',
      new CreateFixedAssetRunsFinance20261226140000(),
    ],
    [
      'fixed_asset_movements_finance',
      new CreateFixedAssetMovementsFinance20261226150000(),
    ],
  ];

  it.each(cases)('%s: lên tạo bảng, xuống gỡ bảng', async (table, m) => {
    const up = runnerOf();
    await m.up(up.runner);
    expect(up.sql()).toContain(`CREATE TABLE IF NOT EXISTS "${table}"`);
    const down = runnerOf();
    await m.down(down.runner);
    expect(down.sql()).toContain(`DROP TABLE IF EXISTS "${table}"`);
  });

  it.each(cases)('%s: còn dữ liệu đã dùng thì không gỡ', async (_t, m) => {
    const { runner, sql } = runnerOf(2);
    await expect(m.down(runner)).rejects.toThrow('không gỡ bảng được');
    expect(sql()).not.toContain('DROP TABLE');
  });

  it('mỗi tài sản mỗi tháng một dòng, kỳ từ 01/2027', async () => {
    const { runner, sql } = runnerOf();
    await new CreateFixedAssetRunsFinance20261226140000().up(runner);
    expect(sql()).toContain('UNIQUE ("asset_id", "period")');
    expect(sql()).toContain("DATE '2027-01-01'");
  });
});
