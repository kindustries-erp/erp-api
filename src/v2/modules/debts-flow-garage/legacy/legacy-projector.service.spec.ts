import { GarageDebtSettlementService } from '../../debts-garage/services/garage-debt-settlement.service';
import { createInMemoryLedger } from '../testing/in-memory-ledger.testing';
import { LegacyAllocationSyncService } from './legacy-allocation-sync.service';
import { LegacyProjectorService } from './legacy-projector.service';

function setup() {
  const db = createInMemoryLedger();
  const ledger = { projectCase: jest.fn().mockResolvedValue({}) };
  const svc = new LegacyProjectorService(
    db.dataSource,
    new LegacyAllocationSyncService(
      ledger as never,
      new GarageDebtSettlementService(),
    ),
  );
  db.seedCase({});
  const customer = db.seedDebt({ partyType: 'CUSTOMER', originalAmount: 1000 });
  const insurer = db.seedDebt({
    partyType: 'INSURER',
    originalAmount: 500,
    partyCode: 'BH1',
  });
  const settle = (over: Record<string, unknown> = {}) => {
    db.v1Settlements().push({
      id: 's-1',
      caseId: 'case-1',
      settlementType: 'RECEIPT',
      payerType: 'KH',
      amount: 300,
      transDate: '2026-11-17',
      ...over,
    });
  };
  return { db, svc, ledger, customer, insurer, settle };
}

