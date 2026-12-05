import { QueryRunner } from 'typeorm';
import { CreateCashflowVoucherCaseSplitsGarage20261205090000 } from './20261205090000-create-cashflow-voucher-case-splits-garage';

describe('CreateCashflowVoucherCaseSplitsGarage20261205090000', () => {
  const makeRunner = () => {
    const query = jest.fn(() => Promise.resolve([]));
    return { runner: { query } as unknown as QueryRunner, query };
  };
  const sqlOf = (query: jest.Mock) =>
    query.mock.calls.map((c: unknown[]) => c[0] as string).join('\n');

  it('up() tạo bảng có FK phiếu, kiểm amount > 0, khóa duy nhất (voucher, case) khi chưa xóa', async () => {
    const { runner, query } = makeRunner();
    await new CreateCashflowVoucherCaseSplitsGarage20261205090000().up(runner);
    const sql = sqlOf(query);
    expect(sql).toContain(
      'CREATE TABLE IF NOT EXISTS "cashflow_voucher_case_splits_garage"',
    );
    expect(sql).toContain('REFERENCES "cashflow_vouchers_garage"("id")');
    expect(sql).toContain('CHECK ("amount" > 0)');
    expect(sql).toContain(
      '("voucher_id", "case_id") WHERE "is_deleted" = false',
    );
    expect(sql).toContain('("case_id")');
    expect(sql).not.toMatch(/INSERT|UPDATE "cashflow_vouchers_garage"/);
  });

  it('down() xóa bảng', async () => {
    const { runner, query } = makeRunner();
    await new CreateCashflowVoucherCaseSplitsGarage20261205090000().down(
      runner,
    );
    expect(sqlOf(query)).toContain(
      'DROP TABLE IF EXISTS "cashflow_voucher_case_splits_garage"',
    );
  });
});
