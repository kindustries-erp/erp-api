import { QueryRunner } from 'typeorm';
import { AddQrFieldsCashflowVouchersGarage20261204200000 } from './20261204200000-add-qr-fields-cashflow-vouchers-garage';

describe('AddQrFieldsCashflowVouchersGarage20261204200000', () => {
  const makeRunner = (legacyExists: boolean) => {
    const query = jest.fn((sql: string) =>
      Promise.resolve(
        sql.includes('to_regclass') ? [{ exists: legacyExists }] : [],
      ),
    );
    return { runner: { query } as unknown as QueryRunner, query };
  };
  const sqlOf = (query: jest.Mock) =>
    query.mock.calls.map((c: unknown[]) => c[0] as string).join('\n');

  it('up() thêm 6 cột qr_* cùng kiểu V1 rồi chép QR từ V1 theo id, chỉ khi V2 chưa có', async () => {
    const { runner, query } = makeRunner(true);
    await new AddQrFieldsCashflowVouchersGarage20261204200000().up(runner);
    const sql = sqlOf(query);
    expect(sql).toContain('"qr_company_account_id" uuid NULL');
    expect(sql).toContain('"qr_bank_bin" character varying(10) NULL');
    expect(sql).toContain('"qr_bank_code" character varying(50) NULL');
    expect(sql).toContain('"qr_account_number" character varying(50) NULL');
    expect(sql).toContain('"qr_account_name" character varying(255) NULL');
    expect(sql).toContain('"qr_transfer_content" character varying(255) NULL');
    expect(sql).toContain('FROM "kgara_cashflow_vouchers" l');
    expect(sql).toContain('l."id" = v."id"');
    expect(sql).toContain('v."qr_account_number" IS NULL');
    expect(sql).not.toMatch(/UPDATE "kgara_cashflow_vouchers"|DELETE/);
  });

  it('up() bỏ qua bước chép khi không có bảng V1', async () => {
    const { runner, query } = makeRunner(false);
    await new AddQrFieldsCashflowVouchersGarage20261204200000().up(runner);
    expect(sqlOf(query)).not.toContain('UPDATE');
  });

  it('down() xóa đủ 6 cột', async () => {
    const { runner, query } = makeRunner(true);
    await new AddQrFieldsCashflowVouchersGarage20261204200000().down(runner);
    const sql = sqlOf(query);
    for (const col of [
      'qr_company_account_id',
      'qr_bank_bin',
      'qr_bank_code',
      'qr_account_number',
      'qr_account_name',
      'qr_transfer_content',
    ]) {
      expect(sql).toContain(`DROP COLUMN IF EXISTS "${col}"`);
    }
  });
});
