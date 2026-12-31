import { CaseStatus } from '../entities/case-garage.enums';
import { casePayableCostSql } from '../helpers/case-payable.sql';
import { resolveStoredAmounts } from './case-amounts.rules';
import { generalCommissionInCost } from './case-commission.rules';
import { CaseDataWarning } from './case-warnings.rules';
import { internalPaidOf } from './internal-payment.rules';

const applied = { generalCommissionAmount: 800, internalPaymentApplied: true };

describe('nội bộ thanh toán', () => {
  it('chỉ trừ khi phiếu đã lưu theo cách mới', () => {
    expect(internalPaidOf(applied)).toBe(800);
    expect(internalPaidOf({ generalCommissionAmount: 800 })).toBe(0);
    expect(internalPaidOf(null)).toBe(0);
  });

  it('không vào phải trả, kể cả khi chi phí đã sửa đè', () => {
    const row = { kgaraCommissionAmount: '800.00', overrides: { cost: true } };
    expect(generalCommissionInCost(row)).toBe(0);
    expect(generalCommissionInCost({ ...row, quoteDetail: applied })).toBe(800);
    expect(casePayableCostSql('c')).toContain('internalPaymentApplied');
  });

  it('số lưu của phiếu KGara: thay TienFeedback bằng số đã lưu ở v2', () => {
    const amounts = (internalPaid: number | null, status: CaseStatus) =>
      resolveStoredAmounts({
        status,
        raw: { TienFeedback: 500, TongTienHang: 10000 },
        grossProfit: { revenue: 10000, cost: 2000, journalItems: [] },
        lines: [],
        receipts: 0,
        completedAt: '2026-12-15T03:00:00Z',
        internalPaid,
      });
    const old = amounts(null, CaseStatus.COMPLETED);
    expect(old.amounts).toMatchObject({
      cost: '2500.00',
      kgaraCommissionAmount: '500.00',
    });
    expect(old.dataWarnings).toContain(CaseDataWarning.SUPPORT_PENDING);
    const next = amounts(800, CaseStatus.COMPLETED);
    expect(next.amounts).toMatchObject({
      cost: '2800.00',
      profit: '7200.00',
      kgaraCommissionAmount: '800.00',
    });
    expect(next.dataWarnings).not.toContain(CaseDataWarning.SUPPORT_PENDING);
    expect(
      amounts(800, CaseStatus.IN_PROGRESS).amounts.kgaraCommissionAmount,
    ).toBe('0.00');
  });
});
