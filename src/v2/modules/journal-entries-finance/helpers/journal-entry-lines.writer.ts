import type { EntityManager } from 'typeorm';

import type { PostingLine } from '@/v2/core/flows/posting';

import { JournalEntryLineEntity } from '../entities/journal-entry-line.entity';

/**
 * Dòng công nợ (tài khoản 131, 331 và tài khoản chi tiết của chúng) nhận đối tượng của bút toán,
 * trừ dòng đã mang đối tượng riêng (hóa đơn bù phiếu nhập của nhà cung cấp khác).
 * Chạy sau mỗi lần ghi lại dòng nên sửa tay hay dựng lại từ chứng từ đều giữ đối tượng.
 */
export const ENTRY_PARTNER_LINES_SQL = `
  UPDATE journal_entry_lines_finance l
     SET partner_id = e.partner_id
    FROM journal_entries_finance e, chart_of_accounts_management a
   WHERE l.entry_id = $1 AND e.id = l.entry_id AND a.id = l.account_id
     AND e.partner_id IS NOT NULL AND l.partner_id IS NULL
     AND (a.account_code LIKE '131%' OR a.account_code LIKE '331%')`;

/** Ghi lại toàn bộ dòng của một bút toán, rồi gắn đối tượng cho dòng công nợ. */
export async function writeJournalEntryLines(
  manager: EntityManager,
  entryId: string,
  lines: PostingLine[],
): Promise<void> {
  const repo = manager.getRepository(JournalEntryLineEntity);
  await repo.delete({ entryId });
  if (!lines.length) return;
  await repo.insert(
    lines.map((l, sort) => ({
      entryId,
      accountId: l.accountId,
      branchId: l.branchId ?? null,
      invoiceFlag: l.invoiceFlag ?? null,
      debit: l.debit.toFixed(2),
      credit: l.credit.toFixed(2),
      description: l.description,
      partnerId: l.partnerId ?? null,
      sort,
    })),
  );
  await manager.query(ENTRY_PARTNER_LINES_SQL, [entryId]);
}
