import { QueryRunner } from 'typeorm';

import { AddFinanceInvoiceItemLineNo20261219100000 } from './20261219100000-add-finance-invoice-item-line-no';

describe('AddFinanceInvoiceItemLineNo20261219100000', () => {
  const run = async (direction: 'up' | 'down') => {
    const query = jest.fn(() => Promise.resolve([]));
    await new AddFinanceInvoiceItemLineNo20261219100000()[direction]({
      query,
    } as unknown as QueryRunner);
    return query.mock.calls.map((c: unknown[]) => c[0] as string);
  };

  it('up() thêm cột cho phép rỗng rồi đánh số dòng cũ theo từng hóa đơn', async () => {
    const [add, fill] = await run('up');
    expect(add).toContain('ADD COLUMN IF NOT EXISTS "line_no" integer');
    expect(add).not.toContain('NOT NULL');
    expect(fill).toContain(
      'PARTITION BY "invoice_id" ORDER BY "created_at", ctid',
    );
    expect(fill).toContain('t."line_no" IS NULL');
  });

  it('chỉ đụng bảng V2', async () => {
    const sql = [...(await run('up')), ...(await run('down'))].join('\n');
    expect(sql).not.toContain('erp_invoice_items');
  });

  it('down() xóa cột', async () => {
    expect(await run('down')).toEqual([
      'ALTER TABLE "finance_invoice_items" DROP COLUMN IF EXISTS "line_no"',
    ]);
  });
});
