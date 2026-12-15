import { QueryRunner } from 'typeorm';

import { DropGarageVoucherV1LinkColumns20261215101000 } from './20261215101000-drop-garage-voucher-v1-link-columns';

describe('DropGarageVoucherV1LinkColumns20261215101000', () => {
  const run = async (left: number) => {
    const query = jest.fn((sql: string, ..._args: unknown[]) =>
      Promise.resolve(sql.includes('count(*)') ? [{ n: left }] : []),
    );
    const promise = new DropGarageVoucherV1LinkColumns20261215101000().up({
      query,
    } as unknown as QueryRunner);
    return { query, promise };
  };
  const sqls = (query: jest.Mock) =>
    query.mock.calls.map((c: unknown[]) => c[0] as string);

  it('up() backfill rồi gỡ hai cột khi không còn phiếu mất liên kết', async () => {
    const { query, promise } = await run(0);
    await promise;
    const all = sqls(query);
    expect(all[0]).toContain('SET "cashflow_management_id"');
    expect(all[0]).toContain(
      'EXISTS (SELECT 1 FROM "cashflow_vouchers_management"',
    );
    expect(all.join('\n')).toContain(
      'DROP COLUMN IF EXISTS "erp_bank_transaction_id"',
    );
    expect(all.join('\n')).toContain(
      'DROP COLUMN IF EXISTS "erp_cash_voucher_id"',
    );
  });

  it('up() dừng và không gỡ cột khi còn phiếu gắn id V1 mà không có dòng tiền V2', async () => {
    const { query, promise } = await run(3);
    await expect(promise).rejects.toThrow('Còn 3 phiếu garage');
    expect(sqls(query).join('\n')).not.toContain('DROP COLUMN');
  });

  it('down() thêm lại hai cột và nạp từ cashflow_management_id theo loại nguồn', async () => {
    const query = jest.fn((..._args: unknown[]) => Promise.resolve([]));
    await new DropGarageVoucherV1LinkColumns20261215101000().down({
      query,
    } as unknown as QueryRunner);
    const all = query.mock.calls.map((c) => c[0] as string).join('\n');
    expect(all).toContain('ADD COLUMN IF NOT EXISTS "erp_bank_transaction_id"');
    expect(all).toContain('m."source_type" = \'CASH\'');
  });
});
