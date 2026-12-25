import type { QueryRunner } from 'typeorm';
import { AddJournalEntryBook20261225090000 } from './20261225090000-add-journal-entry-book';

describe('AddJournalEntryBook20261225090000', () => {
  const run = async (direction: 'up' | 'down') => {
    const query = jest.fn(() => Promise.resolve([]));
    await new AddJournalEntryBook20261225090000()[direction]({
      query,
    } as unknown as QueryRunner);
    return query.mock.calls.map((c: unknown[]) => c[0] as string);
  };

  it('up() thêm cột sổ, điền cờ cho bút toán một sổ và tách chỉ mục theo sổ', async () => {
    const sql = (await run('up')).join('\n');
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS "invoice_flag" smallint');
    expect(sql).toContain('MIN(l."invoice_flag") = MAX(l."invoice_flag")');
    expect(sql).toContain('COUNT(*) = COUNT(l."invoice_flag")');
    expect(sql).toContain('"UQ_journal_entries_finance_live_book"');
    expect(sql).toMatch(/live_source"[\s\S]*"invoice_flag" IS NULL/);
    expect(sql).not.toMatch(/DELETE FROM|INSERT INTO/);
  });

  it('down() dựng lại chỉ mục cũ rồi mới bỏ cột', async () => {
    const calls = await run('down');
    expect(calls[calls.length - 1]).toContain(
      'DROP COLUMN IF EXISTS "invoice_flag"',
    );
    expect(calls.join('\n')).toContain(
      'DROP INDEX IF EXISTS "UQ_journal_entries_finance_live_book"',
    );
  });
});
