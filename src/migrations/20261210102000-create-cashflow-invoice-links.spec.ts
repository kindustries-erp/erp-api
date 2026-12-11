import { QueryRunner } from 'typeorm';
import { CreateCashflowInvoiceLinks20261210102000 } from './20261210102000-create-cashflow-invoice-links';

describe('CreateCashflowInvoiceLinks20261210102000', () => {
  const makeRunner = () => {
    const query = jest.fn(() => Promise.resolve([]));
    return { runner: { query } as unknown as QueryRunner, query };
  };
  const sqlOf = (query: jest.Mock) =>
    query.mock.calls.map((c: unknown[]) => c[0] as string).join('\n');

  it('up() tạo bảng link với FK cascade tới dòng tiền, FK hóa đơn và unique cặp còn hiệu lực', async () => {
    const { runner, query } = makeRunner();
    await new CreateCashflowInvoiceLinks20261210102000().up(runner);
    const sql = sqlOf(query);

    expect(sql).toContain(
      'CREATE TABLE IF NOT EXISTS "cashflow_invoice_links"',
    );
    expect(sql).toContain(
      'REFERENCES "cashflow_vouchers_management"("id") ON DELETE CASCADE',
    );
    expect(sql).toContain('REFERENCES "erp_invoices"("id")');
    expect(sql).toContain(
      `"link_source" varchar(20) NOT NULL DEFAULT 'MANUAL'`,
    );
    expect(sql).toMatch(
      /CREATE UNIQUE INDEX IF NOT EXISTS "UQ_cashflow_invoice_links_active_pair"\s+ON "cashflow_invoice_links" \("cashflow_voucher_id", "invoice_id"\)\s+WHERE "is_deleted" = false/,
    );
  });

  it('up() không backfill và không đụng bảng cấn trừ', async () => {
    const { runner, query } = makeRunner();
    await new CreateCashflowInvoiceLinks20261210102000().up(runner);
    const sql = sqlOf(query);

    expect(sql).not.toContain('INSERT');
    expect(sql).not.toContain('erp_invoice_voucher_netoff');
  });

  it('down() drop bảng', async () => {
    const { runner, query } = makeRunner();
    await new CreateCashflowInvoiceLinks20261210102000().down(runner);

    expect(sqlOf(query)).toContain(
      'DROP TABLE IF EXISTS "cashflow_invoice_links"',
    );
  });
});
