import { BadRequestException } from '@nestjs/common';

import {
  assertAmounts,
  assertNotAutoCommission,
  assertNotAutoDepreciation,
  assertNotVoucherSourced,
  isAutoCommissionCategory,
  OPEX_WRITE_ERRORS,
} from './opex-write.rules';

describe('opex-write.rules', () => {
  it('chặn HOA_HONG_SALE và HOA_HONG_DV ở bất kỳ vị trí nào', () => {
    expect(() => assertNotAutoCommission('HOA_HONG_SALE')).toThrow(
      OPEX_WRITE_ERRORS.autoCommission,
    );
    expect(() => assertNotAutoCommission('KHAC', 'HOA_HONG_DV')).toThrow(
      BadRequestException,
    );
    expect(() =>
      assertNotAutoCommission('HOA_HONG_KHAC', undefined, null),
    ).not.toThrow();
    expect(isAutoCommissionCategory('HHBH')).toBe(false);
  });

  it('khóa nhập tay khấu hao từ 01/2027, giữ các kỳ trước', () => {
    expect(() => assertNotAutoDepreciation('KHAU_HAO', 2027)).toThrow(
      OPEX_WRITE_ERRORS.autoDepreciation,
    );
    expect(() => assertNotAutoDepreciation('KHAU_HAO', 2026)).not.toThrow();
    expect(() => assertNotAutoDepreciation('NHAN_SU', 2027)).not.toThrow();
  });

  it('chặn dòng sinh từ phiếu chi', () => {
    expect(() =>
      assertNotVoucherSourced({ sourceCashflowVoucherId: 'v-1' }),
    ).toThrow(OPEX_WRITE_ERRORS.voucherSourced);
    expect(() =>
      assertNotVoucherSourced({ sourceCashflowVoucherId: null }),
    ).not.toThrow();
    expect(() => assertNotVoucherSourced({})).not.toThrow();
  });

  it('OJ cùng dấu và không vượt số tiền; số âm hợp lệ; nhận chuỗi numeric', () => {
    expect(() => assertAmounts('1000000.00', '1000000.00')).not.toThrow();
    expect(() => assertAmounts(500, 0)).not.toThrow();
    expect(() => assertAmounts(-500, 0)).not.toThrow();
    expect(() => assertAmounts(-500, '-200')).not.toThrow();
    expect(() => assertAmounts('100', '100.01')).toThrow(
      OPEX_WRITE_ERRORS.ojExceedsAmount,
    );
    expect(() => assertAmounts(-100, -101)).toThrow(BadRequestException);
    expect(() => assertAmounts(100, -1)).toThrow(BadRequestException);
    expect(() => assertAmounts(0, 1)).toThrow(BadRequestException);
  });
});
