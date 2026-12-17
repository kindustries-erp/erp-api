import {
  isVnMobile,
  normalizeVnPhone,
  phoneLocalDigits,
  toNameSearch,
} from './garage-customer-phone';

describe('garage-customer-phone', () => {
  it.each([
    ['0912345678', '84912345678'],
    ['+84 912 345 678', '84912345678'],
    ['84912345678', '84912345678'],
    ['912.345.678', '84912345678'],
    ['091-234-5678', '84912345678'],
  ])('normalizeVnPhone(%s) = %s', (raw, expected) => {
    expect(normalizeVnPhone(raw)).toBe(expected);
  });

  it.each(['', null, '09123', '091234567890', 'abc', '8491234567'])(
    'normalizeVnPhone(%s) = null khi không đủ 9 số thuê bao',
    (raw) => {
      expect(normalizeVnPhone(raw)).toBeNull();
    },
  );

  it('phoneLocalDigits giữ phần đang gõ dở để gợi ý', () => {
    expect(phoneLocalDigits('0912')).toBe('912');
    expect(phoneLocalDigits('912')).toBe('912');
    expect(phoneLocalDigits('+84 912 345 678')).toBe('912345678');
  });

  it.each([
    '0912345678',
    '0381234567',
    '0561234567',
    '0701234567',
    '0861234567',
    '84912345678',
  ])('isVnMobile(%s) = true với đầu số di động', (raw) => {
    expect(isVnMobile(raw)).toBe(true);
  });

  it.each(['0241234567', '0281234567', '0112345678', '', null, '09123'])(
    'isVnMobile(%s) = false với số bàn hoặc số không hợp lệ',
    (raw) => {
      expect(isVnMobile(raw)).toBe(false);
    },
  );

  it('toNameSearch bỏ dấu, chữ thường, gộp khoảng trắng', () => {
    expect(toNameSearch('  Đỗ   Thị  Ánh ')).toBe('do thi anh');
  });
});
