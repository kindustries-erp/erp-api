import type { QueryRunner } from 'typeorm';
import { AddJournalEntryPartner20261224141000 } from './20261224141000-add-journal-entry-partner';

describe('AddJournalEntryPartner20261224141000', () => {
  const run = async (direction: 'up' | 'down') => {
    const query = jest.fn(() => Promise.resolve([]));
    await new AddJournalEntryPartner20261224141000()[direction]({
      query,
    } as unknown as QueryRunner);
    return query.mock.calls.map((c: unknown[]) => c[0] as string).join('\n');
  };

  it('up() chỉ thêm cột và index, không ghi dữ liệu', async () => {
    const sql = await run('up');
    expect(sql).toContain(
      'ALTER TABLE "journal_entries_finance" ADD COLUMN IF NOT EXISTS "partner_id" uuid',
    );
    expect(sql).not.toMatch(/UPDATE |INSERT INTO|DELETE FROM/);
  });

  it('down() bỏ index rồi bỏ cột', async () => {
    const sql = await run('down');
    expect(sql).toContain('DROP COLUMN IF EXISTS "partner_id"');
  });
});
