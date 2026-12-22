import { QueryRunner } from 'typeorm';

import { JournalEntryStockIssueSource20261220121000 } from './20261220121000-journal-entry-stock-issue-source';

describe('JournalEntryStockIssueSource20261220121000', () => {
  const run = async (direction: 'up' | 'down') => {
    const query = jest.fn((_sql: string) => Promise.resolve([]));
    await new JournalEntryStockIssueSource20261220121000()[direction]({
      query,
    } as unknown as QueryRunner);
    return query.mock.calls.map(([sql]) => sql);
  };

  it('up() thay ràng buộc source_type, giữ bốn nguồn cũ và thêm STOCK_ISSUE', async () => {
    const [drop, add] = await run('up');
    expect(drop).toContain(
      'DROP CONSTRAINT IF EXISTS "CHK_journal_entries_finance_source_type"',
    );
    expect(add).toContain(
      `CHECK ("source_type" IN ('INVOICE', 'BANK', 'CASH', 'MANUAL', 'STOCK_ISSUE'))`,
    );
    expect(add).not.toContain('NOT VALID');
  });

  it('down() dựng lại ràng buộc cũ mà không xóa bút toán kho đã có', async () => {
    const sql = await run('down');
    expect(sql[0]).toContain('DROP CONSTRAINT IF EXISTS');
    expect(sql[1]).toContain(
      `CHECK ("source_type" IN ('INVOICE', 'BANK', 'CASH', 'MANUAL')) NOT VALID`,
    );
    expect(sql.join('\n')).not.toMatch(/\bDELETE\b|\bUPDATE\b/);
  });

  it('chỉ đụng bảng nhật ký', async () => {
    const all = [...(await run('up')), ...(await run('down'))];
    for (const sql of all)
      expect(sql).toContain('ALTER TABLE "journal_entries_finance"');
  });
});
