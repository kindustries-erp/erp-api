import { AbstractCashflowVoucherCommandService } from '@/v2/core/data/cashflow-vouchers';
import { CashflowVoucherGarage } from '../entities/cashflow-voucher-garage.entity';
import { CashflowVoucherGarageCommandService } from './cashflow-voucher-garage-command.service';

describe('CashflowVoucherGarageCommandService', () => {
  it('kế thừa lệnh lõi, trỏ đúng bảng phiếu garage và dùng bộ sinh mã garage', () => {
    const codes = { next: jest.fn() };
    const svc = new CashflowVoucherGarageCommandService(codes as never);
    expect(svc).toBeInstanceOf(AbstractCashflowVoucherCommandService);
    const inner = svc as unknown as Record<string, unknown>;
    expect(inner.voucherTarget).toBe(CashflowVoucherGarage);
    expect(inner.codes).toBe(codes);
  });

  it('mặc định payerType KH cho phiếu garage (lõi không đặt)', async () => {
    const codes = { next: jest.fn(async () => 'PT-GARA-261210-001') };
    const svc = new CashflowVoucherGarageCommandService(codes as never);
    const repo = {
      create: (r: Record<string, unknown>) => ({ ...r }),
      exists: async () => false,
      save: async (r: Record<string, unknown>) => r,
    };
    const query = jest.fn(async () => []);
    const manager = { getRepository: () => repo, query } as never;
    const base = {
      voucherType: 'RECEIPT' as const,
      transDate: '2026-12-10',
      amount: 100,
    };
    expect(await svc.create(manager, base)).toMatchObject({
      payerType: 'KH',
      branchIds: [],
    });
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('pg_advisory_xact_lock'),
      ['PT-GARA'],
    );
    expect(
      await svc.create(manager, { ...base, payerType: 'BH', branchId: 'B1' }),
    ).toMatchObject({ payerType: 'BH', branchId: 'B1', branchIds: ['B1'] });
  });
});
