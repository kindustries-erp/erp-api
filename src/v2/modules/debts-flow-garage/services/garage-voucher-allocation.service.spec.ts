import { FindOperator } from 'typeorm';
import { GarageVoucherCaseSplitService } from '../../cashflow-vouchers-garage/services/garage-voucher-case-split.service';
import type { EntityManager } from 'typeorm';
import type { CashflowVoucherGarage } from '../../cashflow-vouchers-garage/entities/cashflow-voucher-garage.entity';
import type { GarageDebtLedgerProjector } from '../../debts-garage/services/garage-debt-ledger.projector';
import type { GarageDebtSettlementService } from '../../debts-garage/services/garage-debt-settlement.service';
import { GarageVoucherAllocationService } from './garage-voucher-allocation.service';

const isNullOperator = (v: unknown) =>
  v instanceof FindOperator && v.type === 'isNull';

describe('GarageVoucherAllocationService – chỉ tính phân bổ còn hiệu lực', () => {
  const repo = { count: jest.fn(), find: jest.fn() };
  const manager = {
    getRepository: () => repo,
  } as unknown as EntityManager;
  const settlement = { reverse: jest.fn(), apply: jest.fn() };
  const service = new GarageVoucherAllocationService(
    settlement as unknown as GarageDebtSettlementService,
    { projectCase: jest.fn() } as unknown as GarageDebtLedgerProjector,
    new GarageVoucherCaseSplitService(),
  );
  beforeEach(() => jest.clearAllMocks());

  it('đảo: lọc reversedAt IS NULL (không lấy dòng đã đảo / dòng đảo)', async () => {
    repo.find.mockResolvedValue([{ id: 'a1' }]);
    await service.reverseForVoucher(manager, 'v1', null);
    const where = repo.find.mock.calls[0][0].where;
    expect(where.voucherId).toBe('v1');
    expect(isNullOperator(where.reversedAt)).toBe(true);
    expect(settlement.reverse).toHaveBeenCalledTimes(1);
  });

  it('đồng bộ: đếm phân bổ sống bằng IS NULL; hết phân bổ sống thì áp lại', async () => {
    repo.count.mockResolvedValue(0);
    const apply = jest.spyOn(service, 'applyForVoucher').mockResolvedValue(1);
    const voucher = {
      id: 'v1',
      caseId: 'c1',
      voucherType: 'RECEIPT',
      status: 'PAID',
      paymentContent: '1. KH thanh toán',
    } as unknown as CashflowVoucherGarage;
    await service.syncForVoucher(manager, voucher, null);
    expect(isNullOperator(repo.count.mock.calls[0][0].where.reversedAt)).toBe(
      true,
    );
    expect(apply).toHaveBeenCalledWith(manager, voucher, null);
  });
});
