import { QueryRunner } from 'typeorm';

import { AddFinanceInvoiceAdjustmentAudit20261220110000 } from './20261220110000-add-finance-invoice-adjustment-audit';

const COLUMNS = [
  'is_deleted',
  'match_basis',
  'actor_id',
  'deleted_at',
  'deleted_by',
  'delete_reason',
];

describe('AddFinanceInvoiceAdjustmentAudit20261220110000', () => {
  const run = async (direction: 'up' | 'down', cancelled = 0) => {
    const query = jest.fn((sql: string) =>
      Promise.resolve(sql.startsWith('SELECT') ? [{ cancelled }] : []),
    );
    const done = new AddFinanceInvoiceAdjustmentAudit20261220110000()[
      direction
    ]({ query } as unknown as QueryRunner);
    return { done, sql: () => query.mock.calls.map(([sql]) => sql) };
  };

  it('up() thêm đủ cột, chạy lại không lỗi và không sửa dòng cũ', async () => {
    const { done, sql } = await run('up');
    await done;
    const [columns, index] = sql();
    for (const name of COLUMNS)
      expect(columns).toContain(`ADD COLUMN IF NOT EXISTS "${name}"`);
    expect(index).toContain('CREATE UNIQUE INDEX IF NOT EXISTS');
    expect(index).toContain(
      '("adjusting_invoice_id") WHERE "is_deleted" = false',
    );
    expect(sql().join('\n')).not.toMatch(/\bUPDATE\b|erp_invoice/);
  });

  it('down() bỏ index và đúng các cột đã thêm', async () => {
    const { done, sql } = await run('down');
    await done;
    const [, index, columns] = sql();
    expect(index).toContain('DROP INDEX IF EXISTS');
    for (const name of COLUMNS)
      expect(columns).toContain(`DROP COLUMN IF EXISTS "${name}"`);
  });

  it('down() dừng khi còn dòng đã bỏ ghép', async () => {
    const { done, sql } = await run('down', 2);
    await expect(done).rejects.toThrow('Còn 2 dòng đã bỏ ghép');
    expect(sql()).toHaveLength(1);
  });
});
