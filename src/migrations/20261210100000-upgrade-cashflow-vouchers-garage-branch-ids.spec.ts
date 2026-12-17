import { QueryRunner } from 'typeorm';
import { UpgradeCashflowVouchersGarageBranchIds20261210100000 } from './20261210100000-upgrade-cashflow-vouchers-garage-branch-ids';

describe('UpgradeCashflowVouchersGarageBranchIds20261210100000', () => {
  const makeRunner = () => {
    const query = jest.fn(() => Promise.resolve([]));
    return { runner: { query } as unknown as QueryRunner, query };
  };
  const sqlOf = (query: jest.Mock) =>
    query.mock.calls.map((c: unknown[]) => c[0] as string).join('\n');

  it('up() thêm 3 cột, backfill branch_ids từ branch_id rồi tạo index', async () => {
    const { runner, query } = makeRunner();
    await new UpgradeCashflowVouchersGarageBranchIds20261210100000().up(runner);
    const sql = sqlOf(query);

    expect(sql).toContain(
      `ADD COLUMN IF NOT EXISTS "branch_ids" uuid[] NOT NULL DEFAULT '{}'`,
    );
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS "partner_id" uuid');
    expect(sql).toContain(
      'ADD COLUMN IF NOT EXISTS "cashflow_management_id" uuid',
    );
    expect(sql).toContain('SET "branch_ids" = ARRAY["branch_id"]');
    expect(sql).toContain('cardinality("branch_ids") = 0');
    expect(sql).toContain('USING GIN ("branch_ids")');
    expect(sql).toContain('("cashflow_management_id")');
    expect(sql.indexOf('ADD COLUMN')).toBeLessThan(sql.indexOf('UPDATE'));
    expect(sql.indexOf('UPDATE')).toBeLessThan(sql.indexOf('CREATE INDEX'));
    expect(sql).toContain(
      'FOREIGN KEY ("partner_id") REFERENCES "erp_business_partners"("id") ON DELETE SET NULL',
    );
  });

  it('down() gỡ index trước rồi xóa 3 cột', async () => {
    const { runner, query } = makeRunner();
    await new UpgradeCashflowVouchersGarageBranchIds20261210100000().down(
      runner,
    );
    const sql = sqlOf(query);

    expect(sql).toContain(
      'DROP CONSTRAINT IF EXISTS "FK_cashflow_vouchers_garage_partner_id"',
    );
    expect(sql).toContain(
      'DROP INDEX IF EXISTS "IDX_cashflow_vouchers_garage_branch_ids"',
    );
    expect(sql).toContain('DROP COLUMN IF EXISTS "branch_ids"');
    expect(sql).toContain('DROP COLUMN IF EXISTS "partner_id"');
    expect(sql).toContain('DROP COLUMN IF EXISTS "cashflow_management_id"');
    expect(sql.indexOf('DROP INDEX')).toBeLessThan(sql.indexOf('DROP COLUMN'));
  });
});
