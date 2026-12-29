import { BadRequestException } from '@nestjs/common';
import { CommissionSettlementGarage } from '../entities/commission-settlement-garage.entity';
import { OperatingExpenseGarage } from '../../operating-expenses-garage/entities/operating-expense-garage.entity';
import { CashflowVoucherCaseSplitGarage } from '../entities/cashflow-voucher-case-split-garage.entity';
import type { VoucherDebtLine } from '../helpers/voucher-debt-lines.rules';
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

/** Phiếu DV: vật tư kho 50, NCC N1 30, môi giới 20; khách 100, bảo hiểm 200. */
function setup() {
  const db = createInMemoryLedger();
  const settlement = new GarageDebtSettlementService();
  const projector = { projectCase: jest.fn().mockResolvedValue({}) };
  const splits = new GarageVoucherCaseSplitService();
  const alloc = new GarageVoucherAllocationService(
    settlement,
    projector as never,
    splits,
  );
  const sync = new GarageAllocationSyncService(
    projector as never,
    settlement,
    alloc,
  );
  const flow = voucherCommands(
    new GarageDebtsFlowService(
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
      splits,
    ),
  );
  db.seedCase({ tienCoThue: 1000, rawData: { TienHoaHongMoiGioi: '20' } });
  Object.assign(db.v2Cases()[0], { status: 'COMPLETED', overrides: {} });
  const payable = (partyType: string, originalAmount: number, partyKey = '') =>
    db.seedDebt({ direction: 'PAYABLE', partyType, partyKey, originalAmount });
  const debts = {
    stock: payable('SUPPLIER', 50),
    n1: payable('SUPPLIER', 30, 'N1'),
    broker: payable('COMMISSION_BROKER', 20),
    customer: db.seedDebt({ partyType: 'CUSTOMER', originalAmount: 100 }),
    insurer: db.seedDebt({ partyType: 'INSURER', originalAmount: 200 }),
  };
  const settled = () =>
    Object.fromEntries(
      Object.entries(debts).map(([k, d]) => [k, Number(d.settledAmount)]),
    );
  const save = (lines: VoucherDebtLine[], over: object = {}) => {
    const total = lines.reduce((s, l) => s + l.amount, 0);
    return flow.recordVoucher(
      'B1',
      {
        voucherType: 'PAYMENT',
        status: 'PAID',
        amount: total,
        transDate: '2026-12-27',
        paymentMethod: 'Tiền mặt',
        paymentContent: '9. Phụ tùng / vật tư',
        caseSplits: [{ caseId: 'case-1', amount: total, debtLines: lines }],
        ...over,
      },
      'u1',
    );
  };
  const resync = () =>
    db.dataSource.transaction((m) => sync.syncCase(m, 'case-1'));
  return { db, flow, debts, settled, save, resync };
}

const N1: VoucherDebtLine = {
  partyType: 'SUPPLIER',
  partyKey: 'N1',
  amount: 30,
};
const none = { stock: 0, n1: 0, broker: 0, customer: 0, insurer: 0 };

