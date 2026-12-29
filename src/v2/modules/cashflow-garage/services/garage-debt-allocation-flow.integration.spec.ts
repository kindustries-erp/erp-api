import { ConflictException, NotFoundException } from '@nestjs/common';

import { type FlowCommandMeta, internalFlowMeta } from '@/v2/core/flows/base';

import { createInMemoryLedger } from '../testing/in-memory-ledger.testing';
import {
  memoryIdempotency,
  noNetting,
  voucherCommands,
} from '../testing/voucher-flow.testing';
import { CashflowVoucherGarageCommandService } from './cashflow-voucher-garage-command.service';
import { GarageAllocationSyncService } from './garage-allocation-sync.service';
import { GarageDebtAllocationFlowService } from './garage-debt-allocation-flow.service';
import { GarageDebtSettlementService } from './garage-debt-settlement.service';
import { GarageDebtsFlowService } from './garage-debts-flow.service';
import { GarageVoucherAllocationService } from './garage-voucher-allocation.service';
import { GarageVoucherCaseSplitService } from './garage-voucher-case-split.service';

function setup() {
  const db = createInMemoryLedger();
  const events = { publish: jest.fn().mockResolvedValue(undefined) };
  const settlement = new GarageDebtSettlementService();
  const projector = { projectCase: jest.fn().mockResolvedValue({}) };
  const splits = new GarageVoucherCaseSplitService();
  const vouchers = new CashflowVoucherGarageCommandService({
    next: () => Promise.resolve(`PT-${Math.random()}`),
  } as never);
  const alloc = new GarageVoucherAllocationService(
    settlement,
    projector as never,
    splits,
  );
  const flow = voucherCommands(
    new GarageDebtsFlowService(
      db.dataSource,
      { publish: jest.fn().mockResolvedValue(undefined) } as never,
      memoryIdempotency(),
      noNetting(),
      vouchers,
      alloc,
      new GarageAllocationSyncService(projector as never, settlement, alloc),
      { upsertFromVoucher: jest.fn().mockResolvedValue(undefined) } as never,
      splits,
    ),
  );
  const manual = new GarageDebtAllocationFlowService(
    db.dataSource,
    events as never,
    memoryIdempotency(),
    noNetting(),
    vouchers,
    settlement,
  );
  db.seedCase();
  db.v2Cases()[0].caseCode = 'GR-1';
  const debtId = db.seedDebt({ originalAmount: 500, partyName: 'Khách A' })
    .id as string;
  return { db, events, flow, manual, debtId };
}

const meta = (over: Partial<FlowCommandMeta> = {}): FlowCommandMeta => ({
  ...internalFlowMeta('u1'),
  ...over,
});
const key = (idempotencyKey: string) => meta({ idempotencyKey });

const balance = (id: string, used: number, adding: number) => ({
  ref: { type: 'DEBT_GARAGE', id, code: 'GR-1 - Khách A' },
  total: 500,
  used,
  adding,
  remaining: 500 - used - adding,
});

