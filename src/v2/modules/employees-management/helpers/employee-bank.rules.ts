import { BadRequestException } from '@nestjs/common';

import { stripVietnamese } from '@/v2/core/engines/xlsx';

/** Số tài khoản: bỏ khoảng trắng, dấu chấm, gạch ngang người dùng hay gõ kèm */
export const normalizeBankAccountNumber = (value: string): string =>
  value.replace(/[\s.-]/g, '');

/** Số tài khoản hợp lệ: 4–30 ký tự chữ hoặc số (sau khi chuẩn hóa) */
export const BANK_ACCOUNT_NUMBER_PATTERN = /^[0-9A-Za-z]{4,30}$/;

/** Tên chủ tài khoản như ngân hàng hiển thị: viết HOA, không dấu, một khoảng trắng */
export const normalizeBankAccountName = (value: string): string =>
  stripVietnamese(value).toUpperCase().replace(/\s+/g, ' ').trim();

export interface EmployeeBankAccount {
  bankId?: string | null;
  bankAccountNumber?: string | null;
}

/**
 * Quy tắc tài khoản nhận lương (hàm thuần, kiểm trên giá trị SAU khi áp dụng thay đổi):
 * có số tài khoản thì phải chọn ngân hàng và ngược lại.
 */
export function assertEmployeeBankAccount(account: EmployeeBankAccount): void {
  const hasBank = Boolean(account.bankId);
  const hasNumber = Boolean(account.bankAccountNumber);
  if (hasNumber && !hasBank) {
    throw new BadRequestException('Có số tài khoản thì phải chọn ngân hàng');
  }
  if (hasBank && !hasNumber) {
    throw new BadRequestException(
      'Đã chọn ngân hàng thì phải nhập số tài khoản',
    );
  }
}
