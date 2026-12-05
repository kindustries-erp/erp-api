import { BadRequestException } from '@nestjs/common';
import { CashflowVoucherCaseSplitGarage } from '../../cashflow-vouchers-garage/entities/cashflow-voucher-case-split-garage.entity';
import { CashflowVoucherGarageCommandService } from '../../cashflow-vouchers-garage/services/cashflow-voucher-garage-command.service';
import { GarageVoucherCaseSplitService } from '../../cashflow-vouchers-garage/services/garage-voucher-case-split.service';
import { GarageDebtSettlementService } from '../../debts-garage/services/garage-debt-settlement.service';
import { LegacyAllocationSyncService } from '../legacy/legacy-allocation-sync.service';
import { LegacyKgaraMirrorService } from '../legacy/legacy-kgara-mirror.service';
import { createInMemoryLedger } from '../testing/in-memory-ledger.testing';
import { GarageDebtsFlowService } from './garage-debts-flow.service';
import { GarageVoucherAllocationService } from './garage-voucher-allocation.service';

/** Phiếu thu chi cấn trừ nhiều phiếu DV: luồng thật trên DB giả (3 vụ việc). */
function setup() {
  const db = createInMemoryLedger();
  const events = { publish: jest.fn().mockResolvedValue(undefined) };
  const settlement = new GarageDebtSettlementService();
  const projector = {
    projectCase: jest.fn().mockResolvedValue({ upserted: 0, voided: 0 }),
  };
  const splits = new GarageVoucherCaseSplitService();
  const alloc = new GarageVoucherAllocationService(
    settlement,
    projector as never,
    splits,
  );
  const vouchers = new CashflowVoucherGarageCommandService({
    next: async () => `PT-${Date.now()}-${Math.random()}`,
  } as never);
  const hub = { handleCashflowSettled: jest.fn().mockResolvedValue({}) };
  const flow = new GarageDebtsFlowService(
    db.dataSource,
    events as never,
    vouchers,
    alloc,
    new LegacyKgaraMirrorService(hub as never, splits),
    new LegacyAllocationSyncService(projector as never, settlement),
    { upsertFromVoucher: jest.fn().mockResolvedValue(undefined) } as never,
    splits,
  );
  for (const id of ['case-1', 'case-2', 'case-3']) db.seedCase({ id });
  return { db, events, flow };
}

const balanceOf = (
  db: ReturnType<typeof createInMemoryLedger>,
  caseId: string,
) =>
  db
    .debts()
    .filter((d) => d.caseId === caseId)
    .reduce((s, d) => s + Number(d.balanceAmount), 0);

const receipt = (over: object = {}) => ({
  voucherType: 'RECEIPT' as const,
  amount: 500,
  transDate: '2026-12-05',
  paymentMethod: 'Tiền mặt',
  paymentContent: '2. Tất toán',
  caseSplits: [
    { caseId: 'case-1', amount: 200 },
    { caseId: 'case-2', amount: 300 },
  ],
  ...over,
});

