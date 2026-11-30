import { NotFoundException } from '@nestjs/common';
import { CaseFinancialsQueryService } from './case-financials-query.service';

const item = {
  id: 'c1',
  caseCode: 'PS1',
  status: 'IN_PROGRESS',
  totalAmountWithTax: 1000,
  paidAmount: 700,
  outstandingAmount: null,
  overCollectedAmount: 0,
  customerReceivableAmount: 100,
  insurerReceivableAmount: 900,
  cost: null,
  payableAmount: null,
  unassignedCommissionAmount: 0,
  commissionPaidAmount: 50,
  supplierExcessAmount: 30,
  paidOutAmount: 200,
  remainingPayable: null,
  overPaidAmount: null,
  revenue: null,
  profit: null,
  margin: null,
  dataWarnings: ['SPLIT_MISMATCH'],
};

function makeService(found: boolean) {
  const detail = {
    findById: found
      ? jest.fn().mockResolvedValue(item)
      : jest.fn().mockRejectedValue(new NotFoundException()),
  };
  const legacy = {
    settlementDetails: jest
      .fn()
      .mockResolvedValue([
        { settlementType: 'RECEIPT', amount: 700, payerType: 'KH' },
      ]),
  };
  return {
    detail,
    legacy,
    service: new CaseFinancialsQueryService(detail as never, legacy as never),
  };
}

describe('CaseFinancialsQueryService', () => {
  it('số tổng lấy đúng từ chi tiết; chia theo người trả và tính tiền thực còn', async () => {
    const { service, detail } = makeService(true);
    const res = await service.summary('b1', 'c1');
    expect(detail.findById).toHaveBeenCalledWith('b1', 'c1');
    expect(res.receivable).toMatchObject({
      total: 1000,
      paid: 700,
      outstanding: null,
      checkPayer: true,
    });
    expect(res.receivable.payers.map((p) => p.collected)).toEqual([700, 0]);
    expect(res.payable).toEqual({
      cost: null,
      amount: null,
      paidOut: 200,
      commissionPaid: 50,
      supplierExcess: 30,
      remaining: null,
      overPaid: null,
    });
    // Thực thu 700, thực chi 200 tính đã trả cộng 30 chi vượt phần NCC
    expect(res.cashBalance).toBe(470);
    expect(res.dataWarnings).toEqual(['SPLIT_MISMATCH']);
  });

  it('settlements trả items kèm pagination', async () => {
    const { service } = makeService(true);
    const res = await service.settlements(undefined, 'c1');
    expect(res.items).toHaveLength(1);
    expect(res.pagination.total).toBe(1);
  });

  it('vụ việc không xem được (khác chi nhánh, đã xóa) thì không đọc cấn trừ', async () => {
    const { service, legacy } = makeService(false);
    await expect(service.summary('b2', 'c1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(service.settlements('b2', 'c1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(legacy.settlementDetails).not.toHaveBeenCalled();
  });

  it('grossProfit: chưa ghi nhận chi phí thì để trống và không đọc bút toán', async () => {
    const { service, legacy } = makeService(true);
    const journalItems = jest.fn();
    Object.assign(legacy, { journalItems });
    await expect(service.grossProfit('b1', 'c1')).resolves.toMatchObject({
      revenue: null,
      profit: null,
      discount: null,
      costBreakdown: null,
    });
    expect(journalItems).not.toHaveBeenCalled();
  });

  it('grossProfit: phiếu hoàn thành giữ số của chi tiết, tách chi phí theo bút toán', async () => {
    const { service, legacy, detail } = makeService(true);
    detail.findById.mockResolvedValue({
      ...item,
      status: 'COMPLETED',
      revenue: 970,
      cost: 150,
      payableAmount: 150,
      profit: 820,
      margin: 84.5,
    });
    Object.assign(legacy, {
      journalItems: jest.fn().mockResolvedValue([
        { TaiKhoanNoCode: '1541', ChiPhi: 150 },
        { TaiKhoanNoCode: '521', ChiPhi: 30 },
      ]),
    });
    const res = await service.grossProfit('b1', 'c1');
    expect(res).toMatchObject({
      revenue: 970,
      cost: 150,
      profit: 820,
      discount: 30,
      costBreakdown: { parts: 150, other: 0, unreconciled: 0 },
      commissionSplit: null,
    });
  });

  it('grossProfit: tách TK 1543 thành giám định viên và môi giới khi sổ khớp phiếu', async () => {
    const { service, legacy, detail } = makeService(true);
    detail.findById.mockResolvedValue({
      ...item,
      status: 'COMPLETED',
      revenue: 970,
      cost: 590,
      payableAmount: 500,
      profit: 380,
      quoteDetail: {
        insurerCommissionAmount: 200,
        brokerCommissionAmount: 300,
      },
    });
    Object.assign(legacy, {
      journalItems: jest
        .fn()
        .mockResolvedValue([{ TaiKhoanNoCode: '1543', ChiPhi: 500 }]),
    });
    await expect(service.grossProfit('b1', 'c1')).resolves.toMatchObject({
      costBreakdown: {
        commission: 500,
        generalCommission: 90,
        unreconciled: 0,
      },
      commissionSplit: { assessor: 200, broker: 300 },
    });
  });

  it('grossProfit: ngoài quyền thì không đọc bút toán', async () => {
    const { service, legacy } = makeService(false);
    const journalItems = jest.fn();
    Object.assign(legacy, { journalItems });
    await expect(service.grossProfit('b2', 'c1')).rejects.toThrow();
    expect(journalItems).not.toHaveBeenCalled();
  });
});
