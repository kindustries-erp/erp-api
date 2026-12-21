import { QueryRunner } from 'typeorm';

import { GarageInvoiceStock20261220150000 } from './20261220150000-garage-invoice-stock';

describe('GarageInvoiceStock20261220150000', () => {
  const run = async (direction: 'up' | 'down') => {
    const query = jest.fn((_sql: string, _params?: unknown[]) =>
      Promise.resolve([]),
    );
    await new GarageInvoiceStock20261220150000()[direction]({
      query,
    } as unknown as QueryRunner);
    return query.mock.calls;
  };
  const TABLES = [
    'garage_invoice_stock_balances',
    'garage_invoice_stock_transactions',
    'garage_invoice_stock_cost_layers',
    'invoice_item_links_garage',
    'item_invoice_aliases_garage',
  ];

  it('up() tạo đủ năm bảng, chạy lại không lỗi', async () => {
    const sql = (await run('up')).map(([s]) => s).join('\n');
    for (const table of TABLES) {
      expect(sql).toContain(`CREATE TABLE IF NOT EXISTS "${table}"`);
    }
    expect(sql).not.toMatch(/CREATE (UNIQUE )?INDEX (?!IF NOT EXISTS)/);
  });

  it('up() mỗi dòng hóa đơn chỉ có một liên kết; tên đã học unique theo tên và đơn vị', async () => {
    const sql = (await run('up')).map(([s]) => s).join('\n');
    expect(sql).toMatch(
      /UNIQUE INDEX IF NOT EXISTS "ux_invoice_item_links_garage_item"\s+ON "invoice_item_links_garage" \("invoice_item_id"\)/,
    );
    expect(sql).toContain(`("alias_normalized", COALESCE("unit", ''))`);
    expect(sql).toContain('WHERE "is_deleted" = false');
  });

  it('up() không đụng bảng hóa đơn và sổ kho thật', async () => {
    const sql = (await run('up')).map(([s]) => s).join('\n');
    expect(sql).not.toMatch(/"finance_invoice|"garage_stock_/);
    expect(sql).not.toMatch(/\bUPDATE\b|\bDROP\b/);
  });

  it('up() cấp quyền xem theo tồn kho và quyền ghép theo quyền sửa phiếu xuất', async () => {
    const grants = (await run('up'))
      .filter(([s]) => s.includes('rbac_permissions'))
      .map(([, params]) => params);
    expect(grants).toEqual([
      ['garage_stock_ledger', 'garage_invoice_stock', 'read'],
      ['garage_stock_issues', 'garage_invoice_stock', 'update'],
    ]);
  });

  it('down() gỡ quyền rồi xóa đúng năm bảng đã tạo', async () => {
    const calls = await run('down');
    expect(calls[0][0]).toContain('DELETE FROM "rbac_permissions"');
    expect(calls[0][1]).toEqual(['garage_invoice_stock']);
    const dropped = calls
      .slice(1)
      .map(([s]) => /DROP TABLE IF EXISTS "(\w+)"/.exec(s)?.[1]);
    expect(dropped.sort()).toEqual([...TABLES].sort());
  });
});
