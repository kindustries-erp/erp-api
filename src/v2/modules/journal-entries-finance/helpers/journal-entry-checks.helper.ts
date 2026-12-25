import { BadRequestException } from '@nestjs/common';
import { EntityManager, In, Like } from 'typeorm';
import {
  isBalanced,
  mixesBooks,
  type PostingLine,
  type PostingWarningCode,
} from '@/v2/core/flows/posting';
import { ChartOfAccount } from '@/v2/modules/chart-of-accounts-management/entities/chart-of-account.entity';
import type { JournalDimensionLookupService } from '../services/journal-dimension-lookup.service';
import { entryNoPrefix } from './journal-entry.helper';

export interface ManualLineInput {
  accountId: string;
  debit: number;
  credit: number;
  description?: string;
  branchId?: string | null;
  invoiceFlag?: number | null;
}

export const SINGLE_BOOK_MESSAGE =
  'Mỗi bút toán chỉ thuộc một sổ: dòng có hóa đơn và dòng không hóa đơn phải nằm ở hai bút toán riêng.';

/** Bút toán nhập hoặc sửa tay: mọi dòng đã rõ cờ hóa đơn phải cùng một sổ (và đúng sổ của bút toán nếu có). */
export function assertSingleBook(
  lines: readonly PostingLine[],
  book: number | null = null,
): void {
  const wrong =
    book !== null &&
    lines.some((l) => l.invoiceFlag != null && l.invoiceFlag !== book);
  if (mixesBooks(lines) || wrong) {
    throw new BadRequestException(SINGLE_BOOK_MESSAGE);
  }
}

export async function assertActiveAccounts(
  manager: EntityManager,
  accountIds: string[],
): Promise<void> {
  const ids = [...new Set(accountIds)];
  const found = await manager.getRepository(ChartOfAccount).count({
    where: { id: In(ids), isDeleted: false, isActive: true },
  });
  if (found !== ids.length) {
    throw new BadRequestException(
      'Có tài khoản không tồn tại, đã xóa hoặc đã ngừng dùng.',
    );
  }
}

/** Chuẩn hóa dòng nhập tay: chọn tài khoản con, kiểm một vế mỗi dòng, cân Nợ Có, tài khoản còn dùng. */
export async function cleanManualLines(
  manager: EntityManager,
  dimensions: JournalDimensionLookupService,
  input: ManualLineInput[],
): Promise<PostingLine[]> {
  const raw: PostingLine[] = input.map((l) => ({
    accountId: l.accountId,
    debit: Number(l.debit) || 0,
    credit: Number(l.credit) || 0,
    description: (l.description ?? '').trim(),
    branchId: l.branchId ?? null,
    invoiceFlag: l.invoiceFlag ?? null,
  }));
  const lines = await dimensions.alignManual(manager, raw);
  if (lines.some((l) => l.debit > 0 === l.credit > 0)) {
    throw new BadRequestException(
      'Mỗi dòng phải có đúng một vế Nợ hoặc Có lớn hơn 0.',
    );
  }
  if (!isBalanced(lines)) {
    throw new BadRequestException('Tổng Nợ phải bằng Tổng Có.');
  }
  await assertActiveAccounts(
    manager,
    lines.map((l) => l.accountId),
  );
  return lines;
}

export async function remainingWarnings(
  manager: EntityManager,
  lines: PostingLine[],
): Promise<PostingWarningCode[]> {
  const temp = await manager.getRepository(ChartOfAccount).count({
    where: {
      id: In(lines.map((l) => l.accountId)),
      accountCode: Like('T0%'),
    },
  });
  return temp > 0 ? ['TEMP_ACCOUNT'] : [];
}

/** `NKC-yyyymmdd-NNNN`. Khóa theo ngày để hai lượt duyệt không lấy cùng số. */
export async function nextEntryNo(
  manager: EntityManager,
  entryDate: string,
): Promise<string> {
  const prefix = entryNoPrefix(entryDate);
  await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [prefix]);
  const [{ last }] = (await manager.query(
    `SELECT coalesce(max(substring("entry_no" from '[0-9]+$')::int), 0) AS "last"
       FROM "journal_entries_finance" WHERE "entry_no" LIKE $1`,
    [`${prefix}-%`],
  )) as { last: number }[];
  return `${prefix}-${String(Number(last) + 1).padStart(4, '0')}`;
}

export function assertPending(status: string): void {
  if (status !== 'PENDING') {
    throw new BadRequestException('Bút toán không ở trạng thái chờ duyệt.');
  }
}
