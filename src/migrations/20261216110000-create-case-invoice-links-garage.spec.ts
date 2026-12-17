import { QueryRunner } from 'typeorm';

import { CreateCaseInvoiceLinksGarage20261216110000 } from './20261216110000-create-case-invoice-links-garage';

describe('CreateCaseInvoiceLinksGarage20261216110000', () => {
  const runner = () => {
    const query = jest.fn((..._args: unknown[]) => Promise.resolve([]));
    return { query, qr: { query } as unknown as QueryRunner };
  };
  const all = (query: jest.Mock) =>
    query.mock.calls.map((c: unknown[]) => c[0] as string).join('\n');

  it('up() tạo bảng V2, không copy dữ liệu và không FK sang bảng V1', async () => {
    const { query, qr } = runner();
    await new CreateCaseInvoiceLinksGarage20261216110000().up(qr);
    const sql = all(query);
    expect(sql).toContain('"case_invoice_links_garage"');
    expect(sql).not.toMatch(/INSERT\s+INTO/i);
    expect(sql).not.toContain('kgara_');
    expect(sql).not.toContain('REFERENCES "erp_');
  });

  it('up() nối FK sang cases_garage (CASCADE) và finance_invoices', async () => {
    const { query, qr } = runner();
    await new CreateCaseInvoiceLinksGarage20261216110000().up(qr);
    const sql = all(query);
    expect(sql).toContain('REFERENCES "cases_garage"("id") ON DELETE CASCADE');
    expect(sql).toContain('REFERENCES "finance_invoices"("id")');
  });

  it('up() chặn trùng (vụ việc, hóa đơn) và giới hạn link_type IN/OUT', async () => {
    const { query, qr } = runner();
    await new CreateCaseInvoiceLinksGarage20261216110000().up(qr);
    const sql = all(query);
    expect(sql).toContain('UNIQUE ("case_id", "invoice_id")');
    expect(sql).toContain(`"link_type" IN ('IN', 'OUT')`);
  });

  it('down() xóa bảng', async () => {
    const { query, qr } = runner();
    await new CreateCaseInvoiceLinksGarage20261216110000().down(qr);
    expect(all(query)).toContain(
      'DROP TABLE IF EXISTS "case_invoice_links_garage"',
    );
  });
});
