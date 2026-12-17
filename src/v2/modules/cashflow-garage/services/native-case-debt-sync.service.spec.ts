import type { EntityManager } from 'typeorm';

import { CaseGarage } from '@/v2/modules/cases-garage/entities/case-garage.entity';
import {
  CaseOrigin,
  CaseStatus,
} from '@/v2/modules/cases-garage/entities/case-garage.enums';

import { CashflowVoucherCaseSplitGarage } from '../entities/cashflow-voucher-case-split-garage.entity';
import { caseDebtKeyOf } from '../helpers/garage-debt-origin.builder';
import { buildNativeCaseDebtOrigins } from '../helpers/native-case-debt-origin.builder';
import {
  createInMemoryLedger,
  type Row,
} from '../testing/in-memory-ledger.testing';
import { GarageDebtSettlementService } from './garage-debt-settlement.service';
import { GarageVoucherAllocationService } from './garage-voucher-allocation.service';
import { GarageVoucherCaseSplitService } from './garage-voucher-case-split.service';
import { NativeCaseDebtSyncService } from './native-case-debt-sync.service';

const CASE = 'case-n1';
const OTHER = 'case-n2';

/**
 * Projector giả cho DB trong bộ nhớ: cùng quy tắc với nhánh NATIVE (builder thật), upsert theo khóa
 * (nguồn, chiều, đối tượng) và void dòng không còn trong kết quả. Số dư tính lại từ phân bổ còn hiệu lực.
 */
function fakeProjector(db: ReturnType<typeof createInMemoryLedger>) {
  const balanceOf = (debt: Row) => {
    const settled = db
      .allocations()
      .filter((a) => a.debtId === debt.id && !a.reversedAt)
      .reduce((s, a) => s + Number(a.amount), 0);
    debt.settledAmount = settled.toFixed(2);
    debt.balanceAmount = Math.max(
      0,
      Number(debt.originalAmount) - settled,
    ).toFixed(2);
  };
  return {
    projectCase: jest.fn(async (_m: EntityManager, caseId: string) => {
      const kase = db.rows(CaseGarage).find((c) => c.id === caseId);
      const wanted = kase ? buildNativeCaseDebtOrigins(kase as never) : [];
      for (const w of wanted) {
        const key = caseDebtKeyOf(w);
        let debt = db
          .debts()
          .find(
            (d) => d.sourceId === caseId && caseDebtKeyOf(d as never) === key,
          );
        if (!debt) {
          debt = db.seedDebt({
            sourceId: caseId,
            caseId,
            partyType: w.partyType,
            partyKey: '',
            originalAmount: w.originalAmount,
          });
        }
        Object.assign(debt, {
          status: 'OPEN',
          originalAmount: w.originalAmount.toFixed(2),
          branchExternalId: null,
        });
        balanceOf(debt);
      }
      const keep = new Set(wanted.map(caseDebtKeyOf));
      for (const d of db.debts()) {
        if (d.sourceId !== caseId || d.status === 'VOID') continue;
        if (
          !keep.has(
            caseDebtKeyOf({ ...d, partyKey: d.partyKey ?? '' } as never),
          )
        ) {
          d.status = 'VOID';
        }
      }
      return { upserted: wanted.length, voided: 0 };
    }),
  };
}

