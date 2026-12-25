import type { QueryRunner } from 'typeorm';
import { AddInvoiceLinkSubstituteOffset20261224180000 } from './20261224180000-add-invoice-link-substitute-offset';

describe('AddInvoiceLinkSubstituteOffset20261224180000', () => {
  const run = async (direction: 'up' | 'down') => {
    const query = jest.fn(() => Promise.resolve([]));
    await new AddInvoiceLinkSubstituteOffset20261224180000()[direction]({
      query,
    } as unknown as QueryRunner);
    return query.mock.calls.map((c: unknown[]) => c[0] as string).join('\n');
  };

  it('up() chỉ thêm bốn cột và index, không ghi dữ liệu', async () => {
    const sql = await run('up');
    for (const column of [
      'is_substitute',
      'offset_receipt_line_id',
      'offset_qty',
      'offset_posting_id',
    ])
      expect(sql).toContain(`ADD COLUMN IF NOT EXISTS "${column}"`);
    expect(sql).not.toMatch(/UPDATE |INSERT INTO|DELETE FROM/);
  });

  it('down() bỏ index rồi bỏ cột', async () => {
    const sql = await run('down');
    expect(sql).toContain('DROP INDEX IF EXISTS');
    expect(sql).toContain('DROP COLUMN IF EXISTS "is_substitute"');
  });
});
