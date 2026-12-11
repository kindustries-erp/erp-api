import {
  presentCaseMoney,
  presentGrossProfitMoney,
} from './kgara-case-money.presenter';

const completed = {
  tinhTrangDichVu: 3,
  rawData: { TienFeedback: 9302000 },
};

describe('presentCaseMoney', () => {
  it('trả số đã trừ HH chung mà không sửa entity', () => {
    const entity = { ...completed, chiPhi: 50000000, loiNhuan: 32300000 };

    const view = presentCaseMoney(entity);

    expect([view.chiPhi, view.loiNhuan]).toEqual([59302000, 22998000]);
    expect([entity.chiPhi, entity.loiNhuan]).toEqual([50000000, 32300000]);
    expect(view.kgaraCommissions.general).toBe(9302000);
  });

  it('chưa ghi nhận chi phí thì vẫn trống', () => {
    const view = presentCaseMoney({ ...completed, chiPhi: null });

    expect(view.chiPhi).toBeNull();
  });
});

describe('presentGrossProfitMoney', () => {
  const view = {
    DoanhThu: 82300000,
    DoanhThuThuan: 82300000,
    ChiPhi: 50000000,
    LoiNhuan: 32300000,
    BienLoiNhuan: 39.2,
    costBreakdown: { warehousePartsCost: 50000000, totalCost: 50000000 },
  };

  it('cộng HH chung vào chi phí, cơ cấu chi phí và tính lại biên', () => {
    expect(presentGrossProfitMoney(view, completed)).toMatchObject({
      ChiPhi: 59302000,
      LoiNhuan: 22998000,
      BienLoiNhuan: 27.9,
      costBreakdown: {
        warehousePartsCost: 50000000,
        generalCommissionCost: 9302000,
        totalCost: 59302000,
      },
    });
  });

  it('phiếu không có HH chung giữ nguyên số', () => {
    const result = presentGrossProfitMoney(view, {
      tinhTrangDichVu: 3,
      rawData: {},
    });

    expect(result).toMatchObject({
      ChiPhi: 50000000,
      LoiNhuan: 32300000,
      BienLoiNhuan: 39.2,
      costBreakdown: { totalCost: 50000000, generalCommissionCost: 0 },
    });
  });

  it('không tìm được vụ việc thì không điều chỉnh', () => {
    expect(presentGrossProfitMoney(view, null).ChiPhi).toBe(50000000);
  });
});
