import { CaseStatus } from '../entities/case-garage.enums';
import {
  CaseDataWarning,
  CaseWarningInput,
  resolveDataWarnings,
} from './case-warnings.rules';

const goods = {
  productTypeCode: ' pt ',
  amountBeforeTax: '500',
  costAllocationType: null,
};

const clean: CaseWarningInput = {
  status: CaseStatus.COMPLETED,
  raw: {
    TongTienThanhToan: 1100,
    TienCoThue: 1200,
    TienChietKhau: 100,
    TongTienHang: 1000,
    TienThue: 100,
  },
  grossProfit: {
    revenue: 1100,
    cost: 700,
    journalItems: [
      { TaiKhoanNoCode: '521', ChiPhi: 100 },
      { TaiKhoanNoCode: '1541', ChiPhi: 600 },
    ],
  },
  lines: [goods],
};

const warn = (patch: Partial<CaseWarningInput>) =>
  resolveDataWarnings({ ...clean, ...patch });

describe('resolveDataWarnings', () => {
  it('dữ liệu khớp thì không cảnh báo', () => {
    expect(warn({})).toEqual([]);
  });

  it('chưa tải chi tiết', () => {
    expect(
      warn({ status: CaseStatus.QUOTED, raw: { TienCoThue: 540000 } }),
    ).toEqual([CaseDataWarning.NO_DETAIL]);
    expect(warn({ status: CaseStatus.QUOTED, raw: null })).toEqual([
      CaseDataWarning.NO_DETAIL,
    ]);
  });

  it('đầu phiếu cũ: chi tiết bằng 0 nhưng danh sách có tiền', () => {
    expect(
      warn({
        status: CaseStatus.QUOTED,
        raw: { TongTienThanhToan: 0, TienCoThue: 540000 },
      }),
    ).toEqual([CaseDataWarning.HEADER_STALE]);
  });

  it('phần khách và bảo hiểm không khớp tổng', () => {
    expect(
      warn({
        raw: {
          ...clean.raw,
          TienThanhToanKH: 100,
          TienThanhToanBH: 200,
        },
      }),
    ).toEqual([CaseDataWarning.SPLIT_MISMATCH]);
  });

  it('doanh thu và chi phí lệch sổ', () => {
    expect(
      warn({
        grossProfit: { ...clean.grossProfit!, revenue: 1500, cost: 900 },
      }),
    ).toEqual([
      CaseDataWarning.REVENUE_MISMATCH,
      CaseDataWarning.COST_MISMATCH,
    ]);
  });

  describe('hoa hồng', () => {
    const raw = {
      ...clean.raw,
      TienThanhToanKH: 100,
      TienThanhToanBH: 950,
      TienFeedback: 50,
    };

    it('phần chênh đúng bằng HH chung không phải lệch phần chia', () => {
      expect(warn({ raw })).toEqual([]);
      expect(warn({ raw: { ...raw, TienFeedback: 40 } })).toEqual([
        CaseDataWarning.SPLIT_MISMATCH,
      ]);
    });

    it('TK 1543 khác HH giám định viên cộng môi giới thì cảnh báo', () => {
      expect(warn({ raw: { ...clean.raw, TienHoaHongMoiGioi: 70 } })).toEqual([
        CaseDataWarning.COMMISSION_LEDGER_MISMATCH,
      ]);
    });

    it('HH chung bằng HH môi giới thì cảnh báo trùng', () => {
      expect(
        warn({
          raw: { ...raw, TienHoaHongMoiGioi: 50 },
          grossProfit: {
            revenue: 1100,
            cost: 750,
            journalItems: [
              { TaiKhoanNoCode: '521', ChiPhi: 100 },
              { TaiKhoanNoCode: '1541', ChiPhi: 600 },
              { TaiKhoanNoCode: '1543', ChiPhi: 50 },
            ],
          },
        }),
      ).toEqual([CaseDataWarning.COMMISSION_DUPLICATE]);
    });
  });

  describe('thiếu chi phí hàng', () => {
    const noGoodsCost = {
      revenue: 1000,
      cost: 50,
      journalItems: [{ TaiKhoanNoCode: '641', ChiPhi: 50 }],
    };

    it('có hàng, chỉ có hoa hồng thì cảnh báo', () => {
      expect(warn({ grossProfit: noGoodsCost })).toEqual([
        CaseDataWarning.COST_MISSING,
      ]);
    });

    it('chỉ có công thì chi phí 0 là hợp lệ', () => {
      expect(
        warn({
          grossProfit: noGoodsCost,
          lines: [{ ...goods, productTypeCode: 'CONG' }],
        }),
      ).toEqual([]);
    });

    it('có giá vốn nhập tay trên ERP thì không cảnh báo', () => {
      expect(
        warn({
          grossProfit: noGoodsCost,
          lines: [{ ...goods, costAllocationType: 'MANUAL_ERP' }],
        }),
      ).toEqual([]);
    });

    it('phiếu chưa hoàn thành không kiểm doanh thu, chi phí', () => {
      expect(
        warn({ status: CaseStatus.IN_PROGRESS, grossProfit: noGoodsCost }),
      ).toEqual([]);
    });
  });
  describe('khoản xưởng hỗ trợ khách (HH chung từ mốc công nợ)', () => {
    const raw = { ...clean.raw, TienFeedback: 100 };
    const support = [CaseDataWarning.SUPPORT_PENDING];
    const only = (patch: Partial<CaseWarningInput>) =>
      warn({ raw, ...patch }).filter((w) => w === support[0]);

    it('hoàn thành đúng ngày mốc (giờ Việt Nam) thì gắn cờ', () => {
      // 30/06 17:00 UTC = 01/07 00:00 giờ Việt Nam.
      expect(only({ completedAt: '2026-06-30T17:00:00.000Z' })).toEqual(
        support,
      );
      expect(only({ completedAt: new Date('2026-10-23T03:00:00Z') })).toEqual(
        support,
      );
    });

    it('hoàn thành trước mốc, không có ngày hoặc ngày hỏng thì không gắn', () => {
      expect(only({ completedAt: '2026-06-30T16:59:59.000Z' })).toEqual([]);
      expect(only({ completedAt: null })).toEqual([]);
      expect(only({})).toEqual([]);
      expect(only({ completedAt: 'không phải ngày' })).toEqual([]);
    });

    it('không có HH chung hoặc phiếu chưa hoàn thành thì không gắn', () => {
      const at = '2026-10-23T03:00:00Z';
      expect(only({ raw: clean.raw, completedAt: at })).toEqual([]);
      expect(
        only({ raw: { ...raw, TienFeedback: 'abc' }, completedAt: at }),
      ).toEqual([]);
      expect(only({ status: CaseStatus.IN_PROGRESS, completedAt: at })).toEqual(
        [],
      );
    });
  });
});
