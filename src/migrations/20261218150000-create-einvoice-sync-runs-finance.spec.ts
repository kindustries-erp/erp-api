import { QueryRunner } from 'typeorm';
import { CreateEinvoiceSyncRunsFinance20261218150000 } from './20261218150000-create-einvoice-sync-runs-finance';

describe('CreateEinvoiceSyncRunsFinance20261218150000', () => {
  const run = async (direction: 'up' | 'down') => {
    const query = jest.fn(() => Promise.resolve([]));
    await new CreateEinvoiceSyncRunsFinance20261218150000()[direction]({
      query,
    } as unknown as QueryRunner);
    return query.mock.calls.map((c: unknown[]) => c[0] as string);
  };

  it('up() tạo bảng lượt và bảng log, khóa (run_id, seq), xóa log theo lượt', async () => {
    const sql = (await run('up')).join('\n');
    expect(sql).toContain(
      'CREATE TABLE IF NOT EXISTS "einvoice_sync_runs_finance"',
    );
    expect(sql).toContain(
      'CREATE TABLE IF NOT EXISTS "einvoice_sync_run_lines_finance"',
    );
    expect(sql).toContain('UNIQUE ("run_id", "seq")');
    expect(sql).toContain('ON DELETE CASCADE');
    expect(sql).toContain('IDX_einvoice_sync_runs_finance_status');
  });

  it('down() xóa bảng log trước bảng lượt', async () => {
    const stmts = await run('down');
    expect(stmts[0]).toContain(
      'DROP TABLE IF EXISTS "einvoice_sync_run_lines_finance"',
    );
    expect(stmts[1]).toContain(
      'DROP TABLE IF EXISTS "einvoice_sync_runs_finance"',
    );
  });
});
