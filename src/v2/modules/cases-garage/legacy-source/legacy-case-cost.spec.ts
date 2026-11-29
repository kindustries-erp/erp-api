import type { EntityManager } from 'typeorm';
import { resolveLegacyCaseCost } from './legacy-case-cost';

const v1 = {
  hdPhieuDichVuId: 'h1',
  soChungTu: 'PDV-1',
  branchExternalId: 'B1',
  rawData: {},
};
const grossProfit = {
  doanhThu: '1000',
  chiPhi: '500',
  rawData: {
    journal_items: [
      { TaiKhoanNoCode: '521', ChiPhi: 120 },
      { TaiKhoanNoCode: '1541', ChiPhi: 380 },
    ],
  },
};
const make = (found: unknown) => {
  const findOne = jest.fn().mockResolvedValue(found);
  return { findOne, m: { findOne } as unknown as EntityManager };
};

describe('resolveLegacyCaseCost', () => {
  it('chiết khấu TK521 không phải chi phí', async () => {
    const { m } = make(grossProfit);
    await expect(resolveLegacyCaseCost(m, v1, null)).resolves.toBe(380);
  });

  it('tính lại từ lãi gộp dù cột đang lưu còn số cũ', async () => {
    const { m } = make(grossProfit);
    await expect(
      resolveLegacyCaseCost(m, v1, { cost: null, overrides: {} }),
    ).resolves.toBe(380);
  });

  it('tìm lãi gộp theo mã hồ sơ hoặc số chứng từ cùng đơn vị, lấy dòng mới nhất', async () => {
    const { m, findOne } = make(null);
    await resolveLegacyCaseCost(m, v1, null);
    expect(findOne.mock.calls[0][1]).toEqual({
      where: [
        { hdPhieuDichVuId: 'h1' },
        { vuViecCode: 'PDV-1', branchExternalId: 'B1' },
      ],
      order: { updatedAt: 'DESC' },
    });
  });

  it('không có lãi gộp thì chi phí 0, không lấy cột chi phí của V1', async () => {
    const { m } = make(null);
    await expect(
      resolveLegacyCaseCost(m, { ...v1, chiPhi: 900 } as never, null),
    ).resolves.toBe(0);
  });

  it.each([
    [{ cost: '700.00', overrides: { cost: {} } }, 700],
    [{ cost: null, overrides: { status: {} } }, 0],
  ])('phiếu sửa đè ở V2 lấy số đang lưu (%j)', async (stored, expected) => {
    const { m, findOne } = make(grossProfit);
    await expect(resolveLegacyCaseCost(m, v1, stored)).resolves.toBe(expected);
    expect(findOne).not.toHaveBeenCalled();
  });
});
