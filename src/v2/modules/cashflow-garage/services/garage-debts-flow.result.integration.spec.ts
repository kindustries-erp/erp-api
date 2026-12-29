import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';

import type { FlowCommandMeta } from '@/v2/core/flows/base';

import { createInMemoryLedger } from '../testing/in-memory-ledger.testing';
import { memoryIdempotency, noNetting } from '../testing/voucher-flow.testing';
import { CashflowVoucherGarageCommandService } from './cashflow-voucher-garage-command.service';
import { GarageAllocationSyncService } from './garage-allocation-sync.service';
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
  const alloc = new GarageVoucherAllocationService(
    settlement,
    projector as never,
    splits,
  );
  const netting = noNetting();
  const flow = new GarageDebtsFlowService(
    db.dataSource,
    events as never,
    memoryIdempotency(),
    netting,
    new CashflowVoucherGarageCommandService({
      next: () => Promise.resolve(`PT-${Math.random()}`),
    } as never),
    alloc,
    new GarageAllocationSyncService(projector as never, settlement, alloc),
    { upsertFromVoucher: jest.fn().mockResolvedValue(undefined) } as never,
    splits,
  );
  for (const id of ['case-1', 'case-2']) db.seedCase({ id });
  db.v2Cases().forEach((c) => (c.caseCode = `GR-${c.id}`));
  const debt = (caseId: string) =>
    db.seedDebt({ caseId, sourceId: caseId, partyName: 'Khách A' }).id;
  const ids = [debt('case-1'), debt('case-2')];
  /** Phạm vi từng lệnh giao cho phần cấn sao kê. */
  const scopes = () =>
    (netting as { around: jest.Mock }).around.mock.calls.map(
      (call: unknown[]) => call[2],
    );
  return { db, events, flow, ids, netting, scopes };
}

const meta = (over: Partial<FlowCommandMeta> = {}): FlowCommandMeta => ({
  actorId: 'u1',
  idempotencyKey: null,
  dryRun: false,
  note: null,
  ...over,
});

const receipt = (over: object = {}) => ({
  voucherType: 'RECEIPT' as const,
  amount: 300,
  transDate: '2026-12-18',
  caseId: 'case-1',
  paymentMethod: 'Tiền mặt',
  paymentContent: '2. Tất toán',
  ...over,
});

const balance = (id: string, caseId: string, used: number, adding: number) => ({
  ref: { type: 'DEBT_GARAGE', id, code: `GR-${caseId} - Khách A` },
  total: 1000,
  used,
  adding,
  remaining: 1000 - used - adding,
});

