import type { QueryRunner } from 'typeorm';

import { AddFinanceReconciliationWebDraft20270101200000 } from './20270101200000-add-finance-reconciliation-web-draft';

describe('AddFinanceReconciliationWebDraft20270101200000', () => {
  const run = async (direction: 'up' | 'down') => {
    const query = jest.fn(() => Promise.resolve([]));
    await new AddFinanceReconciliationWebDraft20270101200000()[direction]({
      query,
    } as unknown as QueryRunner);
    return query.mock.calls.map((c: unknown[]) => c[0] as string).join('\n');
  };

  it('up() chỉ thêm cột, lô cũ mặc định là FILE, chạy lại được', async () => {
    const sql = await run('up');
    expect(sql).toContain(
      `ADD COLUMN IF NOT EXISTS "channel" varchar(10) NOT NULL DEFAULT 'FILE'`,
    );
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS "draft" jsonb');
    expect(sql).toContain('"draft_version" integer NOT NULL DEFAULT 0');
    expect(sql).not.toMatch(/DROP|DELETE|UPDATE/);
  });

  it('down() bỏ index và đúng bốn cột đã thêm', async () => {
    const sql = await run('down');
    expect(sql).toContain('DROP INDEX IF EXISTS');
    expect(sql.match(/DROP COLUMN IF EXISTS/g)).toHaveLength(4);
  });
});
