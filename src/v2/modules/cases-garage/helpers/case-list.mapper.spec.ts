import { insuranceReceivable } from './case-list.mapper';

describe('insuranceReceivable', () => {
  it('ưu tiên TienThanhToanBH, rồi TienBaoHiemDuyet khi xe làm bảo hiểm', () => {
    expect(insuranceReceivable({ TienThanhToanBH: '300' })).toBe(300);
    expect(
      insuranceReceivable({ XeLamBaoHiem: true, TienBaoHiemDuyet: 200 }),
    ).toBe(200);
    expect(
      insuranceReceivable({ XeLamBaoHiem: false, TienBaoHiemDuyet: 200 }),
    ).toBe(0);
    expect(insuranceReceivable(null)).toBe(0);
  });
});