describe('phiếu thu chi cấn trừ nhiều phiếu DV (integration, DB giả)', () => {
  it('phiếu thu chia 2 phiếu DV: công nợ mỗi phiếu DV giảm đúng phần chia, caseId = phiếu DV đầu', async () => {
    const { db, flow, events } = setup();
    db.seedDebt({ caseId: 'case-1', sourceId: 'case-1', originalAmount: 1000 });
    db.seedDebt({ caseId: 'case-2', sourceId: 'case-2', originalAmount: 1000 });
    const v = await flow.recordVoucher('B1', receipt(), 'u1');
    expect(v.caseId).toBe('case-1');
    expect(balanceOf(db, 'case-1')).toBe(800);
    expect(balanceOf(db, 'case-2')).toBe(700);
    expect(db.rows(CashflowVoucherCaseSplitGarage)).toHaveLength(2);
    expect(events.publish).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: { caseIds: ['case-1', 'case-2'] },
      }),
    );
  });

  it('phần chưa chia không trừ vào phiếu DV nào', async () => {
    const { db, flow } = setup();
    db.seedDebt({ caseId: 'case-1', sourceId: 'case-1', originalAmount: 1000 });
    db.seedDebt({ caseId: 'case-2', sourceId: 'case-2', originalAmount: 1000 });
    await flow.recordVoucher('B1', receipt({ amount: 900 }), null);
    expect(balanceOf(db, 'case-1') + balanceOf(db, 'case-2')).toBe(1500);
  });

  it('phiếu chi chia 2 phiếu DV: PAID thì trừ phải trả NCC từng phiếu DV', async () => {
    const { db, flow } = setup();
    for (const caseId of ['case-1', 'case-2'])
      db.seedDebt({
        caseId,
        sourceId: caseId,
        direction: 'PAYABLE',
        partyType: 'SUPPLIER',
        originalAmount: 400,
      });
    const v = await flow.recordVoucher(
      'B1',
      receipt({
        voucherType: 'PAYMENT',
        paymentContent: '9. Phụ tùng / vật tư',
        caseSplits: [
          { caseId: 'case-1', amount: 100 },
          { caseId: 'case-2', amount: 250 },
        ],
      }),
      null,
    );
    expect(db.allocations()).toHaveLength(0);
    await flow.changeVoucherStatus('B1', v.id, 'PAID', null);
    expect(balanceOf(db, 'case-1')).toBe(300);
    expect(balanceOf(db, 'case-2')).toBe(150);
  });

  it('sửa bộ chia: đảo phần cũ rồi áp lại; hủy phiếu trả lại hết', async () => {
    const { db, flow, events } = setup();
    for (const caseId of ['case-1', 'case-2', 'case-3'])
      db.seedDebt({ caseId, sourceId: caseId, originalAmount: 1000 });
    const v = await flow.recordVoucher('B1', receipt(), null);
    await flow.updateVoucher(
      'B1',
      v.id,
      {
        caseSplits: [
          { caseId: 'case-3', amount: 100 },
          { caseId: 'case-2', amount: 400 },
        ],
      },
      null,
    );
    expect(balanceOf(db, 'case-1')).toBe(1000);
    expect(balanceOf(db, 'case-2')).toBe(600);
    expect(balanceOf(db, 'case-3')).toBe(900);
    expect(db.vouchers()[0].caseId).toBe('case-3');
    expect(events.publish).toHaveBeenLastCalledWith(
      expect.objectContaining({
        payload: { caseIds: ['case-1', 'case-2', 'case-3'] },
      }),
    );
    await flow.changeVoucherStatus('B1', v.id, 'CANCELLED', null);
    for (const caseId of ['case-1', 'case-2', 'case-3'])
      expect(balanceOf(db, caseId)).toBe(1000);
  });

  it('mirror V1: mỗi phiếu DV một settlement đúng số tiền (id = dòng chia), tính lại đã thu từng vụ; sửa và hủy thì dọn', async () => {
    const { db, flow } = setup();
    for (const caseId of ['case-1', 'case-2', 'case-3'])
      db.seedDebt({ caseId, sourceId: caseId, originalAmount: 1000 });
    const v = await flow.recordVoucher('B1', receipt(), null);
    const splitIds = db
      .rows(CashflowVoucherCaseSplitGarage)
      .map((r) => r.id as string);
    const settled = () =>
      db
        .v1Settlements()
        .map((s) => [s.caseId, Number(s.amount), s.cashflowVoucherId])
        .sort();
    expect(settled()).toEqual([
      ['case-1', 200, v.id],
      ['case-2', 300, v.id],
    ]);
    expect(
      db
        .v1Settlements()
        .map((s) => s.id)
        .sort(),
    ).toEqual([...splitIds].sort());
    expect(db.v1Vouchers()[0].caseId).toBe('case-1');
    const paid = (id: string) =>
      db.cases().find((c) => c.id === id)?.tienDaThanhToan;
    expect([paid('case-1'), paid('case-2')]).toEqual([200, 300]);

    await flow.updateVoucher(
      'B1',
      v.id,
      { caseSplits: [{ caseId: 'case-3', amount: 500 }] },
      null,
    );
    expect(settled()).toEqual([['case-3', 500, v.id]]);
    expect([paid('case-1'), paid('case-2'), paid('case-3')]).toEqual([
      0, 0, 500,
    ]);

    await flow.changeVoucherStatus('B1', v.id, 'CANCELLED', null);
    expect(db.v1Settlements()).toHaveLength(0);
    expect(paid('case-3')).toBe(0);
  });

  it('chỉ đổi caseId khi đang chia: bỏ chia, cả phiếu vào phiếu DV mới', async () => {
    const { db, flow } = setup();
    for (const caseId of ['case-1', 'case-2', 'case-3'])
      db.seedDebt({ caseId, sourceId: caseId, originalAmount: 1000 });
    const v = await flow.recordVoucher('B1', receipt(), null);
    await flow.updateVoucher('B1', v.id, { caseId: 'case-3' }, null);
    expect(balanceOf(db, 'case-3')).toBe(500);
    expect(balanceOf(db, 'case-1') + balanceOf(db, 'case-2')).toBe(2000);
    expect(
      db.rows(CashflowVoucherCaseSplitGarage).filter((r) => !r.isDeleted),
    ).toHaveLength(0);
  });

  it('tổng chia vượt số tiền, hoặc giảm số tiền dưới tổng chia → 400, không ghi gì', async () => {
    const { db, flow } = setup();
    db.seedDebt({ caseId: 'case-1', sourceId: 'case-1', originalAmount: 1000 });
    await expect(
      flow.recordVoucher('B1', receipt({ amount: 499 }), null),
    ).rejects.toThrow(BadRequestException);
    expect(db.vouchers()).toHaveLength(0);
    const v = await flow.recordVoucher('B1', receipt(), null);
    await expect(
      flow.updateVoucher('B1', v.id, { amount: 400 }, null),
    ).rejects.toThrow(BadRequestException);
    expect(Number(db.vouchers()[0].amount)).toBe(500);
    await expect(
      flow.recordVoucher('B1', receipt({ caseId: 'case-3' }), null),
    ).rejects.toThrow(/caseId/);
  });
});
