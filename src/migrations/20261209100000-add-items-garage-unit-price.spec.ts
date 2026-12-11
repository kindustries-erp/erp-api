import { QueryRunner } from 'typeorm';
import { AddItemsGarageUnitPrice20261209100000 } from './20261209100000-add-items-garage-unit-price';

describe('AddItemsGarageUnitPrice20261209100000', () => {
  const makeRunner = () => {
    const query = jest.fn(() => Promise.resolve([]));
    return { runner: { query } as unknown as QueryRunner, query };
  };
  const sqlOf = (query: jest.Mock) =>
    query.mock.calls.map((c: unknown[]) => c[0] as string).join('\n');

  it('up() thêm unit_price numeric(18,2) nullable rồi lấy giá bán từ raw_data', async () => {
    const { runner, query } = makeRunner();
    await new AddItemsGarageUnitPrice20261209100000().up(runner);
    const sql = sqlOf(query);

    expect(sql).toContain(
      'ADD COLUMN IF NOT EXISTS "unit_price" numeric(18,2)',
    );
    expect(sql).not.toMatch(/NOT NULL/);
    expect(sql).toContain(`"raw_data"->>'salePrice'`);
    expect(sql).toContain('WHERE "unit_price" IS NULL');
    expect(sql.indexOf('ADD COLUMN')).toBeLessThan(sql.indexOf('UPDATE'));
  });

  it('down() xóa cột unit_price', async () => {
    const { runner, query } = makeRunner();
    await new AddItemsGarageUnitPrice20261209100000().down(runner);

    expect(sqlOf(query)).toContain('DROP COLUMN IF EXISTS "unit_price"');
  });
});
