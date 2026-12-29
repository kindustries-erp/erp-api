import { CashflowVoucherGarageCommandService } from './cashflow-voucher-garage-command.service';
import { GarageAllocationSyncService } from './garage-allocation-sync.service';
import { GarageDebtSettlementService } from './garage-debt-settlement.service';
import { GarageDebtsFlowService } from './garage-debts-flow.service';
import { GarageVoucherAllocationService } from './garage-voucher-allocation.service';
import { GarageVoucherCaseSplitService } from './garage-voucher-case-split.service';
import {
  memoryIdempotency,
  noNetting,
  voucherCommands,
} from '../testing/voucher-flow.testing';
import { createInMemoryLedger } from '../testing/in-memory-ledger.testing';

/** KINDU-4962: dòng nợ thường bị VOID còn phân bổ hiệu lực thì tiền không được kẹt trên dòng đã hủy. */
function setup() {
  const db = createInMemoryLedger();
  const settlement = new GarageDebtSettlementService();
  const projector = { projectCase: jest.fn().mockResolvedValue({}) };
  const alloc = new GarageVoucherAllocationService(
    settlement,
    projector as never,
    new GarageVoucherCaseSplitService(),
  );
  const sync = new GarageAllocationSyncService(
    projector as never,
    settlement,
    alloc,
  );
  const service = new GarageDebtsFlowService(
    db.dataSource,
    { publish: jest.fn().mockResolvedValue(undefined) } as never,
    memoryIdempotency(),
    noNetting(),
    new CashflowVoucherGarageCommandService({
      next: async () => `PC-${Math.random()}`,
    } as never),
    alloc,
    sync,
    { upsertFromVoucher: jest.fn().mockResolvedValue(undefined) } as never,
    new GarageVoucherCaseSplitService(),
  );
  const flow = voucherCommands(service);
  db.seedCase();
  const supplier = (partyKey = '') =>
    db.seedDebt({
      direction: 'PAYABLE',
      partyType: 'SUPPLIER',
      partyKey,
      originalAmount: 500,
    });
  const pay = (amount: number) =>
    flow.recordVoucher(
      'B1',
      {
        voucherType: 'PAYMENT',
        status: 'PAID',
        amount,
        transDate: '2026-12-17',
        caseId: 'case-1',
        paymentMethod: 'Tiền mặt',
        paymentContent: '9. Phụ tùng / vật tư',
      },
      'u1',
    );
  const resync = () =>
    db.dataSource.transaction((m) => sync.syncCase(m, 'case-1'));
  const liveOn = (debtId: string) =>
    db
      .allocations()
      .filter((a) => a.debtId === debtId && !a.reversedAt && !a.reversalOfId)
      .reduce((t, a) => t + Number(a.amount), 0);
  return { db, settlement, pay, resync, supplier, liveOn };
}

describe('GarageAllocationSyncService: dòng nợ thường bị VOID', () => {
  it('phiếu nhập trên V2: đảo phân bổ trên dòng VOID, chia lại vào dòng còn hiệu lực', async () => {
    const t = setup();
    const voided = t.supplier();
    await t.pay(300);
    expect(t.liveOn(voided.id)).toBe(300);

    voided.status = 'VOID';
    const live = t.supplier('NCC-2');
    await t.resync();

    expect(t.liveOn(voided.id)).toBe(0);
    expect(Number(voided.settledAmount)).toBe(0);
    expect(t.liveOn(live.id)).toBe(300);
  });

  it('không còn dòng nào hiệu lực: tiền rời dòng VOID, không còn treo trên sổ nợ', async () => {
    const t = setup();
    const voided = t.supplier();
    await t.pay(300);
    voided.status = 'VOID';
    await t.resync();

    expect(t.liveOn(voided.id)).toBe(0);
    expect(Number(voided.settledAmount)).toBe(0);
  });

  it('phân bổ LEGACY trên dòng VOID cũng được đảo', async () => {
    const t = setup();
    const voided = t.supplier();
    await t.db.dataSource.transaction(async (m) => {
      const out = await t.settlement.apply(m, {
        debtId: voided.id,
        sourceType: 'MANUAL',
        sourceId: 'S-1',
        amount: 200,
        idempotencyKey: 'legacy:old:1',
        allowOverpay: true,
      });
      (out.allocation as unknown as { origin: string }).origin = 'LEGACY';
    });
    voided.status = 'VOID';
    await t.resync();

    expect(t.liveOn(voided.id)).toBe(0);
    expect(Number(voided.settledAmount)).toBe(0);
  });

  it('dòng không VOID thì giữ nguyên phân bổ', async () => {
    const t = setup();
    const debt = t.supplier();
    await t.pay(300);
    await t.resync();
    expect(t.liveOn(debt.id)).toBe(300);
  });
});