function setup() {
  const db = createInMemoryLedger();
  const projector = fakeProjector(db);
  const allocations = new GarageVoucherAllocationService(
    new GarageDebtSettlementService(),
    projector as never,
    new GarageVoucherCaseSplitService(),
  );
  const sync = new NativeCaseDebtSyncService(projector as never, allocations);
  const seedNative = (id: string, patch: Row = {}) =>
    db.rows(CaseGarage).push({
      id,
      origin: CaseOrigin.NATIVE,
      status: CaseStatus.IN_PROGRESS,
      completedAt: null,
      isDeleted: false,
      externalDeletedAt: null,
      excludeFromDebt: false,
      excludeFromReports: false,
      branchId: 'B1',
      licensePlate: '71A29087',
      customerCode: 'KH1',
      customerName: 'An',
      customerReceivableAmount: '4000000.00',
      insurerReceivableAmount: '6000000.00',
      kgaraCommissionAmount: '0.00',
      ...patch,
    });
  const complete = (id: string) =>
    Object.assign(db.rows(CaseGarage).find((c) => c.id === id)!, {
      status: CaseStatus.COMPLETED,
      completedAt: new Date('2026-12-15T03:00:00Z'),
    });
  const seedReceipt = (patch: Row) => {
    const v = {
      id: `v-${db.vouchers().length + 1}`,
      voucherCode: `PT-${db.vouchers().length + 1}`,
      voucherType: 'RECEIPT',
      status: 'PAID',
      payerType: 'KH',
      paymentContent: '2. Tất toán',
      transDate: '2026-12-15',
      isDeleted: false,
      ...patch,
    };
    db.vouchers().push(v);
    return v;
  };
  const live = () => db.allocations().filter((a) => !a.reversedAt);
  const debtOf = (caseId: string, partyType: string) =>
    db.debts().find((d) => d.sourceId === caseId && d.partyType === partyType);
  return {
    db,
    sync,
    allocations,
    seedNative,
    complete,
    seedReceipt,
    live,
    debtOf,
  };
}

