import { BadRequestException } from '@nestjs/common';

import type { BalancedJournalLine } from '@/common/utils/money-split.util';

import type { CashflowPostingLineDto } from '../dto/cashflow-posting.dto';

export interface CashflowPostingLine {
  id: string;
  accountId: string;
  accountCode: string | null;
  accountName: string | null;
  debit: number;
  credit: number;
  description: string;
}

export interface CashflowPosting {
  postingStatus: 'POSTED' | 'UNPOSTED';
  /** Chỉ có khi đúng một bút toán; nhiều chi nhánh sẽ có nhiều bút toán. */
  journalEntryId: string | null;
  journalEntryIds: string[];
  postingDate: string | null;
  description: string | null;
  lines: CashflowPostingLine[];
  totalDebit: number;
  totalCredit: number;
  isBalanced: boolean;
}

/** Dạng tối thiểu của bút toán mà helper cần (từ `AccountingCoreService.getJournalEntriesBySource`). */
export interface PostingEntryLike {
  id: string;
  date?: Date | string | null;
  description?: string | null;
  lines?: {
    id: string;
    accountId: string;
    debit: number | string;
    credit: number | string;
    description?: string | null;
    account?: {
      accountCode?: string | null;
      accountName?: string | null;
    } | null;
  }[];
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Kiểm dòng hạch toán tay (như V1): có tài khoản, không âm, mỗi dòng đúng một vế, tổng Nợ = tổng Có. */
export function cleanPostingLines(
  lines: CashflowPostingLineDto[],
): BalancedJournalLine[] {
  if (!lines?.length) {
    throw new BadRequestException('Vui lòng nhập ít nhất 1 dòng hạch toán.');
  }
  const out = lines.map((l) => ({
    accountId: l.accountId,
    debit: round2(Number(l.debit || 0)),
    credit: round2(Number(l.credit || 0)),
    description: (l.description || '').trim(),
  }));
  for (const l of out) {
    if (!l.accountId)
      throw new BadRequestException('Thiếu tài khoản hạch toán.');
    if (l.debit < 0 || l.credit < 0) {
      throw new BadRequestException('Giá trị Nợ/Có không hợp lệ.');
    }
    if (l.debit > 0 === l.credit > 0) {
      throw new BadRequestException(
        'Mỗi dòng hạch toán có đúng một vế Nợ hoặc Có lớn hơn 0.',
      );
    }
  }
  const debit = out.reduce((s, l) => s + l.debit, 0);
  const credit = out.reduce((s, l) => s + l.credit, 0);
  if (Math.abs(debit - credit) >= 0.01) {
    throw new BadRequestException(
      'Hạch toán không cân bằng: Tổng Nợ phải bằng Tổng Có.',
    );
  }
  return out;
}

/** Gộp các bút toán (mỗi chi nhánh một bút toán) thành một bảng theo tài khoản để hiển thị. */
export function summarizePosting(
  entries: PostingEntryLike[],
  fallbackDescription: string | null,
): CashflowPosting {
  if (!entries.length) {
    return {
      postingStatus: 'UNPOSTED',
      journalEntryId: null,
      journalEntryIds: [],
      postingDate: null,
      description: fallbackDescription,
      lines: [],
      totalDebit: 0,
      totalCredit: 0,
      isBalanced: true,
    };
  }
  const byAccount = new Map<string, CashflowPostingLine>();
  for (const entry of entries) {
    for (const line of entry.lines ?? []) {
      const key = line.accountId || line.id;
      const item =
        byAccount.get(key) ??
        byAccount
          .set(key, {
            id: line.id,
            accountId: line.accountId,
            accountCode: line.account?.accountCode ?? null,
            accountName: line.account?.accountName ?? null,
            debit: 0,
            credit: 0,
            description: line.description || entry.description || '',
          })
          .get(key)!;
      item.debit = round2(item.debit + Number(line.debit || 0));
      item.credit = round2(item.credit + Number(line.credit || 0));
    }
  }
  const lines = [...byAccount.values()];
  const totalDebit = round2(lines.reduce((s, l) => s + l.debit, 0));
  const totalCredit = round2(lines.reduce((s, l) => s + l.credit, 0));
  const latest = entries[0];
  return {
    postingStatus: 'POSTED',
    journalEntryId: entries.length === 1 ? latest.id : null,
    journalEntryIds: entries.map((e) => e.id),
    postingDate: latest.date
      ? new Date(latest.date).toISOString().slice(0, 10)
      : null,
    description: latest.description || fallbackDescription,
    lines,
    totalDebit,
    totalCredit,
    isBalanced: Math.abs(totalDebit - totalCredit) < 0.01,
  };
}
