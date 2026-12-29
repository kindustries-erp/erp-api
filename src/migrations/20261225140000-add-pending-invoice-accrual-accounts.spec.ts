import type { QueryRunner } from 'typeorm';
import { AddPendingInvoiceAccrualAccounts20261225140000 } from './20261225140000-add-pending-invoice-accrual-accounts';

describe('AddPendingInvoiceAccrualAccounts20261225140000', () => {
  const run = async (direction: 'up' | 'down') => {
    const query = jest.fn((sql: string) =>
      Promise.resolve(
        sql.includes('to_regclass')
          ? [{ legacy: 'erp_chart_of_accounts' }]
          : sql.includes('RETURNING')
            ? [{ id: 'a' }]
            : [],
      ),
    );
    await new AddPendingInvoiceAccrualAccounts20261225140000()[direction]({
      query,
    } as unknown as QueryRunner);
    return query.mock.calls as unknown as [string, unknown[]?][];
  };

  it('up() tạo tài khoản khi thiếu, bật tách 335/3387, soi sang V1 và thêm hai cột cấu hình', async () => {
    const calls = await run('up');
    const created = calls
      .filter(([sql]) => sql.includes('WHERE NOT EXISTS (SELECT 1 FROM'))
      .map(([, params]) => [params?.[0], params?.[2]]);
    expect(created).toEqual([
      ['335', null],
      ['338', null],
      ['3387', '338'],
    ]);
    const sql = calls.map(([text]) => text).join('\n');
    expect(sql).toContain('"is_split" = true');
    expect(sql).toContain('"is_postable" = false');
    expect(sql).toContain('INSERT INTO erp_chart_of_accounts');
    expect(sql).toContain('"purchase_accrual_account_id" uuid NULL');
    expect(sql).toContain('"sale_accrual_account_id" uuid NULL');
  });

  it('down() chỉ gỡ tài khoản do migration tạo và chưa có phát sinh', async () => {
    const calls = await run('down');
    const deletes = calls.filter(([sql]) => sql.includes('DELETE FROM "chart'));
    expect(deletes).toHaveLength(3);
    for (const [sql, params] of deletes) {
      expect(sql).toContain('"journal_entry_lines_finance"');
      expect(params).toEqual([
        'migration:AddPendingInvoiceAccrualAccounts20261225140000',
      ]);
    }
  });
});