describe('NativeCaseDebtSyncService', () => {
  it('Hoàn thành: dựng nợ KH/BH và trừ phiếu thu lập trước khi Hoàn thành', async () => {
    const t = setup();
    t.seedNative(CASE);
    const pt = t.seedReceipt({ caseId: CASE, amount: '1000000.00' });
    t.complete(CASE);

    await t.sync.syncCase(t.db.manager, CASE, 'u1');

    const kh = t.debtOf(CASE, 'CUSTOMER')!;
    const bh = t.debtOf(CASE, 'INSURER')!;
    expect(kh.status).not.toBe('VOID');
    expect(bh.status).not.toBe('VOID');
    expect(t.live()).toEqual([
      expect.objectContaining({
        voucherId: pt.id,
        debtId: kh.id,
        amount: '1000000.00',
      }),
    ]);
    expect(kh.balanceAmount).toBe('3000000.00');
    expect(bh.balanceAmount).toBe('6000000.00');
  });

  it('hasLiveAllocations: chỉ true khi có phiếu thu trừ vào dòng nợ đang hoạt động', async () => {
    const t = setup();
    t.seedNative(CASE);
    t.complete(CASE);
    await t.sync.syncCase(t.db.manager, CASE, 'u1');
    expect(await t.sync.hasLiveAllocations(t.db.manager, CASE)).toBe(false);

    t.seedReceipt({ caseId: CASE, amount: '1000000.00' });
    await t.sync.syncCase(t.db.manager, CASE, 'u1');
    expect(await t.sync.hasLiveAllocations(t.db.manager, CASE)).toBe(true);

    t.db.rows(CaseGarage)[0].status = CaseStatus.IN_PROGRESS;
    await t.sync.syncCase(t.db.manager, CASE, 'u1');
    expect(await t.sync.hasLiveAllocations(t.db.manager, CASE)).toBe(false);
  });

  it('gọi lại nhiều lần không sinh phân bổ trùng', async () => {
    const t = setup();
    t.seedNative(CASE);
    t.seedReceipt({ caseId: CASE, amount: '1000000.00' });
    t.complete(CASE);

    await t.sync.syncCase(t.db.manager, CASE, 'u1');
    await t.sync.syncCase(t.db.manager, CASE, 'u1');

    expect(t.live()).toHaveLength(1);
    expect(t.db.debts().filter((d) => d.status !== 'VOID')).toHaveLength(2);
  });

  it('phiếu thu lập sau Hoàn thành: dòng nợ vẫn còn, trừ đúng bên trả', async () => {
    const t = setup();
    t.seedNative(CASE);
    t.complete(CASE);
    await t.sync.syncCase(t.db.manager, CASE, 'u1');

    const pt = t.seedReceipt({
      caseId: CASE,
      amount: '6000000.00',
      payerType: 'BH',
    });
    await t.allocations.syncForVoucher(t.db.manager, pt as never, 'u1');

    const bh = t.debtOf(CASE, 'INSURER')!;
    expect(bh.status).not.toBe('VOID');
    expect(t.debtOf(CASE, 'CUSTOMER')!.status).not.toBe('VOID');
    expect(t.live()).toEqual([
      expect.objectContaining({ voucherId: pt.id, debtId: bh.id }),
    ]);
  });

  it('rời Hoàn thành: đảo phân bổ rồi VOID dòng nợ; phiếu Dự thu không trừ nợ', async () => {
    const t = setup();
    t.seedNative(CASE);
    t.seedReceipt({ caseId: CASE, amount: '1000000.00' });
    t.seedReceipt({ caseId: CASE, amount: '500000.00', status: 'EXPECTED' });
    t.complete(CASE);
    await t.sync.syncCase(t.db.manager, CASE, 'u1');
    expect(t.live()).toHaveLength(1);

    t.db.rows(CaseGarage)[0].status = CaseStatus.IN_PROGRESS;
    await t.sync.syncCase(t.db.manager, CASE, 'u1');

    expect(t.live()).toHaveLength(0);
    expect(t.db.debts().every((d) => d.status === 'VOID')).toBe(true);
  });

  it('bật loại khỏi công nợ: VOID và đảo; tắt lại: dòng mở lại và phân bổ áp lại', async () => {
    const t = setup();
    t.seedNative(CASE);
    t.seedReceipt({ caseId: CASE, amount: '1000000.00' });
    t.complete(CASE);
    await t.sync.syncCase(t.db.manager, CASE, 'u1');

    t.db.rows(CaseGarage)[0].excludeFromDebt = true;
    await t.sync.syncCase(t.db.manager, CASE, 'u1');
    expect(t.live()).toHaveLength(0);

    t.db.rows(CaseGarage)[0].excludeFromDebt = false;
    await t.sync.syncCase(t.db.manager, CASE, 'u1');
    expect(t.debtOf(CASE, 'CUSTOMER')!.status).not.toBe('VOID');
    expect(t.live()).toHaveLength(1);
  });

  it('phiếu thu chia 2 phiếu DV: phiếu này rời Hoàn thành thì phần vào phiếu kia vẫn được trừ', async () => {
    const t = setup();
    t.seedNative(CASE);
    t.seedNative(OTHER);
    // Phiếu chia vẫn phải có `case_id` chính (quy tắc trừ nợ hiện tại, Q9 giữ nguyên).
    const pt = t.seedReceipt({ caseId: CASE, amount: '3000000.00' });
    t.db.rows(CashflowVoucherCaseSplitGarage).push(
      {
        id: 's1',
        voucherId: pt.id,
        caseId: CASE,
        amount: '1000000.00',
        sortOrder: 0,
        isDeleted: false,
      },
      {
        id: 's2',
        voucherId: pt.id,
        caseId: OTHER,
        amount: '2000000.00',
        sortOrder: 1,
        isDeleted: false,
      },
    );
    t.complete(CASE);
    t.complete(OTHER);
    await t.sync.syncCase(t.db.manager, CASE, 'u1');
    await t.sync.syncCase(t.db.manager, OTHER, 'u1');

    t.db.rows(CaseGarage).find((c) => c.id === CASE)!.status =
      CaseStatus.IN_PROGRESS;
    await t.sync.syncCase(t.db.manager, CASE, 'u1');

    const other = t.debtOf(OTHER, 'CUSTOMER')!;
    expect(t.live()).toEqual([
      expect.objectContaining({
        voucherId: pt.id,
        debtId: other.id,
        amount: '2000000.00',
      }),
    ]);
  });

  it('phiếu KGara: không làm gì', async () => {
    const t = setup();
    t.seedNative(CASE, {
      origin: CaseOrigin.KGARA_SYNC,
      status: CaseStatus.COMPLETED,
    });
    await t.sync.syncCase(t.db.manager, CASE, 'u1');
    expect(t.db.debts()).toHaveLength(0);
  });
});
