import { QueryRunner } from 'typeorm';
import { AddItemsGarageGroupRawData20261203150000 } from './20261203150000-add-items-garage-group-raw-data';

describe('AddItemsGarageGroupRawData20261203150000', () => {
  const makeRunner = () => {
    const query = jest.fn(() => Promise.resolve([]));
    return { runner: { query } as unknown as QueryRunner, query };
  };
  const sqlOf = (query: jest.Mock) =>
    query.mock.calls.map((c: unknown[]) => c[0] as string).join('\n');

  it('up() thêm item_group, raw_data (nullable) và index nhóm', async () => {
    const { runner, query } = makeRunner();
    await new AddItemsGarageGroupRawData20261203150000().up(runner);
    const sql = sqlOf(query);

    expect(sql).toContain('ALTER TABLE "items_garage"');
    expect(sql).toContain(
      'ADD COLUMN IF NOT EXISTS "item_group" character varying(32)',
    );
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS "raw_data" jsonb');
    expect(sql).not.toMatch(/NOT NULL/);
    expect(sql).toContain(
      '"IDX_items_garage_item_group" ON "items_garage" ("item_group")',
    );
  });

  it('down() xóa index rồi xóa hai cột', async () => {
    const { runner, query } = makeRunner();
    await new AddItemsGarageGroupRawData20261203150000().down(runner);
    const sql = sqlOf(query);

    expect(sql).toContain('DROP INDEX IF EXISTS "IDX_items_garage_item_group"');
    expect(sql).toContain('DROP COLUMN IF EXISTS "raw_data"');
    expect(sql).toContain('DROP COLUMN IF EXISTS "item_group"');
    expect(sql.indexOf('DROP INDEX')).toBeLessThan(sql.indexOf('DROP COLUMN'));
  });
});
