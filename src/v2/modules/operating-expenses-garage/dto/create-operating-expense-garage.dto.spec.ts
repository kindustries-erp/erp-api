import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';

import { ApplyRecurringOperatingExpenseGarageDto } from './apply-recurring-operating-expense-garage.dto';
import { CreateOperatingExpenseGarageDto } from './create-operating-expense-garage.dto';
import { QueryOperatingExpenseGarageDto } from './query-operating-expense-garage.dto';

const errorsOf = <T extends object>(cls: new () => T, body: object) =>
  validateSync(plainToInstance(cls, body) as object).map((e) => e.property);

const base = {
  periodYear: 2026,
  periodMonth: 11,
  categoryKey: 'DIEN_NUOC',
  categoryName: 'Điện nước',
  amount: '1500000',
};

describe('operating-expenses-garage DTO', () => {
  it('nhận body hợp lệ, số tiền dạng số được đổi sang chuỗi', () => {
    const dto = plainToInstance(CreateOperatingExpenseGarageDto, {
      ...base,
      amount: 2500000.5,
      ojAmount: -0,
    });
    expect(validateSync(dto)).toHaveLength(0);
    expect(dto.amount).toBe('2500000.5');
  });

  it('chặn tháng ngoài 1..12, tiền sai định dạng, chi nhánh không phải uuid', () => {
    expect(
      errorsOf(CreateOperatingExpenseGarageDto, { ...base, periodMonth: 13 }),
    ).toContain('periodMonth');
    expect(
      errorsOf(CreateOperatingExpenseGarageDto, { ...base, amount: '1e9' }),
    ).toContain('amount');
    expect(
      errorsOf(CreateOperatingExpenseGarageDto, { ...base, amount: '1.234' }),
    ).toContain('amount');
    expect(
      errorsOf(CreateOperatingExpenseGarageDto, { ...base, branchIds: ['x'] }),
    ).toContain('branchIds');
  });

  it('số âm hợp lệ (điều chỉnh giảm)', () => {
    expect(
      errorsOf(CreateOperatingExpenseGarageDto, {
        ...base,
        amount: '-200000.00',
      }),
    ).toEqual([]);
  });

  it('apply-recurring bắt buộc scope hợp lệ', () => {
    expect(
      errorsOf(ApplyRecurringOperatingExpenseGarageDto, {
        scope: 'this_and_future',
      }),
    ).toEqual([]);
    expect(
      errorsOf(ApplyRecurringOperatingExpenseGarageDto, { scope: 'all' }),
    ).toContain('scope');
  });

  it('query: kỳ dạng YYYY-MM, costGroup trong enum', () => {
    expect(
      errorsOf(QueryOperatingExpenseGarageDto, {
        periodFrom: '2026-01',
        periodTo: '2026-12',
        costGroup: 'COGS',
      }),
    ).toEqual([]);
    expect(
      errorsOf(QueryOperatingExpenseGarageDto, { periodFrom: '2026-13' }),
    ).toContain('periodFrom');
    expect(
      errorsOf(QueryOperatingExpenseGarageDto, { costGroup: 'X' }),
    ).toContain('costGroup');
  });
});
