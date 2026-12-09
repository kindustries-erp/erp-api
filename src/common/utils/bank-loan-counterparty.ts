/**
 * Sao kê của người cho vay vốn (không phải doanh thu): không gắn phiếu thu garage, không cấn trừ hóa đơn.
 * Nhận diện theo tên hoặc số tài khoản người chuyển, trong nội dung hoặc cột đối ứng của dòng sao kê.
 * Muốn thêm hoặc bớt người cho vay thì sửa danh sách này.
 */
import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

export const BANK_LOAN_COUNTERPARTIES: {
  names: readonly string[];
  accounts: readonly string[];
} = {
  names: ['NGUYEN NGOC HUY', 'HUYNH ANH KHOA'],
  accounts: ['1053426120', '1110077808', '19034821929019'],
};

export const BANK_LOAN_MESSAGE =
  'Sao kê này là khoản vay vốn (Nguyễn Ngọc Huy, Huỳnh Anh Khoa), không dùng để gắn phiếu thu hay cấn trừ hóa đơn.';

export interface BankLoanProbe {
  description?: string | null;
  correspondentName?: string | null;
  correspondentAccount?: string | null;
}

/** Hoa, bỏ dấu tiếng Việt, gộp khoảng trắng. */
const normalizeText = (v: string): string =>
  v
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/gi, 'd')
    .toUpperCase()
    .replace(/\s+/g, ' ');

export function isBankLoanCounterparty(tx: BankLoanProbe): boolean {
  const text = normalizeText(
    `${tx.description ?? ''} ${tx.correspondentName ?? ''} ${tx.correspondentAccount ?? ''}`,
  );
  const digits = text.replace(/[^0-9]/g, '');
  return (
    BANK_LOAN_COUNTERPARTIES.names.some((n) => text.includes(n)) ||
    BANK_LOAN_COUNTERPARTIES.accounts.some((a) => digits.includes(a))
  );
}

/** Ném lỗi nếu dòng sao kê là khoản vay vốn. Dòng không tồn tại thì bỏ qua (nơi gọi tự kiểm). */
export async function assertNotBankLoanTransaction(
  manager: EntityManager,
  bankTransactionId: string | null | undefined,
): Promise<void> {
  if (!bankTransactionId) return;
  const rows: Array<{
    description: string | null;
    correspondent_name: string | null;
    correspondent_account: string | null;
  }> = await manager.query(
    `SELECT description, correspondent_name, correspondent_account
       FROM erp_bank_transactions WHERE id = $1 LIMIT 1`,
    [bankTransactionId],
  );
  const row = rows[0];
  if (
    row &&
    isBankLoanCounterparty({
      description: row.description,
      correspondentName: row.correspondent_name,
      correspondentAccount: row.correspondent_account,
    })
  ) {
    throw new BadRequestException(BANK_LOAN_MESSAGE);
  }
}
