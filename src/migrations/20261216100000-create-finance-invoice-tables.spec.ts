import { QueryRunner } from 'typeorm';

import { CreateFinanceInvoiceTables20261216100000 } from './20261216100000-create-finance-invoice-tables';

describe('CreateFinanceInvoiceTables20261216100000', () => {
  const runner = () => {
    const query = jest.fn((..._args: unknown[]) => Promise.resolve([]));
    return { query, qr: { query } as unknown as QueryRunner };
  };
  const all = (query: jest.Mock) =>
    query.mock.calls.map((c: unknown[]) => c[0] as string).join('\n');

  it('up() tạo 3 bảng từ cấu trúc V1, không copy dữ liệu', async () => {
    const { query, qr } = runner();
    await new CreateFinanceInvoiceTables20261216100000().up(qr);
    const sql = all(query);
    expect(sql).toContain('"finance_invoices"');
    expect(sql).toContain('LIKE "erp_invoices"');
    expect(sql).toContain('LIKE "erp_invoice_items"');
    expect(sql).toContain('LIKE "erp_invoice_adjustment_netoff"');
    expect(sql).not.toMatch(/INSERT\s+INTO/i);
  });

  it('up() không FK sang bảng V1 (sync_id không có FK, danh mục chung là categories_management)', async () => {
    const { query, qr } = runner();
    await new CreateFinanceInvoiceTables20261216100000().up(qr);
    const sql = all(query);
    expect(sql).not.toContain('REFERENCES "erp_');
    expect(sql).toContain('REFERENCES "categories_management"');
  });

  it('up() nối FK nội bộ theo finance_invoices với ON DELETE CASCADE', async () => {
    const { query, qr } = runner();
    await new CreateFinanceInvoiceTables20261216100000().up(qr);
    const sql = all(query);
    expect(sql).toContain(
      'REFERENCES "finance_invoices"("id") ON DELETE CASCADE',
    );
    expect(sql).toContain('FK_finance_invoice_adjustments_original');
    expect(sql).toContain('FK_finance_invoice_adjustments_adjusting');
  });

  it('down() xóa bảng con trước bảng cha', async () => {
    const { query, qr } = runner();
    await new CreateFinanceInvoiceTables20261216100000().down(qr);
    const calls = query.mock.calls.map((c: unknown[]) => c[0] as string);
    expect(calls[0]).toContain('finance_invoice_adjustments');
    expect(calls[1]).toContain('finance_invoice_items');
    expect(calls[2]).toContain('"finance_invoices"');
  });
});