describe('LegacyProjectorService (V1 → sổ nợ v2)', () => {
  it('projectCase: settlement V1 thành phân bổ LEGACY, KH vào khoản khách, BH vào bảo hiểm', async () => {
    const { db, svc, ledger, customer, insurer, settle } = setup();
    settle();
    settle({ id: 's-2', payerType: 'BH', amount: 200 });
    await svc.projectCase('case-1');
    expect(ledger.projectCase).toHaveBeenCalled();
    expect(customer).toMatchObject({
      settledAmount: '300.00',
      balanceAmount: '700.00',
    });
    expect(insurer).toMatchObject({
      settledAmount: '200.00',
      balanceAmount: '300.00',
    });
    expect(db.allocations().every((a) => a.origin === 'LEGACY')).toBe(true);
  });

  it('chạy lại không nhân đôi (idempotent)', async () => {
    const { db, svc, customer, settle } = setup();
    settle();
    await svc.projectCase('case-1');
    await svc.projectCase('case-1');
    expect(db.allocations()).toHaveLength(1);
    expect(customer.settledAmount).toBe('300.00');
  });

  it('settlement đổi số tiền: đảo phân bổ cũ, áp số mới', async () => {
    const { db, svc, customer, settle } = setup();
    settle();
    await svc.projectCase('case-1');
    db.v1Settlements()[0].amount = 450;
    await svc.projectCase('case-1');
    expect(customer).toMatchObject({
      settledAmount: '450.00',
      balanceAmount: '550.00',
    });
  });

  it('settlement bị xóa ở V1: số dư hoàn lại', async () => {
    const { db, svc, customer, settle } = setup();
    settle();
    await svc.projectCase('case-1');
    db.v1Settlements().length = 0;
    await svc.projectCase('case-1');
    expect(customer).toMatchObject({
      settledAmount: '0.00',
      balanceAmount: '1000.00',
    });
  });

  it('không đụng phân bổ NATIVE: settlement trùng id phân bổ NATIVE bị bỏ qua', async () => {
    const { db, svc, customer, settle } = setup();
    db.allocations().push({
      id: 's-1',
      debtId: customer.id,
      origin: 'NATIVE',
      amount: '300.00',
      idempotencyKey: 'k',
      reversedAt: null,
      reversalOfId: null,
    });
    settle();
    await svc.projectCase('case-1');
    expect(db.allocations()).toHaveLength(1);
    expect(customer.settledAmount).toBe('0.00');
  });

  it('thu KH vượt dòng khách: phần vượt sang dòng bảo hiểm, tổng số dư phải thu = 0 như V1', async () => {
    const { svc, customer, insurer, settle } = setup();
    settle({ amount: 1500 });
    await svc.projectCase('case-1');
    expect(customer).toMatchObject({
      settledAmount: '1000.00',
      balanceAmount: '0.00',
    });
    expect(insurer).toMatchObject({
      settledAmount: '500.00',
      balanceAmount: '0.00',
    });
  });

  it('dữ liệu cũ dồn hết vào dòng khách: chạy lại sync đảo phân bổ cũ và chia lại KH + BH', async () => {
    const { db, svc, customer, insurer, settle } = setup();
    db.allocations().push({
      id: 'old-1',
      debtId: customer.id,
      origin: 'LEGACY',
      amount: '1500.00',
      idempotencyKey: `legacy:s-1:${customer.id}:1500.00:0`,
      reversedAt: null,
      reversalOfId: null,
    });
    Object.assign(customer, {
      settledAmount: '1500.00',
      balanceAmount: '0.00',
      status: 'SETTLED',
    });
    settle({ amount: 1500 });
    await svc.projectCase('case-1');
    expect(
      db.allocations().find((a) => a.id === 'old-1')?.reversedAt,
    ).toBeTruthy();
    expect(customer).toMatchObject({
      settledAmount: '1000.00',
      balanceAmount: '0.00',
    });
    expect(insurer).toMatchObject({
      settledAmount: '500.00',
      balanceAmount: '0.00',
    });
  });

  it('chạy lại sau khi đã chia KH + BH không nhân đôi', async () => {
    const { db, svc, customer, insurer, settle } = setup();
    settle({ amount: 1500 });
    await svc.projectCase('case-1');
    await svc.projectCase('case-1');
    const live = db
      .allocations()
      .filter((a) => !a.reversedAt && !a.reversalOfId);
    expect(live).toHaveLength(2);
    expect(customer.settledAmount).toBe('1000.00');
    expect(insurer.settledAmount).toBe('500.00');
  });

  it('removeVoucher: phiếu v2 thành CANCELLED và dựng lại vụ việc', async () => {
    const { db, svc, ledger } = setup();
    db.vouchers().push({ id: 'v-1', status: 'PAID', caseId: 'case-1' });
    await svc.removeVoucher('v-1', 'case-1');
    expect(db.vouchers()[0].status).toBe('CANCELLED');
    expect(ledger.projectCase).toHaveBeenCalled();
  });

  it('projectVoucher: dựng phiếu v2 từ V1 (chi nhánh theo vụ việc, source LEGACY, bên trả theo settlement)', async () => {
    const { db, svc, settle } = setup();
    db.v1Vouchers().push({
      id: 'v-9',
      voucherCode: 'PT-9',
      voucherType: 'RECEIPT',
      paymentStatus: 'PAID',
      transDate: '2026-11-17',
      amount: 300,
      caseId: 'case-1',
    });
    settle({ id: 's-9', cashflowVoucherId: 'v-9', payerType: 'BH' });
    await svc.projectVoucher('v-9');
    expect(db.vouchers()[0]).toMatchObject({
      id: 'v-9',
      branchExternalId: 'KG1',
      branchId: 'B1',
      branchIds: ['B1'],
      source: 'LEGACY',
      status: 'PAID',
      payerType: 'BH',
      amount: '300.00',
    });
    expect(db.allocations()[0]).toMatchObject({
      voucherId: 'v-9',
      origin: 'LEGACY',
    });
  });

  it('phiếu không vụ việc và không có chi nhánh mặc định vẫn chiếu, chi nhánh để trống', async () => {
    const { db, svc } = setup();
    delete process.env.GARAGE_DEFAULT_BRANCH_EXTERNAL_ID;
    db.v1Vouchers().push({
      id: 'v-8',
      voucherCode: 'PT-8',
      voucherType: 'RECEIPT',
      transDate: '2026-11-17',
      amount: 1,
    });
    await svc.projectVoucher('v-8');
    expect(db.vouchers()[0]).toMatchObject({
      id: 'v-8',
      branchExternalId: null,
      branchId: null,
      branchIds: [],
    });
  });

  it('phiếu V1 cũ không có trạng thái được chiếu là PAID', async () => {
    const { db, svc } = setup();
    db.v1Vouchers().push({
      id: 'v-7',
      voucherCode: 'PT-7',
      voucherType: 'RECEIPT',
      paymentStatus: null,
      transDate: '2026-11-17',
      amount: 1,
      caseId: 'case-1',
    });
    await svc.projectVoucher('v-7');
    expect(db.vouchers()[0].status).toBe('PAID');
  });

  describe('phải trả nhiều dòng NCC (vật tư kho + NCC gia công)', () => {
    const payables = (db: ReturnType<typeof createInMemoryLedger>) => ({
      stock: db.seedDebt({
        direction: 'PAYABLE',
        partyType: 'SUPPLIER',
        partyKey: '',
        partyCode: 'VAT_TU_KHO',
        originalAmount: 300,
      }),
      ncc: db.seedDebt({
        direction: 'PAYABLE',
        partyType: 'SUPPLIER',
        partyKey: 'NCC01',
        partyCode: 'NCC01',
        originalAmount: 200,
      }),
    });
    const pay = (
      db: ReturnType<typeof createInMemoryLedger>,
      id: string,
      amount: number,
      transDate: string,
    ) =>
      db.v1Settlements().push({
        id,
        caseId: 'case-1',
        settlementType: 'PAYMENT',
        payerType: 'KH',
        amount,
        transDate,
      });

    it('tiền chi lấp vật tư kho trước, phần dư sang NCC gia công; chạy lại không đổi', async () => {
      const { db, svc } = setup();
      const { stock, ncc } = payables(db);
      pay(db, 'p-1', 250, '2026-11-01');
      pay(db, 'p-2', 150, '2026-11-05');
      await svc.projectCase('case-1');
      await svc.projectCase('case-1');
      expect(stock).toMatchObject({ settledAmount: '300.00' });
      expect(ncc).toMatchObject({
        settledAmount: '100.00',
        balanceAmount: '100.00',
      });
    });

    it('chuyển dữ liệu cũ: phân bổ cũ dồn ở dòng gốc, phần vượt chuyển sang NCC bằng dòng đảo', async () => {
      const { db, svc } = setup();
      const { stock, ncc } = payables(db);
      pay(db, 'p-1', 250, '2026-11-01');
      pay(db, 'p-2', 150, '2026-11-05');
      // Trạng thái trước khi tách: cả hai lần chi nằm ở dòng gốc.
      ncc.status = 'VOID';
      await svc.projectCase('case-1');
      expect(stock).toMatchObject({ settledAmount: '400.00' });
      ncc.status = 'OPEN';
      await svc.projectCase('case-1');
      expect(stock).toMatchObject({ settledAmount: '300.00' });
      expect(ncc).toMatchObject({ settledAmount: '100.00' });
      const total = [stock, ncc].reduce(
        (sum, d) => sum + Number(d.settledAmount),
        0,
      );
      expect(total).toBe(400);
      expect(db.allocations().some((a) => a.reversalOfId)).toBe(true);
    });
  });
});
