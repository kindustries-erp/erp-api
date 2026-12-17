import { CaseStatus } from '../entities/case-garage.enums';
import {
  CaseVoucherRow,
  CaseVoucherWarning as W,
  resolveVoucherWarnings,
} from './case-voucher-warning.rules';

let seq = 0;
const v = (p: Partial<CaseVoucherRow>): CaseVoucherRow => ({
  id: `v${++seq}`,
  voucherType: 'RECEIPT',
  status: 'PAID',
  amount: '100',
  transDate: '2026-11-30',
  ...p,
});
const done = (totalWithTax: number | string | null = 1000) => ({
  status: CaseStatus.COMPLETED,
  totalWithTax,
});

describe('resolveVoucherWarnings', () => {
  beforeEach(() => (seq = 0));

  it('không có phiếu thu chi thì không cảnh báo', () => {
    const r = resolveVoucherWarnings(done(), []);
    expect(r.caseWarnings).toEqual([]);
    expect(r.byVoucher.size).toBe(0);
  });

  describe('SUSPECT_VOUCHER_DUPLICATE', () => {
    it('2 phiếu thực cùng loại, số tiền, ngày: badge cả hai', () => {
      const a = v({ amount: '300.00' });
      const b = v({ amount: 300, status: 'APPROVED' });
      const r = resolveVoucherWarnings(done(), [a, b, v({ amount: '5' })]);
      expect(r.caseWarnings).toEqual([W.SUSPECT_VOUCHER_DUPLICATE]);
      expect([...r.byVoucher.keys()]).toEqual([a.id, b.id]);
    });

    it('khác ngày, khác loại, khác số tiền thì không trùng', () => {
      const r = resolveVoucherWarnings(done(), [
        v({}),
        v({ transDate: '2026-12-01' }),
        v({ voucherType: 'PAYMENT' }),
        v({ amount: '100.01' }),
      ]);
      expect(r.caseWarnings).toEqual([]);
    });

    it('phiếu dự thu hoặc đã hủy không tính là trùng', () => {
      const r = resolveVoucherWarnings(done(), [
        v({}),
        v({ status: 'EXPECTED' }),
        v({ status: 'CANCELLED' }),
      ]);
      expect(r.caseWarnings).toEqual([]);
    });
  });

  describe('SUSPECT_VOUCHER_PAYMENT_EQUALS_RECEIVABLE', () => {
    it('phiếu chi thực bằng tổng phải thu (lệch trong 1 đồng): badge phiếu chi', () => {
      const pay = v({ voucherType: 'PAYMENT', amount: '1000.80' });
      const r = resolveVoucherWarnings(done(1000), [pay, v({ amount: '10' })]);
      expect(r.caseWarnings).toEqual([
        W.SUSPECT_VOUCHER_PAYMENT_EQUALS_RECEIVABLE,
      ]);
      expect([...r.byVoucher.keys()]).toEqual([pay.id]);
    });

    it('lệch hơn 1 đồng, phiếu dự chi, tổng phải thu bằng 0 thì không bắt', () => {
      expect(
        resolveVoucherWarnings(done(1000), [
          v({ voucherType: 'PAYMENT', amount: '1001.5' }),
          v({ voucherType: 'PAYMENT', amount: '1000', status: 'EXPECTED' }),
        ]).caseWarnings,
      ).toEqual([]);
      expect(
        resolveVoucherWarnings(done(0), [
          v({ voucherType: 'PAYMENT', amount: '0' }),
        ]).caseWarnings,
      ).toEqual([]);
    });
  });

  describe('SUSPECT_VOUCHER_RECEIPT_OVER', () => {
    it('tổng thu thực vượt phải thu quá 1 đồng: badge mọi phiếu thu thực', () => {
      const a = v({ amount: '600' });
      const b = v({ amount: '402', transDate: '2026-12-01' });
      const expected = v({ amount: '500', status: 'EXPECTED' });
      const r = resolveVoucherWarnings(done(1000), [a, b, expected]);
      expect(r.caseWarnings).toEqual([W.SUSPECT_VOUCHER_RECEIPT_OVER]);
      expect([...r.byVoucher.keys()]).toEqual([a.id, b.id]);
    });

    it('vượt trong 1 đồng, hoặc chỉ vượt nhờ phiếu dự thu/đã hủy thì không bắt', () => {
      expect(
        resolveVoucherWarnings(done(1000), [
          v({ amount: '1001' }),
          v({ amount: '900', status: 'EXPECTED' }),
          v({ amount: '900', status: 'CANCELLED' }),
        ]).caseWarnings,
      ).toEqual([]);
    });

    it('phiếu chưa có tổng phải thu mà đã thu thì là thu vượt', () => {
      expect(
        resolveVoucherWarnings(
          { status: CaseStatus.QUOTED, totalWithTax: null },
          [v({ amount: '50' })],
        ).caseWarnings,
      ).toEqual([W.SUSPECT_VOUCHER_RECEIPT_OVER]);
    });
  });

  describe('SUSPECT_VOUCHER_ON_CANCELLED_CASE', () => {
    it('phiếu DV đã hủy còn phiếu chưa hủy (kể cả dự thu): badge các phiếu đó', () => {
      const paid = v({ amount: '10' });
      const expected = v({ status: 'EXPECTED', amount: '20' });
      const cancelled = v({ status: 'CANCELLED', amount: '30' });
      const r = resolveVoucherWarnings(
        { status: CaseStatus.CANCELLED, totalWithTax: 1000 },
        [paid, expected, cancelled],
      );
      expect(r.caseWarnings).toEqual([W.SUSPECT_VOUCHER_ON_CANCELLED_CASE]);
      expect([...r.byVoucher.keys()]).toEqual([paid.id, expected.id]);
    });

    it('phiếu DV đã hủy mà phiếu thu chi cũng đã hủy hết thì không bắt', () => {
      expect(
        resolveVoucherWarnings(
          { status: CaseStatus.CANCELLED, totalWithTax: 1000 },
          [v({ status: 'CANCELLED' })],
        ).caseWarnings,
      ).toEqual([]);
    });
  });

  it('nhiều mã trên cùng phiếu: theo thứ tự khai báo, không lặp', () => {
    const a = v({ amount: '800' });
    const b = v({ amount: '800' });
    const r = resolveVoucherWarnings(
      { status: CaseStatus.CANCELLED, totalWithTax: 1000 },
      [a, b],
    );
    expect(r.caseWarnings).toEqual([
      W.SUSPECT_VOUCHER_DUPLICATE,
      W.SUSPECT_VOUCHER_RECEIPT_OVER,
      W.SUSPECT_VOUCHER_ON_CANCELLED_CASE,
    ]);
    expect(r.byVoucher.get(a.id)).toEqual(r.caseWarnings);
  });
});
