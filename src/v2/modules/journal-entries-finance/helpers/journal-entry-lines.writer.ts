import type { EntityManager } from 'typeorm';

import type { PostingLine } from '@/v2/core/flows/posting';

import { JournalEntryLineEntity } from '../entities/journal-entry-line.entity';

/**
 * Dòng công nợ (131, 331) và dòng treo chờ hóa đơn (335, 3387, tài khoản treo chọn ở hồ sơ công ty), gồm cả
 * tài khoản chi tiết của chúng, nhận đối tượng của bút toán,
 * trừ dòng đã mang đối tượng riêng (hóa đơn bù phiếu nhập của nhà cung cấp khác).
 * Chạy sau mỗi lần ghi lại dòng nên sửa tay hay dựng lại từ chứng từ đều giữ đối tượng.
 */
export const ENTRY_PARTNER_LINES_SQL = `
  UPDATE journal_entry_lines_finance l
     SET partner_id = e.partner_id
    FROM journal_entries_finance e, chart_of_accounts_management a
   WHERE l.entry_id = $1 AND e.id = l.entry_id AND a.id = l.account_id
     AND e.partner_id IS NOT NULL AND l.partner_id IS NULL
     AND (a.account_code LIKE '131%' OR a.account_code LIKE '331%'
          OR a.account_code LIKE '335%' OR a.account_code LIKE '3387%'
          OR EXISTS (SELECT 1 FROM company_profile_management p
                      WHERE p.is_deleted = false
                        AND coalesce(a.base_account_id, a.id)
                            IN (p.purchase_accrual_account_id, p.sale_accrual_account_id)))`;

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

/** Dòng đã lưu → dòng của lõi. Chỉ giữ đối tượng riêng; dòng theo đối tượng bút toán thì bước ghi tự gắn lại. */
const toPostingLine = (
  row: JournalEntryLineEntity,
  entryPartnerId: string | null,
): PostingLine => ({
  accountId: row.accountId,
  debit: Number(row.debit),
  credit: Number(row.credit),
  description: row.description ?? '',
  branchId: row.branchId,
  invoiceFlag: row.invoiceFlag ?? null,
  ...(row.partnerId && row.partnerId !== entryPartnerId
    ? { partnerId: row.partnerId }
    : {}),
});

export async function readJournalEntryLines(
  manager: EntityManager,
  entryId: string,
  entryPartnerId: string | null = null,
): Promise<PostingLine[]> {
  const rows = await manager.getRepository(JournalEntryLineEntity).find({
    where: { entryId },
    order: { sort: 'ASC' },
  });
  return rows.map((row) => toPostingLine(row, entryPartnerId));
}
