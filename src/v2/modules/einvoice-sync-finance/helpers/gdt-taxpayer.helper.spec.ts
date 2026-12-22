import {
  collectProfileTaxCodes,
  isGdtLoginAuthError,
  normalizeTaxCode,
} from './gdt-taxpayer.helper';

describe('gdt-taxpayer.helper', () => {
  it('chuẩn hóa MST', () => {
    expect(normalizeTaxCode(' 0101-234 567 ')).toBe('0101234567');
    expect(normalizeTaxCode('')).toBeNull();
    expect(normalizeTaxCode('--')).toBeNull();
  });

  it('gom MST từ mọi trường của hồ sơ, bỏ trùng', () => {
    const codes = collectProfileTaxCodes({
      username: '0101234567',
      groupIds: '0101234567-001; 0202',
      tinInfoTT86: { mst: '0101234567', dsMst: ['0303'] },
    });
    expect(codes.sort()).toEqual([
      '0101234567',
      '0101234567001',
      '0202',
      '0303',
    ]);
  });

  it('nhận ra lỗi sai tài khoản/mật khẩu', () => {
    expect(isGdtLoginAuthError({ status: 401 })).toBe(true);
    expect(isGdtLoginAuthError(new Error('Sai mật khẩu'))).toBe(true);
    expect(isGdtLoginAuthError(new Error('ECONNRESET'))).toBe(false);
  });
});
