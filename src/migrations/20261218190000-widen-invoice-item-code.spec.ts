import { QueryRunner } from 'typeorm';

import { WidenInvoiceItemCode20261218190000 } from './20261218190000-widen-invoice-item-code';

describe('WidenInvoiceItemCode20261218190000', () => {
  const run = async (direction: 'up' | 'down') => {
    const query = jest.fn(() => Promise.resolve([]));
    await new WidenInvoiceItemCode20261218190000()[direction]({
      query,
    } as unknown as QueryRunner);
    return query.mock.calls.map((c: unknown[]) => c[0] as string);
  };

  it('up() nới item_code lên 128 ở cả bảng V2 và V1', async () => {
    expect(await run('up')).toEqual([
      'ALTER TABLE "finance_invoice_items" ALTER COLUMN "item_code" TYPE varchar(128)',
      'ALTER TABLE "erp_invoice_items" ALTER COLUMN "item_code" TYPE varchar(128)',
    ]);
  });

  it('down() cắt mã về 32 ký tự trước khi thu cột, không lỗi vì mã dài', async () => {
    const sql = await run('down');
    expect(sql).toHaveLength(2);
    for (const statement of sql)
      expect(statement).toContain(
        'TYPE varchar(32) USING left("item_code", 32)',
      );
  });
});
