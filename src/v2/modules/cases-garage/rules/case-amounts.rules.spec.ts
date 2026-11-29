import { CaseStatus } from '../entities/case-garage.enums';
import { resolveStoredAmounts } from './case-amounts.rules';

const raw = {
  TongTienThanhToan: 1100,
  TienCoThue: 1100,
  TongTienHang: 1000,
  TienDaThanhToan: 999,
};

describe('resolveStoredAmounts', () => {
  const base = {
    status: CaseStatus.COMPLETED,
    raw,
    grossProfit: null,
    lines: [],
    receipts: 400,
  };

  it('đã thu theo cấn trừ ERP, không đọc số đã thu của KGara', () => {
    expect(resolveStoredAmounts(base).amounts).toEqual({
      totalAmountWithTax: '1100.00',
      paidAmount: '400.00',
      outstandingAmount: '700.00',
      revenue: '1000.00',
      cost: '0.00',
      profit: '1000.00',
    });
  });

  it('phiếu chưa hoàn thành để trống doanh thu, chi phí, lãi', () => {
    expect(
      resolveStoredAmounts({ ...base, status: CaseStatus.QUOTED }).amounts,
    ).toMatchObject({ revenue: null, cost: null, profit: null });
  });

  it('tổng đã sửa đè: còn phải thu theo số sửa, cột nguồn giữ số KGara', () => {
    expect(
      resolveStoredAmounts({ ...base, overriddenTotal: '500.00' }).amounts,
    ).toMatchObject({
      totalAmountWithTax: '1100.00',
      outstandingAmount: '100.00',
    });
  });

  it('thiếu payload: tổng để trống, có cảnh báo', () => {
    const r = resolveStoredAmounts({ ...base, raw: null, receipts: 0 });
    expect(r.amounts.totalAmountWithTax).toBeNull();
    expect(r.dataWarnings).toEqual(['NO_DETAIL']);
  });
});
