import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';

import { FlowRejectedException } from '@/v2/core/flows/base';
import { CaseInvoiceLinkGarage } from '@/v2/modules/cases-garage/entities/case-invoice-link-garage.entity';
import type { CaseLinkedInvoiceCommandService } from '@/v2/modules/cases-garage/services/case-linked-invoice-command.service';
import type { DebtInvoicesCommandService } from '@/v2/modules/debt-invoices-garage/services/debt-invoices-command.service';

import { CashflowVoucherGarageCommandService } from '../../services/cashflow-voucher-garage-command.service';
import { GarageAllocationSyncService } from '../../services/garage-allocation-sync.service';
import { GarageDebtSettlementService } from '../../services/garage-debt-settlement.service';
import { GarageDebtsFlowService } from '../../services/garage-debts-flow.service';
import { GarageVoucherAllocationService } from '../../services/garage-voucher-allocation.service';
import { GarageVoucherCaseSplitService } from '../../services/garage-voucher-case-split.service';
import type { GarageVoucherManagementLinkService } from '../../services/garage-voucher-management-link.service';
import {
  memoryIdempotency,
  noNetting,
} from '../../testing/voucher-flow.testing';
import {
  createInMemoryLedger,
  type Row,
} from '../../testing/in-memory-ledger.testing';
import { ReconciliationBatchGarage } from '../entities/reconciliation-batch-garage.entity';
import {
  groupSignature,
  reconEntityKey,
  type ReconciliationGarageChange,
  type ReconciliationGarageCurrent,
} from '../helpers/reconciliation-garage-changes.helper';
import type { ReconciliationGarageDraft } from '../helpers/reconciliation-garage-rows.helper';
import { voucherTexts } from '../helpers/reconciliation-garage-snapshot.helper';
import {
  RECONCILIATION_STALE_ISSUE,
  ReconciliationGarageApplyService,
} from './reconciliation-garage-apply.service';
import { ReconciliationGarageBatchService } from './reconciliation-garage-batch.service';
import type { ReconciliationGarageDataService } from './reconciliation-garage-data.service';
import { ReconciliationGarageLinkApplyService } from './reconciliation-garage-link-apply.service';
import { ReconciliationGarageLinkDetachService } from './reconciliation-garage-link-detach.service';
import type { ReconciliationGarageSourcesService } from './reconciliation-garage-sources.service';

/** Phiếu V2 còn hiệu lực trong DB giả, dạng ô điền như data service đọc. */
function currentOf(
  vouchers: Row[],
  caseIds: string[],
): ReconciliationGarageCurrent {
  const out: ReconciliationGarageCurrent = {
    vouchers: new Map(),
    groups: new Map(caseIds.map((id) => [id, []])),
  };
  for (const v of vouchers) {
    if (v.isDeleted || v.status === 'CANCELLED' || !caseIds.includes(v.caseId))
      continue;
    const key = reconEntityKey(v.caseId, v.id);
    out.vouchers.set(
      key,
      voucherTexts({
        caseId: v.caseId,
        voucherId: v.id,
        voucherCode: v.voucherCode,
        voucherType: v.voucherType,
        transDate: v.transDate,
        payerType: v.payerType ?? null,
        partnerName: v.partnerName ?? null,
        amount: Number(v.amount),
        paymentMethod: v.paymentMethod ?? null,
        managementCode: null,
        paymentContent: v.paymentContent ?? null,
        status: v.status,
        note: v.note ?? null,
        source: v.source,
      }),
    );
    out.groups.get(v.caseId)!.push(key);
  }
  return out;
}

