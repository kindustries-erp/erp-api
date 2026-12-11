import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

import {
  assertGarageReceiptEvidence,
  receiptNeedsCheck,
} from './garage-receipt-evidence.guard';

const receipt = (over: Record<string, unknown> = {}) => ({
  voucherType: 'RECEIPT',
  paymentStatus: 'PAID',
  amount: 1000,
  caseId: 'case-1',
  ...over,
});

describe('receiptNeedsCheck', () => {
  it('chỉ kiểm phiếu thu đã thu của một vụ việc', () => {
    expect(receiptNeedsCheck(receipt())).toBe(true);
    expect(receiptNeedsCheck(receipt({ paymentStatus: 'APPROVED' }))).toBe(
      true,
    );
    expect(receiptNeedsCheck(receipt({ paymentStatus: 'EXPECTED' }))).toBe(
      false,
    );
    expect(receiptNeedsCheck(receipt({ paymentStatus: 'CANCELLED' }))).toBe(
      false,
    );
    expect(receiptNeedsCheck(receipt({ voucherType: 'PAYMENT' }))).toBe(false);
    expect(receiptNeedsCheck(receipt({ caseId: null }))).toBe(false);
  });

  it('sửa phiếu không đổi tiền, vụ việc, trạng thái thì không kiểm lại', () => {
    expect(receiptNeedsCheck(receipt(), receipt())).toBe(false);
    expect(receiptNeedsCheck(receipt({ amount: 2000 }), receipt())).toBe(true);
    expect(
      receiptNeedsCheck(receipt(), receipt({ paymentStatus: 'EXPECTED' })),
    ).toBe(true);
    expect(receiptNeedsCheck(receipt({ caseId: 'c2' }), receipt())).toBe(true);
  });
});

describe('assertGarageReceiptEvidence', () => {
  const query = jest.fn();
  const manager = { query } as unknown as EntityManager;
  beforeEach(() => query.mockReset());

  it('phiếu đã xuất hóa đơn, chưa có sao kê: từ chối', async () => {
    query.mockResolvedValueOnce([{}]);
    await expect(
      assertGarageReceiptEvidence(manager, receipt()),
    ).rejects.toThrow(BadRequestException);
  });

  it('phiếu không xuất hóa đơn: cho qua, chỉ ghi thu chi', async () => {
    query.mockResolvedValueOnce([]);
    await expect(
      assertGarageReceiptEvidence(manager, receipt()),
    ).resolves.toBeUndefined();
  });

  it('phiếu thu đã gắn sao kê: cho qua', async () => {
    query.mockResolvedValueOnce([{}]).mockResolvedValueOnce([{}]);
    await expect(
      assertGarageReceiptEvidence(
        manager,
        receipt({ paymentStatus: 'PAID' }),
        receipt({ paymentStatus: 'EXPECTED' }),
        'v1',
      ),
    ).resolves.toBeUndefined();
  });

  it('dự thu và phiếu hủy không đọc DB', async () => {
    await assertGarageReceiptEvidence(
      manager,
      receipt({ paymentStatus: 'EXPECTED' }),
    );
    expect(query).not.toHaveBeenCalled();
  });
});
