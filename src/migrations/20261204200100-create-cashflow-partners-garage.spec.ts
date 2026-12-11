import { QueryRunner } from 'typeorm';
import { CreateCashflowPartnersGarage20261204200100 } from './20261204200100-create-cashflow-partners-garage';

const row = (over: Record<string, unknown>) => ({
  partner_name: 'Nguyễn Văn A',
  payer_type: 'KH',
  voucher_type: 'PAYMENT',
  qr_bank_bin: null,
  qr_bank_code: null,
  qr_account_number: null,
  qr_account_name: null,
  last_used_at: new Date('2026-12-01T00:00:00Z'),
  use_count: 1,
  ...over,
});

describe('CreateCashflowPartnersGarage20261204200100', () => {
  const makeRunner = (rows: unknown[], hasTable = true) => {
    const query = jest.fn((sql: string, _params?: unknown[]) =>
      Promise.resolve(
        sql.includes('FROM "cashflow_vouchers_garage"') ? rows : [],
      ),
    );
    return {
      runner: {
        query,
        hasTable: jest.fn(() => Promise.resolve(hasTable)),
      } as unknown as QueryRunner,
      query,
    };
  };
  const sqlOf = (query: jest.Mock) =>
    query.mock.calls.map((c: unknown[]) => c[0] as string).join('\n');

  it('up() tạo bảng, khóa duy nhất (name_key, account_number) rồi chèn danh bạ không ghi đè', async () => {
    const { runner, query } = makeRunner([row({})]);
    await new CreateCashflowPartnersGarage20261204200100().up(runner);
    const sql = sqlOf(query);
    expect(sql).toContain(
      'CREATE TABLE IF NOT EXISTS "cashflow_partners_garage"',
    );
    expect(sql).toContain(
      '("name_key", "account_number") WHERE "is_deleted" = false',
    );
    expect(sql).toContain('DO NOTHING');
    expect(sql).not.toMatch(/UPDATE "cashflow_vouchers_garage"|DELETE/);
    const insert = query.mock.calls.find((c: unknown[]) =>
      (c[0] as string).startsWith('INSERT'),
    );
    expect(insert?.[1]).toEqual(
      expect.arrayContaining(['Nguyễn Văn A', 'nguyen van a', '']),
    );
  });

  it('up() không backfill khi chưa có bảng phiếu', async () => {
    const { runner, query } = makeRunner([], false);
    await new CreateCashflowPartnersGarage20261204200100().up(runner);
    expect(sqlOf(query)).not.toContain('INSERT');
  });

  it('down() xóa bảng', async () => {
    const { runner, query } = makeRunner([]);
    await new CreateCashflowPartnersGarage20261204200100().down(runner);
    expect(sqlOf(query)).toContain(
      'DROP TABLE IF EXISTS "cashflow_partners_garage"',
    );
  });
});
