import {
  parseReclassifyCsv,
  planReclassify,
  type ReclassifyRequest,
  type ReclassifyVoucher,
} from './legacy-commission-reclassify.plan';

const req = (over: Partial<ReclassifyRequest> = {}): ReclassifyRequest => ({
  line: 2,
  voucherCode: 'PC-GARA-261103-335',
  caseCode: 'GR-PDV2610-0001',
  amount: 21_875_000,
  toContent: '6.1. HH môi giới',
  fromContent: '5. HH Bán hàng',
  ...over,
});

const voucher = (over: Partial<ReclassifyVoucher> = {}): ReclassifyVoucher => ({
  id: 'v1',
  voucherCode: 'PC-GARA-261103-335',
  voucherType: 'PAYMENT',
  paymentStatus: 'PAID',
  paymentContent: '5. HH Bán hàng',
  amount: 21_875_000,
  caseId: 'c1',
  caseCode: 'GR-PDV2610-0001',
  dues: { general: 0, assessor: 0, broker: 21_875_000 },
  otherPaidByContent: {},
  ...over,
});

const outcome = (r: ReclassifyRequest, v?: ReclassifyVoucher) =>
  planReclassify([r], v ? [v] : [])[0].outcome;

describe('planReclassify', () => {
  it('D13: phiếu 335 đúng phiếu dịch vụ, đúng số môi giới → CHANGE', () => {
    expect(outcome(req(), voucher())).toBe('CHANGE');
  });

  it('chạy lại khi đã đổi → ALREADY; không thấy mã phiếu → NOT_FOUND', () => {
    expect(
      outcome(req(), voucher({ paymentContent: '6.1. HH môi giới' })),
    ).toBe('ALREADY');
    expect(outcome(req())).toBe('NOT_FOUND');
  });

  it('từ chối khi khác phiếu dịch vụ, khác số tiền, khác nội dung cũ', () => {
    expect(outcome(req({ caseCode: 'GR-X' }), voucher())).toBe('CASE_MISMATCH');
    expect(outcome(req({ amount: 21_000_000 }), voucher())).toBe(
      'AMOUNT_MISMATCH',
    );
    expect(outcome(req({ fromContent: '6. HH Xưởng' }), voucher())).toBe(
      'FROM_MISMATCH',
    );
  });

  it('từ chối phiếu chưa chi, nội dung đích lạ', () => {
    expect(outcome(req(), voucher({ paymentStatus: 'PENDING' }))).toBe(
      'NOT_PAID_PAYMENT',
    );
    expect(outcome(req({ toContent: '5. HH Bán hàng' }), voucher())).toBe(
      'BAD_TARGET',
    );
  });

  it('phiếu dịch vụ không có loại hoa hồng đó, hoặc vượt số hoa hồng (kể cả phiếu khác) → từ chối', () => {
    expect(
      outcome(req({ toContent: '6.2. HH giám định viên' }), voucher()),
    ).toBe('NO_COMMISSION');
    expect(
      outcome(
        req(),
        voucher({ otherPaidByContent: { '6.1. HH môi giới': 1_000 } }),
      ),
    ).toBe('OVER_COMMISSION');
  });

  it('hai dòng cùng phiếu dịch vụ cộng dồn khi kiểm vượt số; dòng trùng mã → DUPLICATE', () => {
    const a = voucher({ amount: 15_000_000 });
    const b = voucher({ id: 'v2', voucherCode: 'PC-2', amount: 10_000_000 });
    const items = planReclassify(
      [
        req({ amount: 15_000_000 }),
        req({ voucherCode: 'PC-2', amount: 10_000_000 }),
        req({ amount: 15_000_000 }),
      ],
      [a, b],
    );
    expect(items.map((i) => i.outcome)).toEqual([
      'CHANGE',
      'OVER_COMMISSION',
      'DUPLICATE',
    ]);
  });

  it('sang 12 không cần hoa hồng nhưng vẫn kiểm phiếu dịch vụ và số tiền', () => {
    expect(
      outcome(
        req({ toContent: '12. Chi ngoài phiếu dịch vụ', fromContent: null }),
        voucher({ dues: { general: 0, assessor: 0, broker: 0 } }),
      ),
    ).toBe('CHANGE');
  });
});

describe('parseReclassifyCsv', () => {
  it('đọc cột, bỏ dòng trống và ghi chú, số tiền có dấu chấm', () => {
    const rows = parseReclassifyCsv(
      '﻿# ghi chú\nvoucher_code,case_code,amount,to_content,from_content\n# D13\nPC-1,GR-1,21.875.000,6.1. HH môi giới,5. HH Bán hàng\n\n"PC-2",GR-2,100,"12. Chi ngoài phiếu dịch vụ",\n',
    );
    expect(rows).toEqual([
      {
        line: 4,
        voucherCode: 'PC-1',
        caseCode: 'GR-1',
        amount: 21_875_000,
        toContent: '6.1. HH môi giới',
        fromContent: '5. HH Bán hàng',
      },
      {
        line: 6,
        voucherCode: 'PC-2',
        caseCode: 'GR-2',
        amount: 100,
        toContent: '12. Chi ngoài phiếu dịch vụ',
        fromContent: null,
      },
    ]);
  });

  it('thiếu cột hoặc số tiền sai thì báo lỗi', () => {
    expect(() => parseReclassifyCsv('voucher_code,amount\n')).toThrow(
      'thiếu cột: case_code, to_content',
    );
    expect(() =>
      parseReclassifyCsv('voucher_code,case_code,amount,to_content\nA,B,x,C'),
    ).toThrow('Dòng 2');
  });
});