describe('phân bổ công nợ bằng tay trả FlowResult', () => {
  it('phân bổ rồi gửi lại cùng khóa: chỉ trừ nợ và phát sự kiện một lần', async () => {
    const { db, events, manual, debtId } = setup();
    const dto = { debtId, amount: 400 };
    const first = await manual.allocate('B1', dto, key('k1'));
    expect(first).toMatchObject({
      operation: 'garage-debt.allocate',
      dryRun: false,
      replayed: false,
      data: { debtId, amount: 400, sourceType: 'MANUAL' },
      balances: [balance(debtId, 0, 400)],
      issues: [],
    });
    const replay = await manual.allocate('B1', dto, key('k1'));
    expect(replay).toMatchObject({ replayed: true, data: first.data });
    expect(db.allocations()).toHaveLength(1);
    expect(events.publish).toHaveBeenCalledTimes(1);
    await expect(
      manual.allocate('B1', { debtId, amount: 1 }, key('k1')),
    ).rejects.toThrow(ConflictException);
  });

  it('vượt số dư: 400 kèm issues, không đổi nợ; cho phép thu dư thì ghi', async () => {
    const { db, manual, debtId } = setup();
    await manual.allocate('B1', { debtId, amount: 400 }, key('k1'));
    const dto = { debtId, amount: 300 };
    await expect(manual.allocate('B1', dto, key('k2'))).rejects.toMatchObject({
      status: 400,
      issues: [
        {
          code: 'ALLOCATION_RULE',
          message: 'Phân bổ 300 vượt số dư còn lại 100',
        },
      ],
    });
    expect(db.debts()[0]).toMatchObject({
      balanceAmount: '100.00',
      settledAmount: '400.00',
    });
    const over = await manual.allocate(
      'B1',
      { ...dto, allowOverpay: true },
      key('k2'),
    );
    expect(over.balances).toEqual([balance(debtId, 400, 300)]);
  });

  it('chạy thử: không ghi, không phát, không giữ khóa; vượt số dư thì thấy số vượt', async () => {
    const { db, events, manual, debtId } = setup();
    const dry = meta({ idempotencyKey: 'k1', dryRun: true });
    const ok = await manual.allocate('B1', { debtId, amount: 400 }, dry);
    expect(ok).toMatchObject({
      dryRun: true,
      balances: [balance(debtId, 0, 400)],
      issues: [],
    });
    const over = await manual.allocate('B1', { debtId, amount: 600 }, dry);
    expect(over).toMatchObject({
      data: null,
      balances: [balance(debtId, 0, 600)],
      issues: [{ code: 'ALLOCATION_RULE' }],
    });
    expect(db.allocations()).toHaveLength(0);
    expect(db.debts()[0]).toMatchObject({ settledAmount: '0.00' });
    expect(events.publish).not.toHaveBeenCalled();
    const real = await manual.allocate(
      'B1',
      { debtId, amount: 400 },
      key('k1'),
    );
    expect(real.replayed).toBe(false);
    // Chạy thử lại bằng khóa đã ghi thật vẫn tính trên số dư hiện tại.
    const again = await manual.allocate('B1', { debtId, amount: 100 }, dry);
    expect(again.balances).toEqual([balance(debtId, 400, 100)]);
  });

  it('khoản nợ, phân bổ khác chi nhánh: 404, cả khi chạy thử', async () => {
    const { manual, debtId } = setup();
    await expect(
      manual.allocate('B2', { debtId, amount: 10 }, meta({ dryRun: true })),
    ).rejects.toThrow(NotFoundException);
    const { data } = await manual.allocate(
      'B1',
      { debtId, amount: 10 },
      meta(),
    );
    await expect(
      manual.reverseAllocation('B2', data!.id, meta()),
    ).rejects.toThrow(NotFoundException);
  });

  it('phân bổ từ phiếu: chỉ phiếu PAID, tổng không vượt số tiền phiếu', async () => {
    const { flow, manual, debtId } = setup();
    const pending = await flow.recordVoucher(
      'B1',
      {
        voucherType: 'RECEIPT',
        amount: 300,
        transDate: '2026-12-18',
        paymentMethod: 'Tiền mặt',
        paymentContent: '2. Tất toán',
        status: 'PENDING',
      },
      null,
    );
    const from = (amount: number) =>
      manual.allocate('B1', { debtId, amount, voucherId: pending.id }, meta());
    await expect(from(100)).rejects.toThrow('Chỉ phân bổ từ phiếu đã thu chi');
    await flow.changeVoucherStatus('B1', pending.id, 'PAID', null);
    await from(200);
    await expect(from(200)).rejects.toThrow(
      'Tổng phân bổ vượt số tiền của phiếu',
    );
  });

  it('đảo bằng đúng khóa đã dùng khi phân bổ: trả lại nợ, gửi lại không đảo lần hai', async () => {
    const { db, manual, debtId } = setup();
    const { data } = await manual.allocate(
      'B1',
      { debtId, amount: 400 },
      key('k1'),
    );
    const id = data!.id;
    const tried = await manual.reverseAllocation(
      'B1',
      id,
      meta({ dryRun: true }),
    );
    expect(tried.balances).toEqual([balance(debtId, 400, -400)]);
    expect(db.debts()[0]).toMatchObject({ settledAmount: '400.00' });

    const reversed = await manual.reverseAllocation('B1', id, key('k1'));
    expect(reversed).toMatchObject({
      operation: 'garage-debt.reverse',
      replayed: false,
      balances: [balance(debtId, 400, -400)],
    });
    const replay = await manual.reverseAllocation('B1', id, key('k1'));
    expect(replay.replayed).toBe(true);
    expect(db.debts()[0]).toMatchObject({
      settledAmount: '0.00',
      balanceAmount: '500.00',
    });
    await expect(manual.reverseAllocation('B1', id, key('k2'))).rejects.toThrow(
      ConflictException,
    );
  });
});
