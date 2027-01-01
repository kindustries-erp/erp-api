import type { PaymentLine, PayVoucher } from '../payroll.types';
import { suggestMatch, withPayments } from './payment-match.engine';

const base = (lineId: string, fullName: string, net: number) => ({
  lineId,
  employeeId: lineId,
  employeeCode: lineId,
  fullName,
  net,
});
const match = (lineId: string, amount: number, code: string | null = 'PC') => ({
  id: `${lineId}-${amount}`,
  lineId,
  voucherId: 'v',
  amount,
  voucherCode: code,
  date: code && '2027-02-10',
});
const voucher = (
  amount: number,
  description = '',
  matched = 0,
): PayVoucher => ({
  id: 'v',
  code: 'PC1',
  date: '2027-02-10',
  source: 'BANK',
  amount,
  description,
  matched,
});
const people = [
  base('a', 'Đặng Phước Nhiên', 10),
  base('b', 'Lê An', 20),
  base('c', 'Lê Ân Tình', 20),
];
const open = (): PaymentLine[] => withPayments(people, []);

describe('khớp tiền chi lương', () => {
  it('một người nhận nhiều lần thì cộng lại; phiếu chi đã mất thì không tính', () => {
    const [a] = withPayments(people, [
      match('a', 4),
      match('a', 5),
      match('a', 1, null),
    ]);
    expect(a).toMatchObject({ paid: 9, remaining: 1 });
    expect(a.matches).toHaveLength(3);
  });

  it('một lệnh chi bằng đúng cả bảng còn thiếu thì gợi ý trả hết mọi người', () => {
    expect(suggestMatch(voucher(50), open())).toEqual({
      reason: 'ALL',
      items: [
        { lineId: 'a', amount: 10 },
        { lineId: 'b', amount: 20 },
        { lineId: 'c', amount: 20 },
      ],
    });
  });

  it('nội dung có tên một người, không dấu cũng nhận; không vượt phần còn thiếu', () => {
    const text = 'Thanh toan bo sung luong DANG PHUOC NHIEN thang 1';
    expect(suggestMatch(voucher(30, text), open())).toEqual({
      reason: 'NAME',
      items: [{ lineId: 'a', amount: 10 }],
    });
    expect(suggestMatch(voucher(3, text), open())?.items[0].amount).toBe(3);
  });

  it('hai người cùng số tiền, lệnh đã khớp hết, hoặc không rõ thì không đoán', () => {
    expect(suggestMatch(voucher(20), open())).toBeNull();
    expect(suggestMatch(voucher(10, '', 10), open())).toBeNull();
    expect(suggestMatch(voucher(33), open())).toBeNull();
    expect(suggestMatch(voucher(10), open())?.reason).toBe('AMOUNT');
  });
});
