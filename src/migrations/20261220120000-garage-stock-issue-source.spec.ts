import { QueryRunner } from 'typeorm';

import { GarageStockIssueSource20261220120000 } from './20261220120000-garage-stock-issue-source';

describe('GarageStockIssueSource20261220120000', () => {
  const run = async (direction: 'up' | 'down') => {
    const query = jest.fn((_sql: string) => Promise.resolve([]));
    await new GarageStockIssueSource20261220120000()[direction]({
      query,
    } as unknown as QueryRunner);
    return query.mock.calls.map(([sql]) => sql);
  };

  it('up() thêm hai cột nguồn cho phép rỗng và chạy lại không lỗi', async () => {
    const [columns] = await run('up');
    expect(columns).toContain('ALTER TABLE "garage_stock_issues"');
    expect(columns).toContain(
      'ADD COLUMN IF NOT EXISTS "source_type" varchar(32)',
    );
    expect(columns).toContain('ADD COLUMN IF NOT EXISTS "source_id" uuid');
    expect(columns).not.toContain('NOT NULL');
  });

  it('up() chặn hai phiếu xuất còn hiệu lực cho cùng một nguồn', async () => {
    const [, index] = await run('up');
    expect(index).toContain(
      'CREATE UNIQUE INDEX IF NOT EXISTS "ux_garage_stock_issues_source"',
    );
    expect(index).toContain('("source_type", "source_id")');
    expect(index).toContain(
      `WHERE "is_deleted" = false AND "status" <> 'CANCELLED' AND "source_id" IS NOT NULL`,
    );
  });

  it('up() không sửa dữ liệu phiếu cũ', async () => {
    expect((await run('up')).join('\n')).not.toMatch(/\bUPDATE\b|\bDELETE\b/);
  });

  it('down() bỏ index trước rồi bỏ đúng hai cột đã thêm', async () => {
    const [index, columns] = await run('down');
    expect(index).toContain(
      'DROP INDEX IF EXISTS "ux_garage_stock_issues_source"',
    );
    expect(columns).toContain('DROP COLUMN IF EXISTS "source_id"');
    expect(columns).toContain('DROP COLUMN IF EXISTS "source_type"');
  });
});
