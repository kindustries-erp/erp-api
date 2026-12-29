import type { QueryRunner } from 'typeorm';
import { AddInvoiceOnlyItemAndIssuedOffset20261224200000 } from './20261224200000-add-invoice-only-item-and-issued-offset';

describe('AddInvoiceOnlyItemAndIssuedOffset20261224200000', () => {
  const run = async (direction: 'up' | 'down') => {
    const query = jest.fn(() => Promise.resolve([]));
    await new AddInvoiceOnlyItemAndIssuedOffset20261224200000()[direction]({
      query,
    } as unknown as QueryRunner);
    return query.mock.calls.map((c: unknown[]) => c[0] as string).join('\n');
  };

  it('up() chỉ thêm ba cột, không ghi dữ liệu', async () => {
    const sql = await run('up');
    for (const column of [
      'invoice_item_code',
      'offset_issued_qty',
      'is_invoice_only',
    ])
      expect(sql).toContain(`ADD COLUMN IF NOT EXISTS "${column}"`);
    expect(sql).not.toMatch(/UPDATE |INSERT INTO|DELETE FROM/);
  });

  it('down() bỏ đủ ba cột', async () => {
    const sql = await run('down');
    for (const column of [
      'invoice_item_code',
      'offset_issued_qty',
      'is_invoice_only',
    ])
      expect(sql).toContain(`DROP COLUMN IF EXISTS "${column}"`);
  });
});
