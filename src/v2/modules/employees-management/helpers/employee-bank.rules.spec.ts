import { BadRequestException } from '@nestjs/common';
import {
  assertEmployeeBankAccount,
  BANK_ACCOUNT_NUMBER_PATTERN,
  normalizeBankAccountName,
  normalizeBankAccountNumber,
} from './employee-bank.rules';

describe('employee-bank.rules', () => {
  it('chuẩn hóa số và tên chủ tài khoản', () => {
    expect(normalizeBankAccountNumber(' 0071 000.123-456 ')).toBe(
      '0071000123456',
    );
    expect(normalizeBankAccountName('  Nguyễn   Văn Đức ')).toBe(
      'NGUYEN VAN DUC',
    );
    expect(BANK_ACCOUNT_NUMBER_PATTERN.test('0071000123456')).toBe(true);
    expect(BANK_ACCOUNT_NUMBER_PATTERN.test('12')).toBe(false);
    expect(BANK_ACCOUNT_NUMBER_PATTERN.test('12 34')).toBe(false);
  });

  it.each([
    [{}, false],
    [{ bankId: 'b1', bankAccountNumber: '0071' }, false],
    [{ bankAccountNumber: '0071' }, true],
    [{ bankId: 'b1', bankAccountNumber: null }, true],
  ])('%j → lỗi=%p', (account, throws) => {
    const run = () => assertEmployeeBankAccount(account);
    if (throws) expect(run).toThrow(BadRequestException);
    else expect(run).not.toThrow();
  });
});
