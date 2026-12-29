import type { QueryRunner } from 'typeorm';
import { GoodsReceiptInvoiceStatus20261225180000 } from './20261225180000-goods-receipt-invoice-status';

const runner = (active = 0, entries = 0) => {
  const query = jest.fn((sql: string) =>
    Promise.resolve(
      sql.includes('count(*)')
        ? [{ count: sql.includes('reverted_at') ? active : entries }]
        : [],
    ),
  );
  return { query, q: { query } as unknown as QueryRunner };
};
const sqlOf = (query: jest.Mock) =>
  query.mock.calls.map((c: unknown[]) => c[0] as string).join('\n');

describe('GoodsReceiptInvoiceStatus20261225180000', () => {
  const migration = new GoodsReceiptInvoiceStatus20261225180000();

  it('up() tạo hai bảng, mỗi dòng chỉ một lần chốt còn hiệu lực, thêm nguồn bút toán', async () => {
    const { query, q } = runner();
    await migration.up(q);
    const sql = sqlOf(query);
    expect(sql).toContain(
      'CREATE TABLE IF NOT EXISTS "goods_receipt_invoice_matches_garage"',
    );
    expect(sql).toContain(
      'CREATE TABLE IF NOT EXISTS "goods_receipt_no_invoice_garage"',
    );
    expect(sql).toContain('WHERE "reverted_at" IS NULL');
    expect(sql).toContain("'RECEIPT_NO_INVOICE'");
    expect(sql).toContain("'STOCK_TRANSFER'");
    expect(sql).not.toMatch(/UPDATE |DELETE FROM/);
  });

  it('down() bỏ hai bảng và nguồn mới', async () => {
    const { query, q } = runner();
    await migration.down(q);
    const sql = sqlOf(query);
    expect(sql.match(/DROP TABLE/g)).toHaveLength(2);
    expect(sql.split('ADD CONSTRAINT')[1]).not.toContain('RECEIPT_NO_INVOICE');
  });

  it('down() dừng khi còn dòng đã chốt hoặc còn bút toán', async () => {
    await expect(migration.down(runner(3).q)).rejects.toThrow('Còn 3 dòng');
    await expect(migration.down(runner(0, 2).q)).rejects.toThrow(
      'còn 2 bút toán',
    );
  });
});
