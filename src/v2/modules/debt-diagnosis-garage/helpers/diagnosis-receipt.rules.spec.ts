import type { CreateReceiptFromLineDto } from '../dto/create-receipt-from-line.dto';
import {
  assertLineUnused,
  buildReceiptFromLine,
  type ReceiptDebt,
  type ReceiptLine,
} from './diagnosis-receipt.rules';

const line = (over: Partial<ReceiptLine> = {}): ReceiptLine => ({
  id: 'l1',
  code: 'BNK-1',
  sourceType: 'BANK',
  date: '2026-12-20',
  amount: 10_000_000,
  isInternal: false,
  ...over,
});
const debts: ReceiptDebt[] = [
  {
    caseId: 'c1',
    caseCode: 'PDV-1',
    party: 'CUSTOMER',
    outstanding: 6_000_000,
  },
  { caseId: 'c1', caseCode: 'PDV-1', party: 'INSURER', outstanding: 4_000_000 },
  {
    caseId: 'c2',
    caseCode: 'PDV-2',
    party: 'CUSTOMER',
    outstanding: 3_000_000,
  },
];
const dto = (
  over: Partial<CreateReceiptFromLineDto> = {},
): CreateReceiptFromLineDto => ({
  managementId: 'l1',
  party: 'CUSTOMER',
  partnerName: ' Khách A ',
  caseSplits: [
    { caseId: 'c1', amount: 6_000_000 },
    { caseId: 'c2', amount: 3_000_000 },
  ],
  note: 'Khách trả dư',
  ...over,
});

describe('buildReceiptFromLine', () => {
  it('lấy số tiền, ngày, phương thức theo dòng tiền; chia nhiều phiếu dịch vụ', () => {
    expect(buildReceiptFromLine(line(), debts, dto())).toEqual({
      voucherType: 'RECEIPT',
      status: 'PAID',
      amount: 10_000_000,
      transDate: '2026-12-20',
      paymentMethod: 'Chuyển khoản',
      paymentContent: '1. KH thanh toán',
      payerType: 'KH',
      partnerName: 'Khách A',
      caseSplits: dto().caseSplits,
      note: 'Khách trả dư',
    });
  });

  it('giữ thông tin chuyển khoản người dùng chọn, bỏ khóa không gửi', () => {
    const receipt = buildReceiptFromLine(
      line(),
      debts,
      dto({ qrCompanyAccountId: 'acc-1', qrTransferContent: ' ' }),
    );
    expect(receipt).toMatchObject({
      qrCompanyAccountId: 'acc-1',
      qrTransferContent: null,
    });
    expect(receipt).not.toHaveProperty('qrBankBin');
  });

  it('bảo hiểm trả: nội dung và bên trả theo bảo hiểm; sổ quỹ là tiền mặt', () => {
    const receipt = buildReceiptFromLine(
      line({ sourceType: 'CASH', amount: 4_000_000 }),
      debts,
      dto({
        party: 'INSURER',
        caseSplits: [{ caseId: 'c1', amount: 4_000_000 }],
        note: undefined,
      }),
    );
    expect(receipt).toMatchObject({
      payerType: 'BH',
      paymentContent: '3. BH thanh toán',
      paymentMethod: 'Tiền mặt',
    });
    expect(receipt).not.toHaveProperty('note');
  });

  it('còn tiền chưa chia mà không ghi chú: chặn; vừa đủ thì không cần', () => {
    expect(() =>
      buildReceiptFromLine(line(), debts, dto({ note: '  ' })),
    ).toThrow('Còn 1.000.000 đ chưa chia');
    expect(() =>
      buildReceiptFromLine(
        line({ amount: 9_000_000 }),
        debts,
        dto({ note: undefined }),
      ),
    ).not.toThrow();
  });

  it('chia quá số còn nợ, vượt số tiền sao kê, bên không có nợ, chuyển nội bộ: chặn', () => {
    const one = (amount: number) =>
      dto({ caseSplits: [{ caseId: 'c1', amount }] });
    expect(() => buildReceiptFromLine(line(), debts, one(6_500_000))).toThrow(
      'PDV-1 chỉ còn nợ 6.000.000 đ',
    );
    expect(() =>
      buildReceiptFromLine(line({ amount: 5_000_000 }), debts, one(6_000_000)),
    ).toThrow('vượt số tiền sao kê 5.000.000 đ');
    expect(() =>
      buildReceiptFromLine(
        line(),
        debts,
        dto({ party: 'INSURER', caseSplits: [{ caseId: 'c2', amount: 1 }] }),
      ),
    ).toThrow('không có phần phải thu');
    expect(() =>
      buildReceiptFromLine(line({ isInternal: true }), debts, dto()),
    ).toThrow('nội bộ');
  });
});

describe('assertLineUnused', () => {
  it('dòng tiền đã có phiếu thu: 409 kèm mã phiếu', () => {
    expect(() => assertLineUnused(line(), [])).not.toThrow();
    expect(() =>
      assertLineUnused(line(), [{ code: 'PT-1' }, { code: 'PT-2' }]),
    ).toThrow('BNK-1 đã có phiếu thu PT-1, PT-2');
  });
});