function setup() {
  const db = createInMemoryLedger();
  const events = { publish: jest.fn().mockResolvedValue(undefined) };
  const settlement = new GarageDebtSettlementService();
  const projector = {
    projectCase: jest.fn().mockResolvedValue({ upserted: 0, voided: 0 }),
  };
  const alloc = new GarageVoucherAllocationService(
    settlement,
    projector as never,
    new GarageVoucherCaseSplitService(),
  );
  const flow = new GarageDebtsFlowService(
    db.dataSource,
    events as never,
    memoryIdempotency(),
    noNetting(),
    new CashflowVoucherGarageCommandService({
      next: async () => `PT-${Math.random()}`,
    } as never),
    alloc,
    new GarageAllocationSyncService(projector as never, settlement, alloc),
    { upsertFromVoucher: jest.fn().mockResolvedValue(undefined) } as never,
    new GarageVoucherCaseSplitService(),
  );
  // Giả lập gắn/gỡ dòng tiền trên DB giả để kiểm được hoàn tác.
  const setManagement = (voucherId: string, id: string | null) => {
    const v = db.vouchers().find((x) => x.id === voucherId);
    if (v) v.cashflowManagementId = id;
  };
  const links = {
    linkWithin: jest.fn(
      (_m: unknown, _e: unknown, _b: unknown, vId: string, mId: string) => {
        setManagement(vId, mId);
        return Promise.resolve(undefined);
      },
    ),
    unlinkWithin: jest.fn(
      (_m: unknown, _e: unknown, _b: unknown, vId: string) => {
        setManagement(vId, null);
        return Promise.resolve(undefined);
      },
    ),
  };
  const data = {
    current: jest.fn((ids: string[]) =>
      Promise.resolve(currentOf(db.vouchers(), ids)),
    ),
    caseStates: jest.fn((ids: string[]) =>
      Promise.resolve(
        new Map(
          db
            .v2Cases()
            .filter((c) => ids.includes(c.id))
            .map((c) => [
              c.id,
              {
                status: c.status ?? 'IN_PROGRESS',
                isDeleted: !!c.isDeleted,
                branchId: c.branchId,
              },
            ]),
        ),
      ),
    ),
  };
  // Gắn/gỡ hóa đơn trên DB giả; cờ công nợ OJ coi như đổi mỗi lần.
  const invoiceRows = () => db.rows(CaseInvoiceLinkGarage);
  const invoices = {
    linkInTransaction: jest.fn(
      (
        _m: unknown,
        _b: unknown,
        caseId: string,
        items: { invoiceId: string; linkType: string; note?: string }[],
      ) => {
        const created = items
          .filter(
            (i) =>
              !invoiceRows().some(
                (r) => r.caseId === caseId && r.invoiceId === i.invoiceId,
              ),
          )
          .map((i) => {
            const row = { id: `link-${i.invoiceId}`, caseId, ...i };
            invoiceRows().push(row);
            return row;
          });
        return Promise.resolve({
          created,
          skippedInvoiceIds: [],
          excludeFromDebt: created.length ? true : null,
        });
      },
    ),
    unlinkInTransaction: jest.fn(
      (_m: unknown, _b: unknown, _caseId: string, linkId: string) => {
        const rows = invoiceRows();
        const [removed] = rows.splice(
          rows.findIndex((r) => r.id === linkId),
          1,
        );
        return Promise.resolve({ removed, excludeFromDebt: null });
      },
    ),
    afterCommit: jest.fn().mockResolvedValue(undefined),
  };
  const debtInvoices = {
    allocateWithin: jest.fn().mockResolvedValue({
      outcome: { data: { created: [{ id: 'al-1' }], reversedIds: [] } },
      linked: new Map([
        ['case-1', { created: [{ id: 'lk-1' }], excludeFromDebt: null }],
      ]),
    }),
    releaseWithin: jest.fn().mockResolvedValue({}),
  };
  const linkService = links as unknown as GarageVoucherManagementLinkService;
  const sources = { invoiceUses: jest.fn().mockResolvedValue([undefined]) };
  const service = new ReconciliationGarageApplyService(
    db.dataSource,
    events as never,
    memoryIdempotency(),
    noNetting(),
    flow,
    linkService,
    data as unknown as ReconciliationGarageDataService,
    new ReconciliationGarageLinkApplyService(
      linkService,
      invoices as unknown as CaseLinkedInvoiceCommandService,
      debtInvoices as unknown as DebtInvoicesCommandService,
    ),
    new ReconciliationGarageLinkDetachService(
      linkService,
      invoices as unknown as CaseLinkedInvoiceCommandService,
      debtInvoices as unknown as DebtInvoicesCommandService,
      sources as unknown as ReconciliationGarageSourcesService,
    ),
    new ReconciliationGarageBatchService(),
  );
  db.seedCase();
  db.seedDebt({});
  return {
    db,
    service,
    links,
    events,
    invoices,
    invoiceRows,
    debtInvoices,
    sources,
  };
}

const draft = (
  over: Partial<ReconciliationGarageDraft> = {},
): ReconciliationGarageDraft => ({
  voucherType: 'RECEIPT',
  transDate: '2026-12-05',
  payerType: null,
  partnerName: null,
  amount: 300,
  paymentMethod: 'Tiền mặt',
  managementCode: null,
  paymentContent: '2. Tất toán',
  status: 'PAID',
  note: null,
  ...over,
});

