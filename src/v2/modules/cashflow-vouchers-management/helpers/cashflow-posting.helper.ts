import { BadRequestException } from '@nestjs/common';

import type { BalancedJournalLine } from '@/common/utils/money-split.util';
import type { JournalEntryResponseDto } from '@/v2/modules/journal-entries-finance/dto/journal-entry-response.dto';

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
  /** `PENDING`: đã hạch toán, chờ duyệt ở nhật ký chung. */
  postingStatus: 'POSTED' | 'PENDING' | 'UNPOSTED';
  journalEntryId: string | null;
  journalEntryIds: string[];
  postingDate: string | null;
  description: string | null;
  lines: CashflowPostingLine[];
  totalDebit: number;
  totalCredit: number;
  isBalanced: boolean;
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

/** Bút toán còn sống của dòng tiền, gộp các dòng chia chi nhánh theo tài khoản để hiển thị. */
export function summarizePosting(
  entry: JournalEntryResponseDto | null,
  fallbackDescription: string | null,
): CashflowPosting {
  if (!entry) {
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
  const byKey = new Map<string, CashflowPostingLine>();
  for (const line of entry.lines ?? []) {
    const key = `${line.accountId}:${line.debit > 0 ? 'D' : 'C'}`;
    const item = byKey.get(key);
    if (item) {
      item.debit = round2(item.debit + line.debit);
      item.credit = round2(item.credit + line.credit);
      continue;
    }
    byKey.set(key, {
      id: line.id,
      accountId: line.accountId,
      accountCode: line.accountCode,
      accountName: line.accountName,
      debit: line.debit,
      credit: line.credit,
      description: line.description || entry.description || '',
    });
  }
  const lines = [...byKey.values()];
  const totalDebit = round2(lines.reduce((s, l) => s + l.debit, 0));
  const totalCredit = round2(lines.reduce((s, l) => s + l.credit, 0));
  return {
    postingStatus: entry.status === 'POSTED' ? 'POSTED' : 'PENDING',
    journalEntryId: entry.id,
    journalEntryIds: [entry.id],
    postingDate: entry.entryDate,
    description: entry.description || fallbackDescription,
    lines,
    totalDebit,
    totalCredit,
    isBalanced: Math.abs(totalDebit - totalCredit) < 0.01,
  };
}
