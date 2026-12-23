import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';

import { UpdateBankAccountDto } from '../dto/finance-bank-account.dto';
import { UpdateCashBookDto } from '../dto/finance-cash-book.dto';
import {
  bookTypeInvoiceFlag,
  DEFAULT_FINANCE_BOOK_TYPE,
  FINANCE_BOOK_TYPES,
} from './finance-book-type.constants';

describe('finance-book-type.constants', () => {
  it('Sổ quản trị là Y=0, Sổ tài chính và giá trị trống là Y=1', () => {
    expect(bookTypeInvoiceFlag('MANAGEMENT')).toBe(0);
    expect(bookTypeInvoiceFlag('FINANCIAL')).toBe(1);
    expect(bookTypeInvoiceFlag(null)).toBe(1);
    expect(bookTypeInvoiceFlag(undefined)).toBe(1);
  });

  it('mặc định là Sổ tài chính và khớp CHECK của DB', () => {
    expect(DEFAULT_FINANCE_BOOK_TYPE).toBe('FINANCIAL');
    expect([...FINANCE_BOOK_TYPES]).toEqual(['FINANCIAL', 'MANAGEMENT']);
  });
});

describe('DTO danh mục nhận bookType', () => {
  const accountingAccountId = '00000000-0000-4000-8000-000000000001';

  it.each([UpdateCashBookDto, UpdateBankAccountDto])(
    '%p chặn giá trị ngoài danh sách, nhận MANAGEMENT',
    (Dto: typeof UpdateCashBookDto | typeof UpdateBankAccountDto) => {
      const bad = plainToInstance(Dto, { accountingAccountId, bookType: 'X' });
      const ok = plainToInstance(Dto, {
        accountingAccountId,
        bookType: 'MANAGEMENT',
      });
      expect(validateSync(bad).map((e) => e.property)).toEqual(['bookType']);
      expect(validateSync(ok)).toHaveLength(0);
    },
  );
});
