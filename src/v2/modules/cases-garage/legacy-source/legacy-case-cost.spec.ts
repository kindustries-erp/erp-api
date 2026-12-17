import type { EntityManager } from 'typeorm';
import { resolveLegacyCasePayable } from './legacy-case-cost';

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

const amountOf = async (...args: Parameters<typeof resolveLegacyCasePayable>) =>
  (await resolveLegacyCasePayable(...args)).amount;

const withCommissionEntry = {
  ...grossProfit,
  chiPhi: '600',
  rawData: {
    journal_items: [
      ...grossProfit.rawData.journal_items,
      { TaiKhoanNoCode: '1543', ChiPhi: 100 },
    ],
  },
};
const brokerCase = {
  ...v1,
  rawData: { TienHoaHongMoiGioi: 100, TienFeedback: 90 },
};

describe('resolveLegacyCasePayable', () => {
  it('chiết khấu TK521 không phải chi phí', async () => {
    const { m } = make(grossProfit);
    await expect(amountOf(m, v1, null)).resolves.toBe(380);
  });

  it('tính lại từ lãi gộp dù cột đang lưu còn số cũ', async () => {
    const { m } = make(grossProfit);
    await expect(
      amountOf(m, v1, {
        cost: null,
        kgara_commission_amount: 0,
        overrides: {},
      }),
    ).resolves.toBe(380);
  });

  it('HH chung không vào phải trả dù đã cộng vào chi phí', async () => {
    const { m } = make(grossProfit);
    await expect(
      amountOf(m, { ...v1, rawData: { TienFeedback: 90 } }, null),
    ).resolves.toBe(380);
  });

  it('tìm lãi gộp theo mã hồ sơ hoặc số chứng từ cùng đơn vị, lấy dòng mới nhất', async () => {
    const { m, findOne } = make(null);
    await resolveLegacyCasePayable(m, v1, null);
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
      amountOf(m, { ...v1, chiPhi: 900 } as never, null),
    ).resolves.toBe(0);
  });

  it.each([
    // Sửa đè chi phí: số người dùng nhập, không tách gì.
    [
      {
        cost: '700.00',
        kgara_commission_amount: '90',
        overrides: { cost: {} },
      },
      700,
    ],
    // Chỉ sửa đè trạng thái: chi phí đang lưu đã gồm HH chung.
    [
      {
        cost: '470.00',
        kgara_commission_amount: '90',
        overrides: { status: {} },
      },
      380,
    ],
    [{ cost: null, kgara_commission_amount: 0, overrides: { status: {} } }, 0],
  ])('phiếu sửa đè ở V2 lấy số đang lưu (%j)', async (stored, expected) => {
    const { m, findOne } = make(grossProfit);
    await expect(amountOf(m, v1, stored)).resolves.toBe(expected);
    // Sửa đè chi phí thì không cần lãi gộp; sửa đè trạng thái vẫn đọc bút toán để tách hoa hồng.
    expect(findOne).toHaveBeenCalledTimes('cost' in stored.overrides ? 0 : 1);
  });

  it('TK 1543 khớp số trên phiếu thì tách hoa hồng khỏi phần của NCC', async () => {
    const { m } = make(withCommissionEntry);
    await expect(
      resolveLegacyCasePayable(m, brokerCase, null),
    ).resolves.toMatchObject({
      amount: 480,
      commissionLines: { assessor: 0, broker: 100 },
    });
  });

  it.each([
    ['sổ lệch số trên phiếu', withCommissionEntry, { TienHoaHongMoiGioi: 70 }],
    ['không có bút toán', null, { TienHoaHongMoiGioi: 100 }],
    ['phiếu không có hoa hồng', withCommissionEntry, {}],
  ])('%s thì không tách', async (_name, found, rawData) => {
    const { m } = make(found);
    const out = await resolveLegacyCasePayable(m, { ...v1, rawData }, null);
    expect(out.commissionLines).toBeNull();
  });

  it('sửa đè chi phí thì không tách hoa hồng', async () => {
    const { m } = make(withCommissionEntry);
    await expect(
      resolveLegacyCasePayable(m, brokerCase, {
        cost: '700.00',
        kgara_commission_amount: '90',
        overrides: { cost: {} },
      }),
    ).resolves.toEqual({
      amount: 700,
      commissionLines: null,
      journalItems: null,
    });
  });
});
