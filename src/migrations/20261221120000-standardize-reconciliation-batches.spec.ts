import { QueryRunner } from 'typeorm';

import { StandardizeReconciliationBatches20261221120000 } from './20261221120000-standardize-reconciliation-batches';

describe('StandardizeReconciliationBatches20261221120000', () => {
  const run = async (direction: 'up' | 'down') => {
    const query = jest.fn(() => Promise.resolve([]));
    await new StandardizeReconciliationBatches20261221120000()[direction]({
      query,
    } as unknown as QueryRunner);
    return query.mock.calls.map((c: unknown[]) => c[0] as string);
  };

  it('up() đổi tên bảng sao kê, ràng buộc và index trước khi thêm cột', async () => {
    const sql = await run('up');
    expect(sql[0]).toContain(
      'ALTER TABLE IF EXISTS "finance_reconciliation_batches" RENAME TO "reconciliation_batches_finance"',
    );
    const joined = sql.join('\n');
    expect(joined).toContain(
      'RENAME CONSTRAINT "PK_finance_reconciliation_batches" TO "PK_reconciliation_batches_finance"',
    );
    expect(joined).toContain(
      'RENAME CONSTRAINT "FK_finance_reconciliation_batches_parent" TO "FK_reconciliation_batches_finance_parent"',
    );
    expect(joined).toContain(
      'ALTER INDEX IF EXISTS "IDX_finance_reconciliation_batches_created" RENAME TO "IDX_reconciliation_batches_finance_created"',
    );
  });

  it('up() thêm và tính lại cột đếm cho cả hai bảng, thêm index GIN case_ids', async () => {
    const joined = (await run('up')).join('\n');
    for (const table of [
      'reconciliation_batches_finance',
      'reconciliation_batches_garage',
    ]) {
      expect(joined).toContain(`ALTER TABLE "${table}"`);
      expect(joined).toContain(`UPDATE "${table}" SET`);
    }
    expect(joined).toContain('"applied_count" integer NOT NULL DEFAULT 0');
    expect(joined).toContain("(e->>'applied')::boolean IS TRUE");
    expect(joined).toContain('USING gin ("case_ids")');
  });

  it('down() làm ngược lại và trả bảng về tên cũ ở bước cuối', async () => {
    const sql = await run('down');
    expect(sql[0]).toContain(
      'DROP INDEX IF EXISTS "IDX_reconciliation_batches_garage_case_ids"',
    );
    expect(sql.join('\n')).toContain('DROP COLUMN IF EXISTS "change_count"');
    expect(sql[sql.length - 1]).toContain(
      'RENAME TO "finance_reconciliation_batches"',
    );
  });
});
