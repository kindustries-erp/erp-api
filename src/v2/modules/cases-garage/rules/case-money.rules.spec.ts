import { CaseStatus } from '../entities/case-garage.enums';
import {
  debtAgeDays,
  marginPercent,
  resolveCollection,
  resolvePayable,
  resolveReceivable,
  resolveSyncedResult,
  resolveCostBreakdown,
  summarizeJournal,
} from './case-money.rules';

const journal = [
  { TaiKhoanNoCode: '521', ChiPhi: 100 },
  { TaiKhoanNoCode: ' 1541 ', GiaTriTien: 300 },
  { TaiKhoanNoCode: '1542', ChiPhi: 50 },
  { TaiKhoanNoCode: '641', ChiPhi: -20 },
];

describe('resolveReceivable', () => {
  it('lấy tổng sau chiết khấu và VAT cả phần khách lẫn bảo hiểm', () => {
    expect(
      resolveReceivable({
        TongTienThanhToan: 1100,
        TienCoThue: 1200,
        TienThue: 100,
        TienThueKH: 40,
        TienThanhToanKH: 440,
        TienThanhToanBH: 660,
      }),
    ).toEqual({
      totalWithTax: 1100,
      vatAmount: 100,
      insurerReceivable: 660,
      customerReceivable: 440,
    });
  });

  it('tổng bằng 0 trong chi tiết thì giữ 0, không tự lấy TienCoThue', () => {
    expect(
      resolveReceivable({ TongTienThanhToan: 0, TienCoThue: 540000 })
        .totalWithTax,
    ).toBe(0);
  });

  it('chưa tải chi tiết: dùng TienCoThue, VAT để trống', () => {
    expect(resolveReceivable({ TienCoThue: 540000, TienThue: 40000 })).toEqual({
      totalWithTax: 540000,
      vatAmount: null,
      insurerReceivable: 0,
      customerReceivable: 540000,
    });
  });

  it('xe bảo hiểm thiếu số đã tách: bảo hiểm theo số duyệt, khách phần còn lại', () => {
    expect(
      resolveReceivable({
        TongTienThanhToan: 1000,
        XeLamBaoHiem: true,
        TienBaoHiemDuyet: 700,
      }),
    ).toMatchObject({ insurerReceivable: 700, customerReceivable: 300 });
  });

  it.each([null, undefined, {}])(
    'thiếu payload (%j): không đoán số 0',
    (raw) => {
      expect(resolveReceivable(raw)).toEqual({
        totalWithTax: null,
        vatAmount: null,
        insurerReceivable: null,
        customerReceivable: null,
      });
    },
  );
});

describe('summarizeJournal', () => {
  it('tách chiết khấu và chi phí hàng, bỏ số âm', () => {
    expect(summarizeJournal(journal)).toEqual({
      total: 450,
      discount: 100,
      goodsCost: 350,
      parts: expect.any(Number),
      outsource: expect.any(Number),
      commission: 0,
    });
    expect(summarizeJournal([])).toBeNull();
    expect(summarizeJournal(null)).toBeNull();
  });
});

describe('resolveSyncedResult', () => {
  const gp = { revenue: '1000', cost: '600', journalItems: journal };

  it('chiết khấu giảm doanh thu, không nằm trong chi phí, lãi giữ nguyên', () => {
    const r = resolveSyncedResult(CaseStatus.COMPLETED, {}, gp);
    expect(r).toEqual({ revenue: 900, cost: 500, profit: 400 });
    expect(marginPercent(r)).toBe(44.4);
  });

  it.each([CaseStatus.QUOTED, CaseStatus.IN_PROGRESS, CaseStatus.CANCELLED])(
    'phiếu %s không có doanh thu, chi phí, lãi',
    (status) => {
      expect(resolveSyncedResult(status, { TongTienHang: 900 }, gp)).toEqual({
        revenue: null,
        cost: null,
        profit: null,
      });
    },
  );

  it('chỉ có công, không lãi gộp: doanh thu theo tiền hàng, chi phí 0', () => {
    expect(
      resolveSyncedResult(CaseStatus.COMPLETED, { TongTienHang: 500 }, null),
    ).toEqual({ revenue: 500, cost: 0, profit: 500 });
  });

  it('doanh thu 0 thì biên lãi để trống', () => {
    expect(marginPercent({ revenue: 0, cost: 10, profit: -10 })).toBeNull();
  });
});

