import { BadRequestException } from '@nestjs/common';
import { toMoney } from '@/v2/core/flows/debts';
import type { VoucherDebtLine } from './voucher-debt-lines.rules';

/** Một dòng cấn trừ: phiếu dịch vụ + số tiền. */
export interface CaseSplitInput {
  caseId: string;
  amount: number;
  /** Khoản nợ người dùng chọn; bỏ trống = tự chia. */
  debtLines?: VoucherDebtLine[] | null;
  /** Tiền khác của phiếu DV này, không trừ công nợ. */
  otherAmount?: number;
  otherNote?: string | null;
}

/** Tổng tiền các dòng (trừ nợ và tiền khác), làm tròn 2 chữ số. */
export const sumCaseSplits = (splits: CaseSplitInput[]): number =>
  toMoney(
    splits.reduce(
      (sum, s) => sum + toMoney(s.amount) + toMoney(s.otherAmount ?? 0),
      0,
    ),
  );

/**
 * Kiểm đầu vào chia phiếu: có `caseSplits` thì không gửi kèm `caseId` khác phiếu DV đầu;
 * tổng các dòng không vượt số tiền phiếu (phần dư để chưa cấn).
 */
export function assertCaseSplits(input: {
  amount: number | string;
  caseId?: string | null;
  splits: CaseSplitInput[];
}): void {
  if (input.splits.length === 0) return;
  if (input.caseId && input.caseId !== input.splits[0].caseId) {
    throw new BadRequestException(
      'Đã chọn nhiều phiếu dịch vụ thì không gửi caseId riêng',
    );
  }
  if (input.splits.some((s) => sumCaseSplits([s]) <= 0))
    throw new BadRequestException('Có phiếu dịch vụ chưa nhập số tiền');
  const total = sumCaseSplits(input.splits);
  const amount = toMoney(input.amount);
  if (total > amount) {
    throw new BadRequestException(
      `Tổng cấn trừ ${total} vượt số tiền phiếu ${amount}`,
    );
  }
}
