import type { EntityManager } from 'typeorm';

import type { PostingLine } from '@/v2/core/flows/posting';

import {
  ENTRY_PARTNER_LINES_SQL,
  writeJournalEntryLines,
} from './journal-entry-lines.writer';

describe('writeJournalEntryLines', () => {
  const setup = () => {
    const repo = { delete: jest.fn(), insert: jest.fn() };
    const query = jest.fn();
    const manager = {
      getRepository: () => repo,
      query,
    } as unknown as EntityManager;
    return { repo, query, manager };
  };
  const line = {
    accountId: 'a131',
    branchId: 'b1',
    invoiceFlag: 0,
    debit: 100,
    credit: 0,
    description: 'Phải thu',
  } as PostingLine;

  it('xóa dòng cũ, ghi dòng mới theo thứ tự rồi gắn đối tượng cho dòng công nợ', async () => {
    const { repo, query, manager } = setup();
    await writeJournalEntryLines(manager, 'e1', [line]);
    expect(repo.delete).toHaveBeenCalledWith({ entryId: 'e1' });
    expect(repo.insert).toHaveBeenCalledWith([
      expect.objectContaining({
        entryId: 'e1',
        accountId: 'a131',
        invoiceFlag: 0,
        debit: '100.00',
        credit: '0.00',
        sort: 0,
      }),
    ]);
    expect(query).toHaveBeenCalledWith(ENTRY_PARTNER_LINES_SQL, ['e1']);
  });

  it('dòng mang đối tượng riêng được ghi kèm, dòng còn lại để trống cho bước gắn theo bút toán', async () => {
    const { repo, manager } = setup();
    await writeJournalEntryLines(manager, 'e1', [
      { ...line, partnerId: 'ncc-b' },
      line,
    ]);
    const rows = repo.insert.mock.calls[0][0] as { partnerId: string | null }[];
    expect(rows.map((r) => r.partnerId)).toEqual(['ncc-b', null]);
    expect(ENTRY_PARTNER_LINES_SQL).toContain('l.partner_id IS NULL');
  });

  it('không có dòng thì chỉ xóa', async () => {
    const { repo, query, manager } = setup();
    await writeJournalEntryLines(manager, 'e1', []);
    expect(repo.delete).toHaveBeenCalled();
    expect(repo.insert).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
  });

  it('chỉ gắn đối tượng cho 131, 331 và tài khoản treo của đúng bút toán', () => {
    expect(ENTRY_PARTNER_LINES_SQL).toContain('l.entry_id = $1');
    expect(ENTRY_PARTNER_LINES_SQL).toContain("LIKE '131%'");
    expect(ENTRY_PARTNER_LINES_SQL).toContain("LIKE '331%'");
    expect(ENTRY_PARTNER_LINES_SQL).toContain("LIKE '335%'");
    expect(ENTRY_PARTNER_LINES_SQL).toContain("LIKE '3387%'");
    expect(ENTRY_PARTNER_LINES_SQL).toContain('p.sale_accrual_account_id');
    expect(ENTRY_PARTNER_LINES_SQL).toContain('e.partner_id IS NOT NULL');
  });
});
