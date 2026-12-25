import type { QueryRunner } from 'typeorm';
import { AddGarageWarehouses20261225160000 } from './20261225160000-add-garage-warehouses';

describe('AddGarageWarehouses20261225160000', () => {
  const run = async (direction: 'up' | 'down') => {
    const query = jest.fn(() => Promise.resolve([]));
    await new AddGarageWarehouses20261225160000()[direction]({
      query,
    } as unknown as QueryRunner);
    return query.mock.calls.map((c: unknown[]) => c[0] as string).join('\n');
  };

  it('up() tạo bốn bảng, thêm cột kho cho chứng từ và sổ giao dịch', async () => {
    const sql = await run('up');
    for (const table of [
      'garage_warehouses',
      'garage_stock_warehouse_balances',
      'garage_stock_transfers',
      'garage_stock_transfer_lines',
    ])
      expect(sql).toContain(`CREATE TABLE IF NOT EXISTS "${table}"`);
    for (const table of [
      'garage_stock_receipts',
      'garage_stock_issues',
      'garage_stock_adjustments',
      'goods_receipts_garage',
      'garage_stock_transactions',
    ])
      expect(sql).toContain(
        `ALTER TABLE "${table}" ADD COLUMN IF NOT EXISTS "warehouse_id"`,
      );
  });

  it('up() gán tồn cũ vào Kho chính, không sửa số dư chi nhánh', async () => {
    const sql = await run('up');
    expect(sql).toContain(`('KC', 'Kho chính', 'MAIN')`);
    expect(sql).toContain(`SUM(s."qty_on_hand") > 0`);
    expect(sql).not.toMatch(/UPDATE "garage_stock_balances"|DELETE FROM/);
  });

  it('dừng khi còn tồn chưa ghi chi nhánh, và khi gỡ lúc đã có phiếu điều chuyển', async () => {
    const runner = {
      query: jest.fn(() => Promise.resolve([{ count: 2 }])),
    } as unknown as QueryRunner;
    const migration = new AddGarageWarehouses20261225160000();
    await expect(migration.up(runner)).rejects.toThrow('chưa ghi chi nhánh');
    await expect(migration.down(runner)).rejects.toThrow('phiếu điều chuyển');
  });

  it('down() bỏ đủ bảng, cột và quyền', async () => {
    const sql = await run('down');
    expect(sql).toContain('DROP TABLE IF EXISTS "garage_warehouses"');
    expect(sql.match(/DROP COLUMN IF EXISTS "warehouse_id"/g)).toHaveLength(5);
    expect(sql).toContain('DELETE FROM "rbac_permissions"');
  });
});
