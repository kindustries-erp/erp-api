import { ConflictException } from '@nestjs/common';
import { GarageVoucherCaseSplitService } from '../../cashflow-vouchers-garage/services/garage-voucher-case-split.service';
import { CommissionSettlementGarage } from '../entities/commission-settlement-garage.entity';
import { CashflowVoucherGarageCommandService } from '../../cashflow-vouchers-garage/services/cashflow-voucher-garage-command.service';
import { GarageDebtSettlementService } from '../../debts-garage/services/garage-debt-settlement.service';
import { LegacyAllocationSyncService } from '../legacy/legacy-allocation-sync.service';
import { LegacyKgaraMirrorService } from '../legacy/legacy-kgara-mirror.service';
import { LegacyProjectorService } from '../legacy/legacy-projector.service';
import {
  createInMemoryLedger,
  type Row,
} from '../testing/in-memory-ledger.testing';
import { GarageDebtAllocationFlowService } from './garage-debt-allocation-flow.service';
import { GarageDebtsFlowService } from './garage-debts-flow.service';
import { GarageVoucherAllocationService } from './garage-voucher-allocation.service';

const BROKER = '6.1. HH môi giới';
const ASSESSOR = '6.2. HH giám định viên';
const GENERAL = '6.3. HH chung';

/** Chi phí phải trả 100 = NCC 50 + môi giới 30 + giám định viên 20. */
function setup(options: { split?: boolean; caseOver?: Row } = {}) {
  const split = options.split ?? true;
  const db = createInMemoryLedger();
  const events = { publish: jest.fn().mockResolvedValue(undefined) };
  const settlement = new GarageDebtSettlementService();
  const projector = { projectCase: jest.fn().mockResolvedValue({}) };
  const alloc = new GarageVoucherAllocationService(
    settlement,
    projector as never,
    new GarageVoucherCaseSplitService(),
  );
  const vouchers = new CashflowVoucherGarageCommandService({
    next: async () => `PC-${Math.random()}`,
  } as never);
  const mirror = new LegacyKgaraMirrorService(
    { handleCashflowSettled: jest.fn().mockResolvedValue({}) } as never,
    new GarageVoucherCaseSplitService(),
  );
  const sync = new LegacyAllocationSyncService(projector as never, settlement);
  const partners = {
    upsertFromVoucher: jest.fn().mockResolvedValue(undefined),
  };
  const flow = new GarageDebtsFlowService(
    db.dataSource,
    events as never,
    vouchers,
    alloc,
    mirror,
    sync,

    partners as never,
    new GarageVoucherCaseSplitService(),
  );
  const manual = new GarageDebtAllocationFlowService(
    db.dataSource,
    events as never,
    vouchers,
    settlement,
    mirror,
  );
  db.seedCase({
    tienCoThue: 1000,
    rawData: {
      TienHoaHongMoiGioi: '30',
      TienHoaHongBaoHiem: '20',
      TienFeedback: '5',
    },
  });
  Object.assign(db.v2Cases()[0], {
    status: 'COMPLETED',
    overrides: {},
    ...options.caseOver,
  });

  const payable = (partyType: string, originalAmount: number) =>
    db.seedDebt({ direction: 'PAYABLE', partyType, originalAmount });
  const supplier = payable('SUPPLIER', split ? 50 : 100);
  const broker = split ? payable('COMMISSION_BROKER', 30) : null;
  const assessor = split ? payable('COMMISSION_ASSESSOR', 20) : null;

  const pay = (amount: number, paymentContent: string) =>
    flow.recordVoucher(
      'B1',
      {
        voucherType: 'PAYMENT',
        status: 'PAID',
        amount,
        transDate: '2026-11-17',
        caseId: 'case-1',
        paymentMethod: 'Tiền mặt',
        paymentContent,
      },
      'u1',
    );
  const commissionRecord = (
    id: string,
    commissionType: string,
    amount: number,
    method: string,
  ) =>
    db.rows(CommissionSettlementGarage).push({
      id,
      caseId: 'case-1',
      commissionType,
      amount: amount.toFixed(2),
      method,
      paidDate: '2026-11-20',
      isDeleted: false,
    });
  const paid = () => ({
    supplier: Number(supplier.settledAmount),
    broker: Number(broker?.settledAmount ?? 0),
    assessor: Number(assessor?.settledAmount ?? 0),
  });
  const project = new LegacyProjectorService(db.dataSource, sync);
  return {
    db,
    flow,
    manual,
    project,
    pay,
    paid,
    commissionRecord,
    supplier,
    broker,
  };
}