describe('phiếu thu chi trừ đúng khoản nợ đã chọn (integration, DB giả)', () => {
  it('chi cho NCC N1: vật tư kho không đổi; hủy phiếu thì nợ về như cũ', async () => {
    const { flow, save, settled } = setup();
    const v = await save([N1]);
    expect(settled()).toEqual({ ...none, n1: 30 });
    await flow.changeVoucherStatus('B1', v.id, 'CANCELLED', null);
    expect(settled()).toEqual(none);
  });

  it('phần Khác không trừ nợ, lưu lý do', async () => {
    const { db, save, settled } = setup();
    const v = await save([N1], { amount: 45, otherNote: 'Phí gửi xe' });
    expect(settled()).toEqual({ ...none, n1: 30 });
    expect(v.otherNote).toBe('Phí gửi xe');
    expect(db.vouchers()[0].otherNote).toBe('Phí gửi xe');
  });

  it('đồng ý chi quá: khoản đó dư đúng phần vượt, hủy thì về như cũ', async () => {
    const { db, flow, debts, save, settled, resync } = setup();
    const v = await save([{ ...N1, amount: 45, acceptOver: true }]);
    await resync();
    expect(settled()).toEqual({ ...none, n1: 45 });
    expect(Number(debts.n1.balanceAmount)).toBeLessThanOrEqual(0);
    // Xác nhận chỉ dùng cho lần lưu, không ghi vào phiếu.
    expect(db.rows(CashflowVoucherCaseSplitGarage)[0].debtLines).toEqual([
      { partyType: 'SUPPLIER', partyKey: 'N1', amount: 45 },
    ]);
    await flow.changeVoucherStatus('B1', v.id, 'CANCELLED', null);
    expect(settled()).toEqual(none);
  });

  it('phiếu chỉ có tiền khác của phiếu DV: không trừ nợ, vào giá vốn, hủy thì giá vốn mất theo', async () => {
    const { db, flow, save, settled, resync } = setup();
    const v = await save([], {
      amount: 20,
      caseSplits: [
        {
          caseId: 'case-1',
          amount: 0,
          otherAmount: 20,
          otherNote: 'Phí cẩu',
        },
      ],
    });
    await resync();
    expect(settled()).toEqual(none);
    const opex = () =>
      db.rows(OperatingExpenseGarage).filter((r) => !r.isDeleted);
    expect(opex()).toMatchObject([
      { categoryKey: 'CHI_NGOAI_PHIEU_DV', amount: '20.00' },
    ]);
    await flow.changeVoucherStatus('B1', v.id, 'CANCELLED', null);
    expect(opex()).toEqual([]);
  });

  it('trả NCC kèm tiền khác: nợ chỉ giảm phần NCC; sửa bỏ tiền khác thì giá vốn mất theo', async () => {
    const { db, flow, save, settled } = setup();
    const split = { caseId: 'case-1', amount: 30, debtLines: [N1] };
    const v = await save([N1], {
      amount: 50,
      caseSplits: [{ ...split, otherAmount: 20, otherNote: 'Phí cẩu' }],
    });
    expect(settled()).toEqual({ ...none, n1: 30 });
    await flow.updateVoucher(
      'B1',
      v.id,
      { amount: 30, caseSplits: [split] },
      null,
    );
    expect(settled()).toEqual({ ...none, n1: 30 });
    expect(db.rows(OperatingExpenseGarage).filter((r) => !r.isDeleted)).toEqual(
      [],
    );
  });

  it('thu cả khách và bảo hiểm trong một phiếu', async () => {
    const { save, settled } = setup();
    await save(
      [
        { partyType: 'CUSTOMER', amount: 40 },
        { partyType: 'INSURER', amount: 150 },
      ],
      { voucherType: 'RECEIPT', paymentContent: '1. KH thanh toán' },
    );
    expect(settled()).toEqual({ ...none, customer: 40, insurer: 150 });
  });

  it('chi hoa hồng bằng phiếu riêng 6.1', async () => {
    const { save, settled } = setup();
    await save([{ partyType: 'COMMISSION_BROKER', amount: 20 }], {
      paymentContent: '6.1. HH môi giới',
    });
    expect(settled()).toEqual({ ...none, broker: 20 });
  });

  it('phiếu chờ duyệt: chỉ trừ khi Đã chi, vẫn vào khoản đã chọn dù khoản đó đã hết nợ', async () => {
    const { flow, save, settled } = setup();
    const waiting = await save([N1], { status: 'PENDING' });
    expect(settled()).toEqual(none);
    await save([N1]);
    await flow.changeVoucherStatus('B1', waiting.id, 'PAID', null);
    expect(settled()).toEqual({ ...none, n1: 60 });
  });

  it('tính lại nhiều lần, kể cả khi có hoa hồng đã nằm trong tiền chi thường, không đổi khoản đã chọn', async () => {
    const { db, save, settled, resync } = setup();
    await save([N1]);
    db.rows(CommissionSettlementGarage).push({
      id: 'cs1',
      caseId: 'case-1',
      commissionType: 'BROKER',
      amount: '20.00',
      method: 'WITHIN_PAID',
      paidDate: '2026-12-27',
      isDeleted: false,
    });
    await resync();
    await resync();
    expect(settled()).toEqual({ ...none, n1: 30 });
  });

  it('khoản đã chọn bị VOID: tiền tự chia vào dòng còn lại; dựng lại nợ thì phiếu áp lại đúng khoản', async () => {
    const { flow, debts, save, settled, resync } = setup();
    const v = await save([N1]);
    debts.n1.status = 'VOID';
    await resync();
    expect(settled()).toMatchObject({ stock: 30, n1: 0 });
    debts.n1.status = 'OPEN';
    await flow.updateVoucher('B1', v.id, { note: 'x' }, null);
    expect(settled()).toMatchObject({ stock: 0, n1: 30 });
  });

  it('sửa phiếu: số còn nợ tính như chưa có phiếu này', async () => {
    const { flow, save, settled } = setup();
    const v = await save([N1]);
    await flow.updateVoucher(
      'B1',
      v.id,
      {
        amount: 60,
        caseSplits: [
          {
            caseId: 'case-1',
            amount: 60,
            debtLines: [N1, { partyType: 'SUPPLIER', amount: 30 }],
          },
        ],
      },
      null,
    );
    expect(settled()).toEqual({ ...none, stock: 30, n1: 30 });
  });

  it('vượt còn nợ, trộn hoa hồng, Khác thiếu lý do: 400 và không ghi gì', async () => {
    const { db, save, settled } = setup();
    const broken: Array<Promise<unknown>> = [];
    for (const attempt of [
      () => save([{ ...N1, amount: 31 }]),
      () => save([N1, { partyType: 'COMMISSION_BROKER', amount: 20 }]),
      () => save([N1], { amount: 40 }),
    ]) {
      const run = attempt();
      broken.push(run.catch(() => undefined));
      await expect(run).rejects.toThrow(BadRequestException);
    }
    await Promise.all(broken);
    expect(db.vouchers()).toHaveLength(0);
    expect(settled()).toEqual(none);
  });
});