/** Lô PREVIEWED với dấu PDV tính từ DB giả lúc "xem trước". */
function seedBatch(
  db: ReturnType<typeof setup>['db'],
  changes: Partial<ReconciliationGarageChange>[],
): string {
  const signature = groupSignature(
    currentOf(db.vouchers(), ['case-1']),
    'case-1',
  );
  const rows = db.rows(ReconciliationBatchGarage);
  rows.push({
    id: 'batch-up',
    kind: 'UPLOAD',
    status: 'PREVIEWED',
    branchId: 'B1',
    caseIds: ['case-1'],
    changes: changes.map((c, i) => ({
      id: `create:${i + 3}`,
      kind: 'CREATE',
      groupId: 'case-1',
      entityId: null,
      rowNumber: i + 3,
      caseCode: 'GR-1',
      voucherCode: null,
      draft: draft(),
      managementId: null,
      conflict: false,
      groupSignature: signature,
      ...c,
    })),
  });
  return 'batch-up';
}

const caller = { userId: 'u1' };

describe('áp dụng và hoàn tác file đối chiếu PDV (integration, DB giả)', () => {
  it('áp dụng: tạo phiếu nguồn RECONCILIATION, trừ công nợ như tạo tay, lô APPLIED', async () => {
    const { db, service, links, events } = setup();
    const id = seedBatch(db, [
      {},
      {
        draft: draft({
          voucherType: 'PAYMENT',
          amount: 100,
          paymentContent: '9. Phụ tùng / vật tư',
          status: 'PENDING',
        }),
        managementId: 'm1',
      },
    ]);
    const query = jest.spyOn(db.manager, 'query');
    const { data: out } = await service.apply(
      id,
      ['create:3', 'create:4'],
      caller,
    );
    // Khóa đủ hai dãy số từ đầu, dù phiếu đầu tiên chỉ cần dãy phiếu thu
    expect(
      query.mock.calls
        .filter(([sql]) => sql.includes('pg_advisory_xact_lock'))
        .slice(0, 2)
        .map(([, params]) => params),
    ).toEqual([['PC-GARA'], ['PT-GARA']]);
    expect(out.applied).toBe(2);
    const [receipt, payment] = db.vouchers();
    expect(receipt).toMatchObject({
      source: 'RECONCILIATION',
      status: 'PAID',
      caseId: 'case-1',
      // Không gửi chi nhánh: phiếu lấy chi nhánh của PDV.
      branchId: 'B1',
      extraData: { reconBatchId: id, reconRow: 3 },
    });
    expect(payment).toMatchObject({
      voucherType: 'PAYMENT',
      status: 'PENDING',
    });
    expect(db.debts()[0]).toMatchObject({
      settledAmount: '300.00',
      balanceAmount: '700.00',
    });
    expect(links.linkWithin).toHaveBeenCalledWith(
      expect.anything(),
      expect.any(Function),
      undefined,
      payment.id,
      'm1',
    );
    const batch = db.rows(ReconciliationBatchGarage)[0];
    expect(batch.status).toBe('APPLIED');
    expect(batch.changes[0]).toMatchObject({
      applied: true,
      voucherId: receipt.id,
    });
    expect(events.publish).toHaveBeenCalled();
  });

  it('dòng cảnh báo Mã dòng tiền (kế toán đã chọn): tạo phiếu, trừ công nợ, không gắn dòng tiền', async () => {
    const { db, service, links } = setup();
    const id = seedBatch(db, [
      {
        draft: draft({ managementCode: 'BNK-404' }),
        managementId: null,
        conflict: true,
        warning: { message: 'Mã dòng tiền không tồn tại', hint: 'x' },
      },
    ]);
    const { data: out } = await service.apply(id, ['create:3'], caller);
    expect(out.applied).toBe(1);
    const [voucher] = db.vouchers();
    expect(voucher).toMatchObject({ source: 'RECONCILIATION' });
    expect(voucher.cashflowManagementId ?? null).toBeNull();
    expect(db.debts()[0]).toMatchObject({ settledAmount: '300.00' });
    expect(links.linkWithin).not.toHaveBeenCalled();
  });

  it('áp lại lô đã áp: 409, không tạo trùng', async () => {
    const { db, service } = setup();
    const id = seedBatch(db, [{}]);
    await service.apply(id, ['create:3'], caller);
    await expect(
      service.apply(id, ['create:3'], caller),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(db.vouchers()).toHaveLength(1);
  });

  it('áp một lô thì lô chờ khác cùng file xuất thành DISCARDED; lô khác file xuất giữ nguyên', async () => {
    const { db, service } = setup();
    const id = seedBatch(db, [{}]);
    const rows = db.rows(ReconciliationBatchGarage);
    rows[0].parentId = 'exp-1';
    rows.push(
      {
        id: 'up-old',
        kind: 'UPLOAD',
        status: 'PREVIEWED',
        parentId: 'exp-1',
        changes: [],
      },
      {
        id: 'up-other',
        kind: 'UPLOAD',
        status: 'PREVIEWED',
        parentId: 'exp-2',
        changes: [],
      },
    );
    await service.apply(id, ['create:3'], caller);
    const status = (bid: string) => rows.find((r) => r.id === bid)?.status;
    expect(status(id)).toBe('APPLIED');
    expect(status('up-old')).toBe('DISCARDED');
    expect(status('up-other')).toBe('PREVIEWED');
  });

  it('bỏ lô chờ: DISCARDED, không ghi phiếu; bỏ lại hoặc áp lô đã bỏ thì 409', async () => {
    const { db, service } = setup();
    const id = seedBatch(db, [{}]);
    await expect(service.discard(id, caller)).resolves.toMatchObject({
      operation: 'reconciliation-garage.discard',
      data: { batchId: id, status: 'DISCARDED' },
      issues: [],
    });
    expect(db.rows(ReconciliationBatchGarage)[0].status).toBe('DISCARDED');
    expect(db.vouchers()).toHaveLength(0);
    await expect(service.discard(id, caller)).rejects.toBeInstanceOf(
      ConflictException,
    );
    await expect(service.apply(id, ['create:3'], caller)).rejects.toThrow(
      'Lô này đã được áp dụng, hoàn tác hoặc bỏ',
    );
  });

  it('PDV có phiếu mới sau lúc xem trước: chặn bằng issues RECONCILIATION_STALE, không ghi gì', async () => {
    const { db, service } = setup();
    const id = seedBatch(db, [{}]);
    db.vouchers().push({
      id: 'other',
      caseId: 'case-1',
      voucherType: 'RECEIPT',
      status: 'PAID',
      amount: '50.00',
      transDate: '2026-12-01',
      isDeleted: false,
    });
    const rejected = service.apply(id, ['create:3'], caller);
    await expect(rejected).rejects.toBeInstanceOf(FlowRejectedException);
    await expect(rejected).rejects.toMatchObject({
      issues: [
        expect.objectContaining({
          code: RECONCILIATION_STALE_ISSUE,
          ref: expect.objectContaining({ id: 'case-1', code: 'GR-1' }),
          message: expect.stringMatching(/GR-1.*làm mới số liệu/),
        }),
      ],
    });
    expect(db.vouchers()).toHaveLength(1);
    expect(db.rows(ReconciliationBatchGarage)[0].status).toBe('PREVIEWED');
  });

  it('chọn sai id, dòng lệch, lô không có: 400/404', async () => {
    const { db, service } = setup();
    const id = seedBatch(db, [
      {},
      { id: 'mismatch:x:amount', kind: 'MISMATCH' },
    ]);
    await expect(service.apply(id, ['nope'], caller)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(
      service.apply(id, ['mismatch:x:amount'], caller),
    ).rejects.toThrow(/dòng lệch chỉ để xem/);
    await expect(
      service.apply('missing', ['create:3'], caller),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('một dòng lỗi luật phiếu thì rollback cả lô', async () => {
    const { db, service } = setup();
    const id = seedBatch(db, [
      {},
      { draft: draft({ paymentContent: '9. Phụ tùng / vật tư' }) },
    ]);
    await expect(
      service.apply(id, ['create:3', 'create:4'], caller),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(db.vouchers()).toHaveLength(0);
    expect(db.debts()[0]).toMatchObject({ settledAmount: '0.00' });
  });

  it('gắn dòng tiền cho phiếu có sẵn (LINK_ADD) cùng tạo phiếu mới; hoàn tác gỡ liên kết', async () => {
    const { db, service, links } = setup();
    db.vouchers().push({
      id: 'old',
      caseId: 'case-1',
      voucherCode: 'PT-OLD',
      voucherType: 'RECEIPT',
      status: 'PAID',
      amount: '50.00',
      transDate: '2026-12-01',
      isDeleted: false,
      cashflowManagementId: null,
    });
    const id = seedBatch(db, [
      {},
      {
        id: 'mismatch:case-1:old:managementCode',
        kind: 'LINK_ADD',
        target: 'MANAGEMENT',
        entityId: 'case-1:old',
        field: 'managementCode',
        after: 'NH-001',
        draft: null,
        voucherId: 'old',
        managementId: 'm9',
      },
    ]);
    const { data: out } = await service.apply(
      id,
      ['create:3', 'mismatch:case-1:old:managementCode'],
      caller,
    );
    expect(out.applied).toBe(2);
    expect(out.voucherIds).toHaveLength(1);
    expect(links.linkWithin).toHaveBeenCalledWith(
      expect.anything(),
      expect.any(Function),
      undefined,
      'old',
      'm9',
    );
    expect(db.vouchers()[0].cashflowManagementId).toBe('m9');
    const saved = db.rows(ReconciliationBatchGarage)[0].changes;
    expect(saved[1]).toMatchObject({ applied: true, voucherId: 'old' });

    const { data: dry } = await service.revert(id, true, caller);
    expect(dry.revertable.map((c) => c.kind).sort()).toEqual([
      'CREATE',
      'LINK_ADD',
    ]);
    await service.revert(id, false, caller);
    expect(links.unlinkWithin).toHaveBeenCalledTimes(1);
    expect(db.vouchers()[0]).toMatchObject({
      id: 'old',
      status: 'PAID',
      cashflowManagementId: null,
    });
    expect(db.vouchers()[1].status).toBe('CANCELLED');
  });

  it('hoàn tác bỏ qua liên kết đã bị gỡ hoặc đổi sau khi áp', async () => {
    const { db, service } = setup();
    db.vouchers().push({
      id: 'old',
      caseId: 'case-1',
      voucherType: 'RECEIPT',
      status: 'PAID',
      amount: '50.00',
      transDate: '2026-12-01',
      isDeleted: false,
      cashflowManagementId: null,
    });
    const id = seedBatch(db, [
      {
        id: 'link',
        kind: 'LINK_ADD',
        target: 'MANAGEMENT',
        entityId: 'case-1:old',
        draft: null,
        voucherId: 'old',
        managementId: 'm9',
      },
    ]);
    await service.apply(id, ['link'], caller);
    db.vouchers()[0].cashflowManagementId = 'm-other';
    const { data: dry } = await service.revert(id, true, caller);
    expect(dry.revertable).toEqual([]);
    expect(dry.skipped.map((c) => c.id)).toEqual(['link']);
  });

  it('hoàn tác: dry-run liệt kê; hủy phiếu chưa bị sửa, bỏ qua phiếu đã sửa, công nợ trả lại', async () => {
    const { db, service } = setup();
    const id = seedBatch(db, [{}, { draft: draft({ amount: 100 }) }]);
    await service.apply(id, ['create:3', 'create:4'], caller);
    expect(db.debts()[0]).toMatchObject({ settledAmount: '400.00' });
    db.vouchers()[1].amount = '90.00';

    const { data: dry } = await service.revert(id, true, caller);
    expect(dry.revertable.map((c) => c.id)).toEqual(['create:3']);
    expect(dry.skipped.map((c) => c.id)).toEqual(['create:4']);
    expect(db.vouchers()[0].status).toBe('PAID');

    const { data: done } = await service.revert(id, false, caller);
    expect(done.revertable).toHaveLength(1);
    expect(db.vouchers()[0].status).toBe('CANCELLED');
    expect(db.vouchers()[1].status).toBe('PAID');
    const batches = db.rows(ReconciliationBatchGarage);
    expect(batches[0].status).toBe('REVERTED');
    expect(batches[1]).toMatchObject({
      kind: 'REVERT',
      status: 'APPLIED',
      parentId: id,
    });
    await expect(service.revert(id, false, caller)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  const invoiceChange = (over: Partial<ReconciliationGarageChange> = {}) => ({
    id: 'invoice:add:3',
    kind: 'LINK_ADD' as const,
    target: 'INVOICE' as const,
    entityId: 'inv-1',
    field: 'invoice',
    after: '1C26TAA 123',
    draft: null,
    invoiceId: 'inv-1',
    linkType: 'OUT' as const,
    invoiceNote: 'từ file',
    ...over,
  });

  it('gắn hóa đơn cho PDV (LINK_ADD INVOICE): ghi liên kết, lưu linkId, dựng sổ nợ sau commit; hoàn tác gỡ', async () => {
    const { db, service, invoices, invoiceRows } = setup();
    const id = seedBatch(db, [invoiceChange()]);
    const { data: out } = await service.apply(id, ['invoice:add:3'], caller);
    expect(out).toMatchObject({ applied: 1, voucherIds: [] });
    expect(invoices.linkInTransaction).toHaveBeenCalledWith(
      expect.anything(),
      undefined,
      'case-1',
      [{ invoiceId: 'inv-1', linkType: 'OUT', note: 'từ file' }],
    );
    expect(invoiceRows()).toHaveLength(1);
    expect(invoices.afterCommit).toHaveBeenCalledWith('case-1', {
      excludeFromDebt: true,
    });
    const saved = db.rows(ReconciliationBatchGarage)[0].changes;
    expect(saved[0]).toMatchObject({ applied: true, linkId: 'link-inv-1' });

    const { data: dry } = await service.revert(id, true, caller);
    expect(dry.revertable).toHaveLength(1);
    await service.revert(id, false, caller);
    expect(invoices.unlinkInTransaction).toHaveBeenCalledWith(
      expect.anything(),
      undefined,
      'case-1',
      'link-inv-1',
    );
    expect(invoiceRows()).toHaveLength(0);
    // Cờ công nợ không đổi vẫn báo, kèm hóa đơn vừa gỡ để làm mới bút toán của nó.
    expect(invoices.afterCommit).toHaveBeenCalledTimes(2);
    expect(invoices.afterCommit).toHaveBeenLastCalledWith('case-1', {
      excludeFromDebt: null,
      removed: expect.objectContaining({ invoiceId: 'inv-1' }),
    });
  });

  it('hóa đơn đã được gắn trước lúc áp: không tạo trùng, không dựng sổ nợ, hoàn tác bỏ qua', async () => {
    const { db, service, invoices, invoiceRows } = setup();
    invoiceRows().push({ id: 'manual', caseId: 'case-1', invoiceId: 'inv-1' });
    const id = seedBatch(db, [invoiceChange()]);
    await service.apply(id, ['invoice:add:3'], caller);
    expect(invoiceRows()).toHaveLength(1);
    expect(invoices.afterCommit).not.toHaveBeenCalled();
    const { data: dry } = await service.revert(id, true, caller);
    expect(dry.revertable).toEqual([]);
    expect(dry.skipped).toHaveLength(1);
  });

  it('phiếu mới từ sheet Đối soát: trừ đúng khoản của hàng, không để hệ thống tự chia', async () => {
    const { db, service } = setup();
    const insurer = db.seedDebt({ partyType: 'INSURER', partyKey: '' });
    const id = seedBatch(db, [
      {
        draft: draft({
          debtLine: {
            debtId: insurer.id,
            partyType: 'INSURER',
            partyKey: '',
          },
        }),
      },
    ]);
    await service.apply(id, ['create:3'], caller);
    const [customer, target] = db.debts();
    expect(customer.settledAmount).toBe('0.00');
    expect(target.settledAmount).toBe('300.00');
    expect(db.vouchers()[0].caseId).toBe('case-1');
    const { data: dry } = await service.revert(id, true, caller);
    expect(dry.revertable).toHaveLength(1);
  });

  it('hóa đơn theo hạng mục: cấn vào khoản, lưu mã để hoàn tác; hoàn tác gỡ cấn rồi gỡ liên kết', async () => {
    const { db, service, debtInvoices, invoices, invoiceRows } = setup();
    invoiceRows().push({ id: 'lk-1', caseId: 'case-1', invoiceId: 'inv-1' });
    const id = seedBatch(db, [
      invoiceChange({ debtId: 'd1', invoiceAmount: 500 }),
    ]);
    await service.apply(id, ['invoice:add:3'], caller);
    expect(debtInvoices.allocateWithin).toHaveBeenCalledWith(
      expect.anything(),
      { branchId: undefined, strictBranchId: undefined },
      [{ invoiceId: 'inv-1', debtId: 'd1', amount: 500 }],
      // Sổ cấn hóa đơn từ chối lệnh không có khóa
      expect.objectContaining({ idempotencyKey: `recon:${id}:invoice:add:3` }),
    );
    expect(invoices.linkInTransaction).not.toHaveBeenCalled();
    expect(invoices.afterCommit).toHaveBeenCalledTimes(1);
    expect(db.rows(ReconciliationBatchGarage)[0].changes[0]).toMatchObject({
      allocationIds: ['al-1'],
      linkId: 'lk-1',
    });

    const query = db.manager.query.bind(db.manager);
    jest
      .spyOn(db.manager, 'query')
      .mockImplementation((sql: string, params?: unknown[]) => {
        if (sql.includes('count(*)::int AS n'))
          return Promise.resolve([{ n: 1 }]);
        if (sql.includes(') AS ok')) return Promise.resolve([{ ok: true }]);
        return query(sql, params);
      });
    await service.revert(id, false, caller);
    expect(debtInvoices.releaseWithin.mock.calls[0][2]).toEqual(['al-1']);
    expect(invoices.unlinkInTransaction).toHaveBeenCalledTimes(1);
  });

  describe('đổi, gỡ chứng từ đã gắn', () => {
    const voucher = (id: string, managementId: string | null) => ({
      id,
      voucherCode: id,
      voucherType: 'RECEIPT',
      caseId: 'case-1',
      amount: '300.00',
      transDate: '2026-12-05',
      status: 'PAID',
      source: 'MANUAL',
      isDeleted: false,
      cashflowManagementId: managementId,
    });
    const statement = (
      kind: 'LINK_CHANGE' | 'LINK_REMOVE',
      voucherId: string,
      from: string,
      to: string | null,
    ): Partial<ReconciliationGarageChange> => ({
      id: `st:${voucherId}`,
      kind,
      target: 'MANAGEMENT',
      voucherId,
      managementId: to,
      previous: { managementId: from },
      draft: null,
    });
    const managementOf = (db: ReturnType<typeof setup>['db'], id: string) =>
      db.vouchers().find((v) => v.id === id)!.cashflowManagementId;

    it('hai phiếu hoán đổi sao kê và một phiếu gỡ: ghi đúng, hoàn tác về đúng liên kết cũ', async () => {
      const { db, service, links } = setup();
      db.vouchers().push(
        voucher('v1', 'm1'),
        voucher('v2', 'm2'),
        voucher('v3', 'm3'),
      );
      const id = seedBatch(db, [
        statement('LINK_CHANGE', 'v1', 'm1', 'm2'),
        statement('LINK_CHANGE', 'v2', 'm2', 'm1'),
        statement('LINK_REMOVE', 'v3', 'm3', null),
      ]);
      await service.apply(id, ['st:v1', 'st:v2', 'st:v3'], caller);
      expect(['v1', 'v2', 'v3'].map((v) => managementOf(db, v))).toEqual([
        'm2',
        'm1',
        null,
      ]);
      // Gỡ hết rồi mới gắn: dòng tiền vừa nhả mới đủ chỗ cho phiếu kia
      expect(links.unlinkWithin.mock.invocationCallOrder[2]).toBeLessThan(
        links.linkWithin.mock.invocationCallOrder[0],
      );
      await service.revert(id, false, caller);
      expect(['v1', 'v2', 'v3'].map((v) => managementOf(db, v))).toEqual([
        'm1',
        'm2',
        'm3',
      ]);
    });

    it('sao kê đã bị người khác đổi: không ghi; gắn lại sau khi gỡ thì không hoàn tác', async () => {
      const { db, service } = setup();
      db.vouchers().push(voucher('v1', 'm9'));
      const id = seedBatch(db, [statement('LINK_REMOVE', 'v1', 'm1', null)]);
      await expect(service.apply(id, ['st:v1'], caller)).rejects.toBeInstanceOf(
        FlowRejectedException,
      );
      expect(managementOf(db, 'v1')).toBe('m9');
      db.vouchers()[0].cashflowManagementId = 'm1';
      await service.apply(id, ['st:v1'], caller);
      db.vouchers()[0].cashflowManagementId = 'm5';
      const { data } = await service.revert(id, true, caller);
      expect(data.skipped).toHaveLength(1);
    });

    it('đổi hóa đơn đã cấn: gỡ lần cấn cũ và liên kết, cấn hóa đơn mới; hoàn tác cấn lại số cũ', async () => {
      const { db, service, invoices, invoiceRows, debtInvoices, sources } =
        setup();
      invoiceRows().push({ id: 'lk-0', caseId: 'case-1', invoiceId: 'inv-0' });
      const query = db.manager.query.bind(db.manager);
      jest
        .spyOn(db.manager, 'query')
        .mockImplementation((sql: string, params?: unknown[]) => {
          if (sql.includes('count(*)::int AS n'))
            return Promise.resolve([{ n: 1 }]);
          if (sql.includes(') AS ok')) return Promise.resolve([{ ok: true }]);
          return query(sql, params);
        });
      const use = {
        linkId: 'lk-0',
        linkType: 'OUT' as const,
        note: 'ghi chú',
        allocations: [{ id: 'al-0', amount: 400 }],
      };
      const id = seedBatch(db, [
        {
          ...invoiceChange({ debtId: 'd1', invoiceAmount: 500 }),
          kind: 'LINK_CHANGE',
          previous: { invoiceId: 'inv-0', debtId: 'd1', ...use },
        },
      ]);
      // Có người cấn thêm sau lúc xem trước
      sources.invoiceUses.mockResolvedValueOnce([
        {
          ...use,
          allocations: [...use.allocations, { id: 'al-9', amount: 1 }],
        },
      ]);
      await expect(
        service.apply(id, ['invoice:add:3'], caller),
      ).rejects.toBeInstanceOf(FlowRejectedException);
      expect(debtInvoices.releaseWithin).not.toHaveBeenCalled();

      sources.invoiceUses.mockResolvedValueOnce([use]);
      await service.apply(id, ['invoice:add:3'], caller);
      expect(debtInvoices.releaseWithin.mock.calls[0][2]).toEqual(['al-0']);
      expect(invoices.unlinkInTransaction).toHaveBeenCalledWith(
        expect.anything(),
        undefined,
        'case-1',
        'lk-0',
      );
      expect(debtInvoices.allocateWithin.mock.calls[0][2]).toEqual([
        { invoiceId: 'inv-1', debtId: 'd1', amount: 500 },
      ]);

      invoiceRows().push({ id: 'lk-1', caseId: 'case-1', invoiceId: 'inv-1' });
      await service.revert(id, false, caller);
      expect(debtInvoices.releaseWithin.mock.calls[1][2]).toEqual(['al-1']);
      expect(invoices.linkInTransaction.mock.calls.at(-1)![3]).toEqual([
        { invoiceId: 'inv-0', linkType: 'OUT', note: 'ghi chú' },
      ]);
      expect(debtInvoices.allocateWithin.mock.calls[1][2]).toEqual([
        { invoiceId: 'inv-0', debtId: 'd1', amount: 400 },
      ]);
    });
  });

  it('lô từ web: ghi xong bỏ đúng ô đã ghi khỏi nháp, ô không chọn còn lại; ghi lại thì chặn, hoàn tác được', async () => {
    const { db, service } = setup();
    const id = seedBatch(db, [{}, {}]);
    const rows = db.rows(ReconciliationBatchGarage);
    const cells = { newDate: '2026-12-05', newAmount: 300 };
    const row = { caseCode: 'GR-1', category: 'Thu khách hàng', party: 'A' };
    Object.assign(rows[0], {
      channel: 'WEB',
      parentId: 'web-1',
      snapshot: { draftKeys: { 3: 'h1', 4: 'h2' } },
    });
    rows.push({
      id: 'web-1',
      kind: 'EXPORT',
      channel: 'WEB',
      status: 'EXPORTED',
      draftVersion: 4,
      draft: [
        { id: 'h1', ...row, cells: { ...cells, invoiceCode: 'HD-1' } },
        { id: 'h2', ...row, cells },
      ],
    });
    await service.apply(id, ['create:3'], caller);
    expect(rows[1]).toMatchObject({
      draftVersion: 5,
      draft: [
        { id: 'h1', cells: { invoiceCode: 'HD-1' } },
        { id: 'h2', cells },
      ],
    });
    await expect(
      service.apply(id, ['create:4'], caller),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(db.vouchers()).toHaveLength(1);
    const { data: dry } = await service.revert(id, true, caller);
    expect(dry.revertable).toHaveLength(1);
    await service.revert(id, false, caller);
    expect(
      db.rows(ReconciliationBatchGarage).find((b) => b.kind === 'REVERT'),
    ).toMatchObject({ channel: 'WEB', parentId: id });
  });

  it('lô từ web mà thu chi của phiếu đã đổi: chặn, nháp giữ nguyên', async () => {
    const { db, service } = setup();
    const id = seedBatch(db, [{}]);
    const rows = db.rows(ReconciliationBatchGarage);
    Object.assign(rows[0], {
      channel: 'WEB',
      parentId: 'web-1',
      snapshot: { draftKeys: { 3: 'h1' } },
    });
    const draftRows = [{ id: 'h1', cells: { newAmount: 300 } }];
    rows.push({ id: 'web-1', draft: draftRows, draftVersion: 1 });
    db.vouchers().push({
      id: 'other',
      caseId: 'case-1',
      voucherType: 'RECEIPT',
      status: 'PAID',
      amount: '50.00',
      transDate: '2026-12-01',
      isDeleted: false,
    });
    await expect(
      service.apply(id, ['create:3'], caller),
    ).rejects.toBeInstanceOf(FlowRejectedException);
    expect(rows[1]).toMatchObject({ draft: draftRows, draftVersion: 1 });
  });
});
