import { QueryRunner } from 'typeorm';
import { CreateCashflowVouchersManagement20261210101000 } from './20261210101000-create-cashflow-vouchers-management';

describe('CreateCashflowVouchersManagement20261210101000', () => {
  const makeRunner = () => {
    const query = jest.fn(() => Promise.resolve([]));
    return { runner: { query } as unknown as QueryRunner, query };
  };
  const sqlOf = (query: jest.Mock) =>
    query.mock.calls.map((c: unknown[]) => c[0] as string).join('\n');

  it('up() tạo bảng có cột lõi + cột NH/quỹ, khóa nguồn BANK/CASH và FK master', async () => {
    const { runner, query } = makeRunner();
    await new CreateCashflowVouchersManagement20261210101000().up(runner);
    const sql = sqlOf(query);

    expect(sql).toContain(
      'CREATE TABLE IF NOT EXISTS "cashflow_vouchers_management"',
    );
    for (const col of [
      '"branch_ids" uuid[] NOT NULL',
      '"voucher_code" varchar(50) NOT NULL',
      '"transacted_at" timestamptz NOT NULL',
      '"debit_amount" numeric(18,4)',
      '"credit_amount" numeric(18,4)',
      '"import_batch_id" varchar(50)',
    ]) {
      expect(sql).toContain(col);
    }
    expect(sql).toContain(`CHECK ("source_type" IN ('BANK', 'CASH'))`);
    expect(sql).toContain('REFERENCES "erp_bank_accounts"("id")');
    expect(sql).toContain('REFERENCES "erp_cash_books"("id")');
    expect(sql).toMatch(
      /UNIQUE INDEX IF NOT EXISTS "\w+" ON "cashflow_vouchers_management" \("voucher_code"\)/,
    );
    expect(sql).toContain('USING GIN ("branch_ids")');
  });

  it('up() backfill 1:1 cùng id, ngày theo giờ VN, mã BNK/CSH đánh số trong ngày', async () => {
    const { runner, query } = makeRunner();
    await new CreateCashflowVouchersManagement20261210101000().up(runner);
    const sql = sqlOf(query);

    expect(sql).toContain('FROM "erp_bank_transactions" s');
    expect(sql).toContain('ON CONFLICT ("id") DO NOTHING');
    expect(sql).toContain(
      `(s."trans_date" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Ho_Chi_Minh')::date`,
    );
    expect(sql).toContain(
      `CASE s."source_type" WHEN 'CASH' THEN 'CSH' ELSE 'BNK' END`,
    );
    expect(sql).toMatch(
      /ROW_NUMBER\(\) OVER \(\s*PARTITION BY s\."source_type"/,
    );
    expect(sql).toContain(
      `CASE WHEN s."credit_amount" > 0 THEN 'RECEIPT' ELSE 'PAYMENT' END`,
    );
    expect(sql).toContain(
      'ROUND(GREATEST(s."credit_amount", s."debit_amount"), 2)',
    );
    expect(sql).toContain('array_prepend(s."branch_id", s."branch_ids")');
  });

  it('up() nối phiếu garage rồi mới thêm FK ON DELETE SET NULL', async () => {
    const { runner, query } = makeRunner();
    await new CreateCashflowVouchersManagement20261210101000().up(runner);
    const sql = sqlOf(query);

    const link = sql.indexOf('SET "cashflow_management_id" = m."id"');
    const fk = sql.indexOf(
      'ADD CONSTRAINT "FK_cashflow_vouchers_garage_cashflow_management_id"',
    );
    expect(link).toBeGreaterThan(sql.indexOf('INSERT INTO'));
    expect(fk).toBeGreaterThan(link);
    expect(sql).toContain(
      'COALESCE(g."erp_bank_transaction_id", g."erp_cash_voucher_id")',
    );
    expect(sql.slice(fk)).toContain('ON DELETE SET NULL');
  });

  it('down() gỡ FK garage, xóa liên kết rồi drop bảng', async () => {
    const { runner, query } = makeRunner();
    await new CreateCashflowVouchersManagement20261210101000().down(runner);
    const sql = sqlOf(query);

    expect(sql.indexOf('DROP CONSTRAINT IF EXISTS')).toBeLessThan(
      sql.indexOf('DROP TABLE IF EXISTS "cashflow_vouchers_management"'),
    );
    expect(sql).toContain('SET "cashflow_management_id" = NULL');
  });
});
