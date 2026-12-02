import {
  adjustRecordedCost,
  adjustRecordedProfit,
  allocateCommissionPaid,
  getKgaraCommissions,
  getUnassignedGeneralCommission,
} from './kgara-commission.util';
import {
  KGARA_COMMISSION_CASES,
  KGARA_COMMISSION_SPLIT_CASES,
} from './kgara-commission.cases';

describe('quy tắc hoa hồng KGara V1', () => {
  describe.each(KGARA_COMMISSION_CASES)('$name', (c) => {
    const commissions = getKgaraCommissions(c);

    it('đọc 3 khoản hoa hồng', () => {
      expect(commissions).toEqual(c.expected.commissions);
    });

    it('cộng HH chung vào chi phí và trừ khỏi lãi', () => {
      expect(adjustRecordedCost(c.recordedCost, commissions)).toBe(
        c.expected.cost,
      );
      expect(adjustRecordedProfit(c.recordedProfit, commissions)).toBe(
        c.expected.profit,
      );
    });

    it('tính hoa hồng đã trả theo phiếu chi và khoản ghi nhận', () => {
      expect(allocateCommissionPaid(c, c)).toEqual(c.expected.paid);
    });
  });

  it.each(KGARA_COMMISSION_SPLIT_CASES)('chưa phân bên: $name', (c) => {
    const commissions = { general: c.general, assessor: 0, broker: 0 };

    expect(getUnassignedGeneralCommission(c.split, c.total, commissions)).toBe(
      c.unassigned,
    );
  });
});