describe('lệnh phiếu garage trả FlowResult', () => {
  it('tạo, sửa, hủy: balances là số dư nợ sau lệnh, adding âm khi trả lại', async () => {
    const { flow, ids } = setup();
    const created = await flow.recordVoucher('B1', receipt(), meta());
    expect(created).toMatchObject({
      operation: 'garage-voucher.create',
      dryRun: false,
      replayed: false,
      data: { status: 'PAID', direction: 'IN', amount: 300 },
      balances: [balance(ids[0], 'case-1', 0, 300)],
      issues: [],
    });
    const id = created.data!.id;

    const more = await flow.recordVoucher(
      'B1',
      receipt({ amount: 100 }),
      meta(),
    );
    expect(more.balances).toEqual([balance(ids[0], 'case-1', 300, 100)]);

    const updated = await flow.updateVoucher('B1', id, { amount: 500 }, meta());
    expect(updated.operation).toBe('garage-voucher.update');
    expect(updated.balances).toEqual([balance(ids[0], 'case-1', 400, 200)]);

    const cancelled = await flow.changeVoucherStatus(
      'B1',
      id,
      'CANCELLED',
      meta({ note: 'nhập trùng' }),
    );
    expect(cancelled.operation).toBe('garage-voucher.cancel');
    expect(cancelled.balances).toEqual([balance(ids[0], 'case-1', 600, -500)]);
  });

  it('đổi phiếu dịch vụ: trả số dư của cả phiếu cũ và phiếu mới', async () => {
    const { flow, ids } = setup();
    const { data } = await flow.recordVoucher('B1', receipt(), meta());
    const moved = await flow.updateVoucher(
      'B1',
      data!.id,
      { caseId: 'case-2' },
      meta(),
    );
    expect(moved.balances).toEqual([
      balance(ids[0], 'case-1', 300, -300),
      balance(ids[1], 'case-2', 0, 300),
    ]);
  });

  it('phiếu không gắn phiếu dịch vụ: balances rỗng', async () => {
    const { flow } = setup();
    const out = await flow.recordVoucher(
      'B1',
      receipt({ caseId: undefined }),
      meta(),
    );
    expect(out.balances).toEqual([]);
  });

  it('lý do hủy lưu ở extraData, giữ các khóa đang có', async () => {
    const { db, flow } = setup();
    const { data } = await flow.recordVoucher('B1', receipt(), meta());
    db.vouchers()[0].extraData = { reconBatchId: 'rb1' };
    await flow.changeVoucherStatus(
      'B1',
      data!.id,
      'CANCELLED',
      meta({ note: 'nhập trùng' }),
    );
    expect(db.vouchers()[0].extraData).toEqual({
      reconBatchId: 'rb1',
      statusNote: 'nhập trùng',
    });
  });

  it('gửi lại cùng khóa: trả kết quả cũ, không trừ nợ lần hai; khác nội dung thì 409', async () => {
    const { db, events, flow } = setup();
    const key = meta({ idempotencyKey: 'k1' });
    const first = await flow.recordVoucher('B1', receipt(), key);
    const again = await flow.recordVoucher('B1', receipt(), key);
    expect(again).toEqual({ ...first, replayed: true });
    expect(db.vouchers()).toHaveLength(1);
    expect(db.debts()[0].settledAmount).toBe('300.00');
    expect(events.publish).toHaveBeenCalledTimes(1);
    await expect(
      flow.recordVoucher('B1', receipt({ amount: 1 }), key),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('chạy thử: có số dư dự kiến nhưng không ghi phiếu, không trừ nợ, không phát sự kiện', async () => {
    const { db, events, flow, ids } = setup();
    const out = await flow.recordVoucher(
      'B1',
      receipt(),
      meta({ dryRun: true, idempotencyKey: 'k1' }),
    );
    expect(out).toMatchObject({
      dryRun: true,
      balances: [balance(ids[0], 'case-1', 0, 300)],
    });
    expect(db.vouchers()).toHaveLength(0);
    expect(db.allocations()).toHaveLength(0);
    expect(db.debts()[0].settledAmount).toBe('0.00');
    expect(events.publish).not.toHaveBeenCalled();
  });

  it('vi phạm luật nhập phiếu: ghi thật 400 kèm issues, chạy thử trả issues và data null', async () => {
    const { db, flow } = setup();
    const wrong = receipt({ paymentContent: '9. Phụ tùng / vật tư' });
    const issues = [
      expect.objectContaining({
        code: 'VOUCHER_RULE',
        severity: 'error',
        message: expect.stringContaining('không dùng cho phiếu thu') as string,
      }),
    ];
    const error = await flow
      .recordVoucher('B1', wrong, meta())
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BadRequestException);
    expect((error as BadRequestException).getResponse()).toMatchObject({
      issues,
    });
    await expect(
      flow.recordVoucher('B1', wrong, meta({ dryRun: true })),
    ).resolves.toMatchObject({ data: null, balances: [], issues });
    expect(db.vouchers()).toHaveLength(0);
  });

  it('không tìm thấy phiếu: 404 cả khi chạy thử', async () => {
    const { flow } = setup();
    await expect(
      flow.changeVoucherStatus('B1', 'x', 'PAID', meta({ dryRun: true })),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('tạo, sửa, hủy phiếu đều giao đủ chứng từ cho phần cấn sao kê', async () => {
    const { flow, scopes } = setup();
    const { data } = await flow.recordVoucher(undefined, receipt(), meta());
    const { id } = data!;
    await flow.updateVoucher(undefined, id, { amount: 200 }, meta());
    await flow.changeVoucherStatus(undefined, id, 'CANCELLED', meta());
    expect(scopes()).toEqual([
      {
        series: ['RECEIPT'],
        caseIds: ['case-1'],
        lineIds: [undefined],
        voucherIds: [null],
      },
      { caseIds: [undefined], lineIds: [undefined], voucherIds: [id] },
      { voucherIds: [id] },
    ]);
  });

  it('bước cấn sao kê lỗi thì phiếu và công nợ không được ghi', async () => {
    const { db, flow, netting } = setup();
    (netting as { around: jest.Mock }).around.mockImplementationOnce(
      async (_c: unknown, _m: unknown, _s: unknown, work: () => unknown) => {
        await work();
        throw new ConflictException('lỗi cấn');
      },
    );
    await expect(
      flow.recordVoucher(undefined, receipt(), meta()),
    ).rejects.toThrow('lỗi cấn');
    expect(db.vouchers()).toEqual([]);
  });
});
