import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

import { assertGarageCommissionCase } from './garage-commission-voucher.guard';

describe('assertGarageCommissionCase', () => {
  const findOne = jest.fn();
  const manager = { findOne } as unknown as EntityManager;
  const voucher = (paymentContent: string, caseId = 'case-1') => ({
    voucherType: 'PAYMENT',
    paymentStatus: 'PAID',
    paymentContent,
    caseId,
  });

  beforeEach(() => {
    findOne.mockReset().mockResolvedValue({
      id: 'case-1',
      soChungTu: 'GR-PDV2610-0001',
      rawData: { TienHoaHongMoiGioi: 21875000, TienFeedback: 0 },
    });
  });

  it('nhận phiếu chi đúng loại hoa hồng, kể cả khi phiếu chưa hoàn thành', async () => {
    await expect(
      assertGarageCommissionCase(manager, voucher('6.1. HH môi giới')),
    ).resolves.toBeUndefined();
  });

  it.each(['6.2. HH giám định viên', '6.3. HH chung'])(
    'từ chối %s khi phiếu dịch vụ không có khoản đó',
    async (content) => {
      await expect(
        assertGarageCommissionCase(manager, voucher(content)),
      ).rejects.toThrow(BadRequestException);
    },
  );

  it('không đọc vụ việc với nội dung khác, phiếu thu hoặc phiếu hủy', async () => {
    await assertGarageCommissionCase(manager, voucher('4. HHBH'));
    await assertGarageCommissionCase(manager, {
      ...voucher('6.3. HH chung'),
      voucherType: 'RECEIPT',
    });
    await assertGarageCommissionCase(manager, {
      ...voucher('6.3. HH chung'),
      paymentStatus: 'CANCELLED',
    });

    expect(findOne).not.toHaveBeenCalled();
  });

  it('không kiểm lại khi nội dung và phiếu dịch vụ không đổi', async () => {
    const state = voucher('6.3. HH chung');

    await assertGarageCommissionCase(manager, state, { ...state });

    expect(findOne).not.toHaveBeenCalled();
  });

  it('kiểm lại khi đổi phiếu dịch vụ', async () => {
    await expect(
      assertGarageCommissionCase(
        manager,
        voucher('6.3. HH chung', 'case-2'),
        voucher('6.3. HH chung', 'case-1'),
      ),
    ).rejects.toThrow(BadRequestException);
  });
});
