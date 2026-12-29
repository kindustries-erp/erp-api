import { CaseGarage } from '../../cases-garage/entities/case-garage.entity';
import { DebtGarage } from '../entities/debt-garage.entity';
import { createInMemoryLedger } from '../testing/in-memory-ledger.testing';
import {
  memoryIdempotency,
  noNetting,
  voucherCommands,
} from '../testing/voucher-flow.testing';
import { CashflowVoucherGarageCommandService } from './cashflow-voucher-garage-command.service';
import { GarageAllocationSyncService } from './garage-allocation-sync.service';
import { GarageDebtSettlementService } from './garage-debt-settlement.service';
import { GarageDebtsFlowService } from './garage-debts-flow.service';
import { GarageVoucherAllocationService } from './garage-voucher-allocation.service';
import { GarageVoucherCaseSplitService } from './garage-voucher-case-split.service';

/** Ghi lại thứ tự khóa phiếu dịch vụ và lần đầu đụng khoản nợ của từng lệnh. */
function setup() {
  const db = createInMemoryLedger();
  const log: string[] = [];
  const manager = db.manager as unknown as {
    getRepository: (e: unknown) => Record<string, (o?: never) => unknown>;
  };
  const real = manager.getRepository;
  manager.getRepository = (entity) => {
    const repo = real(entity);
    if (entity === DebtGarage) log.push('nợ');
    if (entity !== CaseGarage) return repo;
    return {
      ...repo,
      find: (options?: never) => {
        if ((options as { lock?: unknown } | undefined)?.lock)
          log.push('khóa phiếu DV');
        return repo.find(options);
      },
    };
  };
  const settlement = new GarageDebtSettlementService();
  const projector = {
    projectCase: () => (log.push('nợ'), Promise.resolve({})),
  } as never;
  const splits = new GarageVoucherCaseSplitService();
  const alloc = new GarageVoucherAllocationService(
    settlement,
    projector,
    splits,
  );
  const flow = voucherCommands(
    new GarageDebtsFlowService(
      db.dataSource,
      { publish: () => Promise.resolve() } as never,
      memoryIdempotency(),
      noNetting(),
      new CashflowVoucherGarageCommandService({
        next: () => Promise.resolve('PT-1'),
      } as never),
      alloc,
      new GarageAllocationSyncService(projector, settlement, alloc),
      { upsertFromVoucher: () => Promise.resolve() } as never,
      splits,
    ),
  );
  db.seedCase();
  db.seedDebt({});
  return { flow, log };
}

const receipt = {
  voucherType: 'RECEIPT' as const,
  amount: 300,
  transDate: '2026-12-28',
  caseId: 'case-1',
  paymentMethod: 'Tiền mặt',
  paymentContent: '2. Tất toán',
};

describe('thứ tự khóa của lệnh thu chi garage', () => {
  it('tạo, sửa và hủy phiếu đều khóa phiếu dịch vụ trước khoản nợ', async () => {
    const { flow, log } = setup();
    const first = () => log.splice(0)[0];
    const { id } = await flow.recordVoucher('B1', receipt, 'u1');
    expect(first()).toBe('khóa phiếu DV');
    await flow.updateVoucher('B1', id, { amount: 200 }, 'u1');
    expect(first()).toBe('khóa phiếu DV');
    await flow.changeVoucherStatus('B1', id, 'CANCELLED', 'u1');
    expect(first()).toBe('khóa phiếu DV');
  });
});
