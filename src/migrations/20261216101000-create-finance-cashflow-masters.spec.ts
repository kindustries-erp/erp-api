import { QueryRunner } from 'typeorm';

import { CreateFinanceCashflowMasters20261216101000 } from './20261216101000-create-finance-cashflow-masters';

describe('CreateFinanceCashflowMasters20261216101000', () => {
  const runner = () => {
    const query = jest.fn((..._args: unknown[]) => Promise.resolve([]));
    return { query, qr: { query } as unknown as QueryRunner };
  };
  const calls = (query: jest.Mock) =>
    query.mock.calls.map((c: unknown[]) => c[0] as string);

  it('up() tạo 5 bảng danh mục và chép dữ liệu giữ id, không ghi đè dòng có sẵn', async () => {
    const { query, qr } = runner();
    await new CreateFinanceCashflowMasters20261216101000().up(qr);
    const sql = calls(query).join('\n');
    for (const t of [
      'finance_bank_accounts',
      'finance_cash_books',
      'finance_bank_account_balances',
      'finance_cash_book_balances',
      'finance_statement_files',
    ]) {
      expect(sql).toContain(`CREATE TABLE IF NOT EXISTS "${t}"`);
      expect(sql).toMatch(new RegExp(`INSERT INTO "${t}" SELECT \\*`));
    }
    expect(sql).toContain('ON CONFLICT ("id") DO NOTHING');
  });

  it('up() chép dữ liệu sau khi dựng đủ FK, trước khi trỏ lại FK của sao kê', async () => {
    const { query, qr } = runner();
    await new CreateFinanceCashflowMasters20261216101000().up(qr);
    const all = calls(query);
    const firstInsert = all.findIndex((s) => s.startsWith('INSERT INTO'));
    const repoint = all.findIndex((s) =>
      s.includes('REFERENCES "finance_bank_accounts"("id"),'),
    );
    const lastCreate = all.reduce(
      (acc, s, i) => (s.startsWith('CREATE TABLE') ? i : acc),
      -1,
    );
    expect(firstInsert).toBeGreaterThan(lastCreate);
    expect(repoint).toBeGreaterThan(firstInsert);
  });

  it('up() trỏ FK sao kê sang finance_* và liên kết hóa đơn bằng NOT VALID', async () => {
    const { query, qr } = runner();
    await new CreateFinanceCashflowMasters20261216101000().up(qr);
    const sql = calls(query).join('\n');
    expect(sql).toContain('REFERENCES "finance_cash_books"("id")');
    expect(sql).toMatch(/REFERENCES "finance_invoices"\("id"\) NOT VALID/);
  });

  it('down() trả FK về bảng V1 rồi xóa bảng con trước bảng cha', async () => {
    const { query, qr } = runner();
    await new CreateFinanceCashflowMasters20261216101000().down(qr);
    const all = calls(query);
    expect(all[0]).toContain('REFERENCES "erp_invoices"("id") NOT VALID');
    expect(all[1]).toContain('REFERENCES "erp_bank_accounts"("id") NOT VALID');
    const drops = all.filter((s) => s.startsWith('DROP TABLE'));
    expect(drops[0]).toContain('finance_statement_files');
    expect(drops[drops.length - 1]).toContain('finance_bank_accounts');
  });
});