describe('hoa hồng theo đơn trên sổ nợ garage (integration, DB giả)', () => {
  it('chi thường chỉ vào dòng NCC, phần vượt không tràn sang hoa hồng', async () => {
    const { pay, paid, supplier } = setup();
    await pay(60, '9. Phụ tùng / vật tư');
    expect(paid()).toEqual({ supplier: 60, broker: 0, assessor: 0 });
    expect(supplier.balanceAmount).toBe('0.00');
  });

  it('phiếu 6.1, 6.2 trừ đúng dòng, tối đa bằng hoa hồng; chạy lại không nhân đôi', async () => {
    const { db, pay, paid, project } = setup();
    await pay(45, BROKER);
    await pay(5, ASSESSOR);
    expect(paid()).toEqual({ supplier: 0, broker: 30, assessor: 5 });
    const count = db.allocations().length;
    await project.projectCase('case-1');
    expect(db.allocations()).toHaveLength(count);
  });

  it('phiếu 6.3 và phiếu chi ngoài phiếu dịch vụ không trừ dòng nào', async () => {
    const { db, pay } = setup();
    await pay(5, GENERAL);
    await pay(7, '12. Chi ngoài phiếu dịch vụ');
    expect(db.allocations()).toHaveLength(0);
    expect(db.v1Settlements()).toHaveLength(0);
  });

  it('hủy phiếu 6.1 thì nợ hoa hồng trở lại; đổi sang chi thường thì chuyển sang NCC', async () => {
    const { flow, pay, paid } = setup();
    const first = await pay(10, BROKER);
    await flow.changeVoucherStatus('B1', first.id, 'CANCELLED', 'u1');
    expect(paid()).toEqual({ supplier: 0, broker: 0, assessor: 0 });
    const second = await pay(12, BROKER);
    await flow.updateVoucher(
      'B1',
      second.id,
      { paymentContent: '9. Phụ tùng / vật tư' },
      'u1',
    );
    expect(paid()).toEqual({ supplier: 12, broker: 0, assessor: 0 });
  });

  it('WITHIN_PAID chuyển từ NCC sang hoa hồng, tổng đã trả không đổi; gỡ thì trở lại', async () => {
    const { db, pay, paid, project, commissionRecord } = setup();
    await pay(40, '9. Phụ tùng / vật tư');
    await pay(25, '9. Phụ tùng / vật tư');
    commissionRecord('w-1', 'BROKER', 30, 'WITHIN_PAID');
    await project.projectCase('case-1');
    await project.projectCase('case-1');
    expect(paid()).toEqual({ supplier: 35, broker: 30, assessor: 0 });
    db.rows(CommissionSettlementGarage)[0].isDeleted = true;
    await project.projectCase('case-1');
    expect(paid()).toEqual({ supplier: 65, broker: 0, assessor: 0 });
  });

  it('WITHIN_PAID lớn hơn tiền chi thường thì chỉ chuyển phần có; chi thêm thì chuyển tiếp, hủy thì rút lại', async () => {
    const { flow, pay, paid, project, commissionRecord } = setup();
    await pay(10, '9. Phụ tùng / vật tư');
    commissionRecord('w-1', 'BROKER', 30, 'WITHIN_PAID');
    await project.projectCase('case-1');
    expect(paid()).toEqual({ supplier: 0, broker: 10, assessor: 0 });
    const more = await pay(50, '9. Phụ tùng / vật tư');
    expect(paid()).toEqual({ supplier: 30, broker: 30, assessor: 0 });
    await flow.changeVoucherStatus('B1', more.id, 'CANCELLED', 'u1');
    expect(paid()).toEqual({ supplier: 0, broker: 10, assessor: 0 });
  });

  it('OUTSIDE cộng thêm vào dòng hoa hồng, chung mức trần với phiếu 6.1 sau WITHIN_PAID', async () => {
    const { pay, paid, project, commissionRecord } = setup();
    await pay(30, '9. Phụ tùng / vật tư');
    commissionRecord('w-1', 'BROKER', 12, 'WITHIN_PAID');
    commissionRecord('o-1', 'BROKER', 25, 'OUTSIDE');
    await project.projectCase('case-1');
    expect(paid()).toEqual({ supplier: 18, broker: 30, assessor: 0 });
    await pay(10, BROKER);
    expect(paid()).toEqual({ supplier: 18, broker: 30, assessor: 0 });
  });

  it('không tách được dòng hoa hồng thì 6.1 vào dòng NCC và WITHIN_PAID không đổi gì', async () => {
    const { pay, paid, project, commissionRecord } = setup({ split: false });
    await pay(40, '9. Phụ tùng / vật tư');
    commissionRecord('w-1', 'BROKER', 10, 'WITHIN_PAID');
    await project.projectCase('case-1');
    await pay(50, BROKER);
    expect(paid().supplier).toBe(60);
  });

  it('chi phí sửa đè ở V2 thì hoa hồng không trừ dòng nào, giống số đã chi V2', async () => {
    const { db, pay } = setup({
      split: false,
      caseOver: { overrides: { cost: true } },
    });
    await pay(10, BROKER);
    expect(db.allocations()).toHaveLength(0);
  });

  it('phiếu 6.1 nhập ở V1 được chiếu vào dòng môi giới và gỡ khi xóa', async () => {
    const { db, paid, project } = setup();
    db.v1Vouchers().push({
      id: 'v1-61',
      voucherCode: 'PC-61',
      voucherType: 'PAYMENT',
      paymentStatus: 'PAID',
      paymentContent: BROKER,
      amount: 20,
      transDate: '2026-11-18',
      caseId: 'case-1',
    });
    await project.projectVoucher('v1-61');
    expect(paid().broker).toBe(20);
    db.v1Vouchers().length = 0;
    await project.removeVoucher('v1-61', 'case-1');
    expect(paid().broker).toBe(0);
  });

  it('dòng hoa hồng bị VOID thì phân bổ cũ được đảo và 6.1 sang dòng NCC', async () => {
    const { pay, paid, project, broker } = setup();
    await pay(20, BROKER);
    broker!.status = 'VOID';
    await project.projectCase('case-1');
    expect(paid()).toEqual({ supplier: 20, broker: 0, assessor: 0 });
  });

  it('không phân bổ tay vào dòng hoa hồng, và không phân bổ tay phiếu 6.x', async () => {
    const { manual, pay, broker, supplier } = setup();
    await expect(
      manual.allocate('B1', { debtId: broker!.id, amount: 5 }, 'k-1', 'u1'),
    ).rejects.toThrow(ConflictException);
    const voucher = await pay(5, GENERAL);
    await expect(
      manual.allocate(
        'B1',
        { debtId: supplier.id, amount: 5, voucherId: voucher.id },
        'k-2',
        'u1',
      ),
    ).rejects.toThrow('không phân bổ tay');
  });
});
