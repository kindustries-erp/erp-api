import { QueryRunner } from 'typeorm';

import { GarageStockInvoiceFlag20261220190000 } from './20261220190000-garage-stock-invoice-flag';

describe('GarageStockInvoiceFlag20261220190000', () => {
  const run = async (direction: 'up' | 'down') => {
    const query = jest.fn((_sql: string) => Promise.resolve([]));
    await new GarageStockInvoiceFlag20261220190000()[direction]({
      query,
    } as unknown as QueryRunner);
    return query.mock.calls.map(([sql]) => sql);
  };

  it('up() thêm cột cho đủ sáu bảng của hai sổ kho', async () => {
    const sql = await run('up');
    const added = sql.filter((s) => s.includes('ADD COLUMN "invoice_flag"'));
    expect(added).toHaveLength(6);
    expect(
      sql.filter((s) => s.startsWith('UPDATE "garage_invoice_stock_')),
    ).toHaveLength(3);
    expect(sql.some((s) => s.startsWith('UPDATE "garage_stock_'))).toBe(false);
  });

  it('up() đưa invoice_flag vào cả hai unique index của số dư', async () => {
    const created = (await run('up')).filter((s) =>
      s.startsWith('CREATE UNIQUE INDEX'),
    );
    expect(created).toHaveLength(4);
    for (const s of created)
      expect(s).toContain('"item_code", "invoice_flag")');
  });

  it('up() mở bốn nguồn bút toán mới và cột has_invoice', async () => {
    const all = (await run('up')).join('\n');
    expect(all).toContain(
      `'STOCK_ISSUE', 'GOODS_RECEIPT', 'STOCK_RECEIPT', 'STOCK_ADJUSTMENT', 'SERVICE_CASE'`,
    );
    expect(all).toContain('"has_invoice" boolean NOT NULL DEFAULT true');
  });

  it('down() gộp ngăn trước khi dựng lại unique index và bỏ cột', async () => {
    const sql = await run('down');
    const at = (text: string) => sql.findIndex((s) => s.includes(text));
    expect(at('DELETE FROM "garage_stock_balances"')).toBeLessThan(
      at('CREATE UNIQUE INDEX "ux_garage_stock_balances_scope_branch_item"'),
    );
    expect(
      at('CREATE UNIQUE INDEX "ux_garage_stock_balances_scope_branch_item"'),
    ).toBeLessThan(
      at('ALTER TABLE "garage_stock_balances" DROP COLUMN "invoice_flag"'),
    );
    expect(sql.join('\n')).not.toMatch(
      /DELETE FROM "(journal_entries_finance|garage_stock_transactions)"/,
    );
  });
});
