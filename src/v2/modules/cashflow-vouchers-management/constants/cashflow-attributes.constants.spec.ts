import {
  b03CodeOf,
  CASHFLOW_PURPOSES,
  CASHFLOW_PURPOSES_BY_CLASSIFICATION,
  classificationOf,
  isPurposeAllowed,
  isPurposeAllowedForDirection,
} from './cashflow-attributes.constants';

describe('cashflow-attributes constants', () => {
  it('mỗi mục đích thuộc đúng một nhóm', () => {
    const mapped = Object.values(CASHFLOW_PURPOSES_BY_CLASSIFICATION).flat();
    expect([...mapped].sort()).toEqual([...CASHFLOW_PURPOSES].sort());
  });

  it('TAX cũ đã tách thành TAX_VAT / TAX_CIT / TAX_OTHER', () => {
    expect(CASHFLOW_PURPOSES).not.toContain('TAX');
    expect(CASHFLOW_PURPOSES).toEqual(
      expect.arrayContaining(['TAX_VAT', 'TAX_CIT', 'TAX_OTHER']),
    );
  });

  it.each([
    ['CUSTOMER_PAYMENT', 'IN', '01'],
    ['SUPPLIER_PAYMENT', 'OUT', '02'],
    ['SALARY', 'OUT', '03'],
    ['INTEREST_EXPENSE', 'OUT', '04'],
    ['TAX_CIT', 'OUT', '05'],
    ['OTHER', 'IN', '06'],
    ['TAX_VAT', 'OUT', '07'],
    ['ASSET_PURCHASE', 'OUT', '21'],
    ['ASSET_DISPOSAL', 'IN', '22'],
    ['LENDING', 'OUT', '23'],
    ['LENDING', 'IN', '24'],
    ['INVESTMENT', 'OUT', '25'],
    ['INVESTMENT', 'IN', '26'],
    ['INTEREST_INCOME', 'IN', '27'],
    ['CAPITAL', 'IN', '31'],
    ['CAPITAL', 'OUT', '32'],
    ['LOAN', 'IN', '33'],
    ['LOAN', 'OUT', '34'],
    ['DIVIDEND_PAID', 'OUT', '36'],
  ] as const)('%s chiều %s → chỉ tiêu %s', (purpose, direction, code) => {
    expect(b03CodeOf(purpose, direction)).toBe(code);
  });

  it('chuyển nội bộ hợp lệ hai chiều nhưng không lên B03', () => {
    expect(isPurposeAllowedForDirection('INTERNAL_TRANSFER', 'IN')).toBe(true);
    expect(isPurposeAllowedForDirection('INTERNAL_TRANSFER', 'OUT')).toBe(true);
    expect(b03CodeOf('INTERNAL_TRANSFER', 'IN')).toBeNull();
  });

  it('chặn mục đích sai chiều; trống luôn hợp lệ; mã lạ không hợp lệ', () => {
    expect(isPurposeAllowedForDirection('INTEREST_EXPENSE', 'IN')).toBe(false);
    expect(isPurposeAllowedForDirection('CUSTOMER_PAYMENT', 'OUT')).toBe(false);
    expect(isPurposeAllowedForDirection(null, 'IN')).toBe(true);
    expect(isPurposeAllowedForDirection('TAX', 'OUT')).toBe(false);
    expect(b03CodeOf('CUSTOMER_PAYMENT', 'OUT')).toBeNull();
  });

  it('nhóm suy ra từ mục đích', () => {
    expect(classificationOf('INTEREST_EXPENSE')).toBe('OPERATING');
    expect(classificationOf('LENDING')).toBe('INVESTING');
    expect(classificationOf('DIVIDEND_PAID')).toBe('FINANCING');
    expect(classificationOf('INTERNAL_TRANSFER')).toBe('OTHER');
    expect(classificationOf(null)).toBeNull();
    expect(classificationOf('TAX')).toBeNull();
  });

  it('isPurposeAllowed giữ cho code cũ', () => {
    expect(isPurposeAllowed('FINANCING', 'LOAN')).toBe(true);
    expect(isPurposeAllowed('OPERATING', 'LOAN')).toBe(false);
    expect(isPurposeAllowed(null, null)).toBe(true);
    expect(isPurposeAllowed(null, 'LOAN')).toBe(false);
  });
});