describe('thu và chi', () => {
  it('thu thiếu, thu dư', () => {
    const done = CaseStatus.COMPLETED;
    expect(resolveCollection(done, 1000, 400)).toEqual({
      paid: 400,
      outstanding: 600,
      overCollected: 0,
    });
    expect(resolveCollection(done, 1000, 2000)).toEqual({
      paid: 2000,
      outstanding: 0,
      overCollected: 1000,
    });
  });

  it.each([CaseStatus.QUOTED, CaseStatus.IN_PROGRESS, CaseStatus.CANCELLED])(
    '%s: còn thu để trống, đã thu và thu dư vẫn tính',
    (status) => {
      expect(resolveCollection(status, 1000, 400)).toEqual({
        paid: 400,
        outstanding: null,
        overCollected: 0,
      });
      expect(resolveCollection(status, 1000, 1200).overCollected).toBe(200);
    },
  );

  it('HH chung đứng ngoài số phải trả', () => {
    expect(resolvePayable(590, 600, 90)).toEqual({
      payableAmount: 500,
      paidOut: 600,
      remainingPayable: 0,
      overPaid: 100,
    });
    expect(resolvePayable(null, 100, 90)).toMatchObject({
      payableAmount: null,
      remainingPayable: null,
    });
  });

  it('chi thiếu, chi dư, chưa ghi nhận chi phí', () => {
    expect(resolvePayable(500, 200)).toEqual({
      payableAmount: 500,
      paidOut: 200,
      remainingPayable: 300,
      overPaid: 0,
    });
    expect(resolvePayable(500, 700)).toMatchObject({
      remainingPayable: 0,
      overPaid: 200,
    });
    expect(resolvePayable(null, 700)).toEqual({
      payableAmount: null,
      paidOut: 700,
      remainingPayable: null,
      overPaid: null,
    });
  });
});

describe('debtAgeDays', () => {
  // 17:30 UTC ngày 01/11 là 00:30 ngày 02/11 giờ Việt Nam.
  const completedAt = new Date('2026-11-01T17:30:00Z');
  const now = new Date('2026-11-04T02:00:00Z');

  it('đếm theo ngày lịch Việt Nam', () => {
    expect(debtAgeDays(CaseStatus.COMPLETED, completedAt, 1, now)).toBe(2);
  });

  it('để trống khi hết nợ, chưa hoàn thành hoặc thiếu ngày', () => {
    expect(debtAgeDays(CaseStatus.COMPLETED, completedAt, 0, now)).toBeNull();
    expect(debtAgeDays(CaseStatus.QUOTED, completedAt, 1, now)).toBeNull();
    expect(debtAgeDays(CaseStatus.COMPLETED, null, 1, now)).toBeNull();
  });
});

describe('resolveCostBreakdown', () => {
  const items = [
    { TaiKhoanNoCode: '1541', ChiPhi: 100 },
    { TaiKhoanNoCode: '1542', ChiPhi: 50 },
    { TaiKhoanNoCode: ' 1543 ', GiaTriTien: 20 },
    { TaiKhoanNoCode: '641', ChiPhi: 5 },
    { TaiKhoanNoCode: '521', ChiPhi: 30 },
    { TaiKhoanNoCode: '131', ChiPhi: 0 },
    { TaiKhoanNoCode: 'toString', ChiPhi: 0 },
  ];

  it('tách theo tài khoản, chiết khấu không phải chi phí', () => {
    expect(resolveCostBreakdown(265, items, 90)).toMatchObject({
      generalCommission: 90,
      unreconciled: 0,
    });
    expect(resolveCostBreakdown(175, items)).toEqual({
      generalCommission: 0,
      parts: 100,
      outsource: 50,
      commission: 20,
      other: 5,
      unreconciled: 0,
    });
  });

  it('chi phí khác tổng bút toán thì hiện phần chênh có dấu', () => {
    expect(resolveCostBreakdown(165, items)?.unreconciled).toBe(-10);
  });

  it('chưa ghi nhận chi phí hoặc không có bút toán thì null', () => {
    expect(resolveCostBreakdown(null, items)).toBeNull();
    expect(resolveCostBreakdown(100, [])).toBeNull();
  });
});
