import { QueryRunner } from 'typeorm';
import { AddQuoteFieldsCasesGarage20261129090000 } from './20261129090000-add-quote-fields-cases-garage';

describe('AddQuoteFieldsCasesGarage20261129090000', () => {
  const run = async (direction: 'up' | 'down') => {
    const query = jest.fn<Promise<unknown[]>, [string]>(() =>
      Promise.resolve([]),
    );
    await new AddQuoteFieldsCasesGarage20261129090000()[direction]({
      query,
    } as unknown as QueryRunner);
    return query.mock.calls.map(([sql]) => sql);
  };

  it('up() chỉ thêm 9 cột nullable, không sửa dữ liệu', async () => {
    const sql = await run('up');
    expect(sql).toHaveLength(9);
    sql.forEach((s) =>
      expect(s).toMatch(/^ALTER TABLE .+ ADD COLUMN IF NOT EXISTS .+ NULL$/),
    );
    expect(sql).toContain(
      'ALTER TABLE "cases_garage" ADD COLUMN IF NOT EXISTS "quote_detail" jsonb NULL',
    );
    expect(sql).toContain(
      'ALTER TABLE "case_lines_garage" ADD COLUMN IF NOT EXISTS "total_cost" numeric(18,2) NULL',
    );
  });

  it('down() xóa đúng 9 cột đã thêm', async () => {
    const added = (await run('up')).map((s) =>
      s.replace(/ ADD COLUMN IF NOT EXISTS ("[a-z_]+").*$/, ' DROP $1'),
    );
    const dropped = (await run('down')).map((s) =>
      s.replace(' DROP COLUMN IF EXISTS', ' DROP'),
    );
    expect(dropped).toEqual(added);
  });
});
