import {
  assertDebtLineBalances,
  assertVoucherDebtLines,
  planPickedAllocation,
  type VoucherDebtLine,
} from './voucher-debt-lines.rules';

const line = (
  partyType: VoucherDebtLine['partyType'],
  amount: number,
  partyKey?: string,
): VoucherDebtLine => ({ partyType, amount, partyKey });
const payment = (lines: VoucherDebtLine[], over: object = {}) => ({
  voucherType: 'PAYMENT' as const,
  paymentContent: '9. Phụ tùng / vật tư',
  amount: 100,
  splits: [{ caseId: 'c1', amount: 100, debtLines: lines }],
  ...over,
});

describe('assertVoucherDebtLines', () => {
  it('không chọn khoản nào thì không kiểm gì (nơi gọi cũ)', () => {
    expect(() =>
      assertVoucherDebtLines(
        payment([], { splits: [{ caseId: 'c1', amount: 10 }] }),
      ),
    ).not.toThrow();
  });

  it.each([
    ['tổng khoản khác số tiền dòng', [line('SUPPLIER', 90)], {}, /phải bằng/],
    [
      'trùng khoản',
      [line('SUPPLIER', 50), line('SUPPLIER', 50, '')],
      {},
      /một lần/,
    ],
    ['sai chiều', [line('CUSTOMER', 100)], {}, /phải trả/],
    [
      'trộn hoa hồng với NCC',
      [line('SUPPLIER', 50), line('COMMISSION_BROKER', 50)],
      {},
      /phiếu chi riêng/,
    ],
    [
      'hai loại hoa hồng',
      [line('COMMISSION_ASSESSOR', 50), line('COMMISSION_BROKER', 50)],
      {},
      /phiếu chi riêng/,
    ],
    [
      'hoa hồng sai nội dung',
      [line('COMMISSION_BROKER', 100)],
      {},
      /6\.1\. HH môi giới/,
    ],
    [
      'NCC với nội dung không trừ nợ',
      [line('SUPPLIER', 100)],
      { paymentContent: '10. Vật tư tiêu hao' },
      /không trừ công nợ/,
    ],
    ['Khác thiếu lý do', [line('SUPPLIER', 100)], { amount: 120 }, /lý do/],
    [
      'Khác chỉ có khoảng trắng',
      [line('SUPPLIER', 100)],
      { amount: 120, otherNote: '  ' },
      /lý do/,
    ],
  ] as Array<[string, VoucherDebtLine[], object, RegExp]>)(
    'chặn: %s',
    (_name, lines, over, message) => {
      expect(() => assertVoucherDebtLines(payment(lines, over))).toThrow(
        message,
      );
    },
  );

  it('nhận: hai NCC và Khác có lý do; hoa hồng đúng nội dung; thu cả khách và bảo hiểm', () => {
    assertVoucherDebtLines(
      payment([line('SUPPLIER', 40), line('SUPPLIER', 60, 'NCC1')], {
        amount: 120,
        otherNote: 'Phí gửi xe',
      }),
    );
    assertVoucherDebtLines(
      payment([line('COMMISSION_BROKER', 100)], {
        paymentContent: '6.1. HH môi giới',
      }),
    );
    assertVoucherDebtLines(
      payment([line('CUSTOMER', 40), line('INSURER', 60)], {
        voucherType: 'RECEIPT',
        paymentContent: '1. KH thanh toán',
      }),
    );
  });
});

describe('assertVoucherDebtLines: tiền khác của phiếu DV', () => {
  const other = (over: object = {}, split: object = {}) =>
    payment([], {
      amount: 20,
      splits: [
        {
          caseId: 'c1',
          amount: 0,
          otherAmount: 20,
          otherNote: 'Phí cẩu',
          ...split,
        },
      ],
      ...over,
    });

  it.each([
    ['chỉ có tiền khác', other()],
    ['đi cùng hoa hồng 6.1', other({ paymentContent: '6.1. HH môi giới' })],
    ['phiếu thu', other({ voucherType: 'RECEIPT', paymentContent: null })],
  ])('nhận: %s', (_name, input) => {
    expect(() => assertVoucherDebtLines(input)).not.toThrow();
  });

  it.each([
    ['thiếu lý do', other({}, { otherNote: ' ' }), /Khác của phiếu dịch vụ/],
    [
      'nội dung không trừ nợ',
      other({ paymentContent: '12. Chi ngoài phiếu dịch vụ' }),
      /nhập thẳng/,
    ],
    ['còn tiền chưa chia mà thiếu lý do chung', other({ amount: 25 }), /lý do/],
  ])('chặn: %s', (_name, input, message) => {
    expect(() => assertVoucherDebtLines(input)).toThrow(message);
  });
});

const debt = (id: string, partyKey: string, balance: number) => ({
  id,
  direction: 'PAYABLE' as const,
  partyType: 'SUPPLIER',
  partyKey,
  balance,
});

describe('assertDebtLineBalances', () => {
  it('chặn khoản vượt còn nợ và khoản không còn', () => {
    const debts = [debt('d1', '', 50)];
    expect(() =>
      assertDebtLineBalances([line('SUPPLIER', 50)], debts),
    ).not.toThrow();
    expect(() => assertDebtLineBalances([line('SUPPLIER', 51)], debts)).toThrow(
      /vượt số còn nợ/,
    );
    expect(() =>
      assertDebtLineBalances([line('SUPPLIER', 1, 'X')], debts),
    ).toThrow(/không còn/);
  });

  it('vượt còn nợ: nhận khi người dùng đồng ý, trừ hoa hồng', () => {
    const over = { ...line('SUPPLIER', 51), acceptOver: true };
    expect(() =>
      assertDebtLineBalances([over], [debt('d1', '', 50)]),
    ).not.toThrow();
    expect(() =>
      assertDebtLineBalances(
        [{ ...line('COMMISSION_BROKER', 51), acceptOver: true }],
        [{ ...debt('d2', '', 50), partyType: 'COMMISSION_BROKER' }],
      ),
    ).toThrow(/Hoa hồng/);
  });
});

describe('planPickedAllocation', () => {
  const plan = (lines: VoucherDebtLine[]) =>
    planPickedAllocation({
      voucherType: 'PAYMENT',
      payerType: 'KH',
      lines,
      candidates: [debt('kho', '', 50), debt('ncc', 'N1', 30)],
    });

  it('trừ đúng khoản đã chọn, không lấp vật tư kho trước', () => {
    expect(plan([line('SUPPLIER', 30, 'N1')])).toEqual([
      { debtId: 'ncc', amount: 30, allowOverpay: false },
    ]);
  });

  it('khoản còn nợ ít hơn lúc chọn: vẫn vào khoản đó, đánh dấu dư', () => {
    expect(plan([line('SUPPLIER', 40, 'N1')])).toEqual([
      { debtId: 'ncc', amount: 40, allowOverpay: true },
    ]);
  });

  it('khoản không còn: phần đó tự chia, gộp với khoản đã chọn', () => {
    expect(plan([line('SUPPLIER', 20), line('SUPPLIER', 40, 'MAT')])).toEqual([
      { debtId: 'kho', amount: 50, allowOverpay: false },
      { debtId: 'ncc', amount: 10, allowOverpay: false },
    ]);
  });
});
