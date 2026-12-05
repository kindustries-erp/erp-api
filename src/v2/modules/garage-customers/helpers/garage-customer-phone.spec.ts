import {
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

  it('toNameSearch bỏ dấu, chữ thường, gộp khoảng trắng', () => {
    expect(toNameSearch('  Đỗ   Thị  Ánh ')).toBe('do thi anh');
  });
});
