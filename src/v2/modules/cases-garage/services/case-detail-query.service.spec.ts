import { ConflictException, NotFoundException } from '@nestjs/common';
import type { Repository } from 'typeorm';
import type { CaseGarage } from '../entities/case-garage.entity';
import { CaseDetailQueryService } from './case-detail-query.service';
import type { CaseListEnrichmentService } from './case-list-enrichment.service';

function makeService(row: unknown, moduleRef?: unknown) {
  const repo = {
    findOne: jest.fn().mockResolvedValue(row),
    count: jest.fn().mockResolvedValue(1),
  };
  const enrichment = {
    settlementSums: jest.fn().mockResolvedValue(new Map()),
    linkCounts: jest.fn().mockResolvedValue(new Map()),
    categoryRefs: jest.fn().mockResolvedValue(new Map()),
    ojInvoicedCaseIds: jest.fn().mockResolvedValue(new Set()),
    branchNames: jest.fn().mockResolvedValue(new Map([['erp-1', 'CN 1']])),
    voucherRows: jest.fn().mockResolvedValue(new Map()),
    journalItems: jest.fn().mockResolvedValue(null),
  };
  const config = {
    customAttributes: jest.fn().mockResolvedValue({ d1: 'đỏ' }),
  };
  const service = new CaseDetailQueryService(
    repo as unknown as Repository<CaseGarage>,
    enrichment as unknown as CaseListEnrichmentService,
    config as never,
    moduleRef as never,
  );
  return { service, repo, enrichment, config };
}

describe('CaseDetailQueryService', () => {
  it('không có vụ việc (khác chi nhánh, đã xóa) thì NotFound', async () => {
    const { service, enrichment, config } = makeService(null);
    await expect(service.findById('b1', 'x')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(enrichment.settlementSums).not.toHaveBeenCalled();
    expect(config.customAttributes).not.toHaveBeenCalled();
  });

  it('có chọn chi nhánh ERP thì ràng buộc branchId, chưa xóa mềm và chưa bị KGara xóa', async () => {
    const { service, repo } = makeService(null);
    await service.findByCode('b1', 'PS1').catch(() => undefined);
    const where = repo.findOne.mock.calls[0][0].where;
    expect(where).toMatchObject({
      caseCode: 'PS1',
      branchId: 'b1',
      isDeleted: false,
    });
    expect(where).not.toHaveProperty('branchExternalId');
    expect(where.externalDeletedAt).toBeDefined();
  });

  it('số phiếu trùng ở hai tài khoản thì báo Conflict, không đoán', async () => {
    const { service, repo } = makeService(null);
    repo.count.mockResolvedValue(2);
    await expect(service.findByCode(undefined, 'PS1')).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(repo.findOne).not.toHaveBeenCalled();
  });

  it('không chọn chi nhánh thì không lọc chi nhánh', async () => {
    const { service, repo } = makeService(null);
    await service.findById(undefined, 'x').catch(() => undefined);
    const where = repo.findOne.mock.calls[0][0].where;
    expect(where).toMatchObject({ id: 'x', isDeleted: false });
    expect(where).not.toHaveProperty('branchId');
    expect(where).not.toHaveProperty('branchExternalId');
  });

  it('trả chi tiết kèm services (bỏ dòng đã xóa phía KGara), không có rawData', async () => {
    const { service } = makeService({
      id: 'c1',
      origin: 'NATIVE',
      caseCode: 'PS1',
      branchExternalId: 'b1',
      totalAmountWithTax: '500',
      paidAmount: '0',
      excludeFromReports: false,
      excludeFromDebt: false,
      classificationManuallyCleared: false,
      createdAt: new Date(),
      updatedAt: new Date(),
      extraData: {},
      services: [
        { id: 's1', caseId: 'c1', lineNumber: 1, quantity: '1', extraData: {} },
        {
          id: 's2',
          caseId: 'c1',
          lineNumber: 2,
          externalDeletedAt: new Date(),
          extraData: {},
        },
      ],
    });
    const item = await service.findById('b1', 'c1');
    expect(item).toMatchObject({
      id: 'c1',
      caseCode: 'PS1',
      totalAmountWithTax: 500,
    });
    expect(item.services?.map((s) => s.id)).toEqual(['s1']);
    expect(item).not.toHaveProperty('rawData');
  });

  it('trả tiền từng bên theo sổ khi sổ khớp; không có sổ thì null', async () => {
    const { service, enrichment } = makeService({
      id: 'c1',
      origin: 'NATIVE',
      totalAmountWithTax: '500',
      createdAt: new Date(),
      updatedAt: new Date(),
      services: [],
    });
    expect((await service.findById('b1', 'c1')).payerCollection).toBeNull();
    enrichment.settlementSums.mockResolvedValue(
      new Map([
        [
          'c1',
          {
            receipts: 350,
            payments: 0,
            paymentAmounts: [],
            ledger: {
              original: 500,
              settled: 350,
              overCollected: 50,
              customerOutstanding: 0,
              insurerOutstanding: 200,
              insurerOriginal: 200,
              insurerSettled: 0,
              insurerOverCollected: 0,
            },
          },
        ],
      ]),
    );
    expect((await service.findById('b1', 'c1')).payerCollection).toEqual({
      customer: { due: 300, paid: 350, outstanding: 0, overCollected: 50 },
      insurer: { due: 200, paid: 0, outstanding: 200, overCollected: 0 },
    });
  });

  it('phiếu KGara lấy tiền GCN của dòng từ bút toán; phiếu nhập tay không đọc bút toán', async () => {
    const row = (origin: string) => ({
      id: 'c1',
      origin,
      caseCode: 'GR-1',
      createdAt: new Date(),
      updatedAt: new Date(),
      services: [
        { id: 's1', lineNumber: 1, description: 'Phay mâm', extraData: {} },
      ],
    });
    const kgara = makeService(row('KGARA_SYNC'));
    kgara.enrichment.journalItems.mockResolvedValue([
      { TaiKhoanNoCode: '1542', ChiPhi: 300, NoiDung: 'GC [51A] Phay mâm' },
      { TaiKhoanNoCode: '1542', ChiPhi: 50, NoiDung: 'GC [51A] Việc khác' },
    ]);
    const item = await kgara.service.findById('b1', 'c1');
    expect(item.services?.[0]).toMatchObject({
      isOutsourced: true,
      outsourceCost: 300,
    });
    expect(item.unallocatedOutsourceCost).toBe(50);

    const native = makeService(row('NATIVE'));
    await native.service.findById('b1', 'c1');
    expect(native.enrichment.journalItems).not.toHaveBeenCalled();
  });

  it('trả customAttributes của đúng vụ việc', async () => {
    const { service, config } = makeService({
      id: 'c1',
      origin: 'NATIVE',
      caseCode: 'PS1',
      services: [],
    });
    const detail = await service.findById(undefined, 'c1');
    expect(detail.customAttributes).toEqual({ d1: 'đỏ' });
    expect(config.customAttributes).toHaveBeenCalledWith('c1');
  });

  it('trả quoteDetail và field báo giá của dòng; thiếu thì null', async () => {
    const row = {
      id: 'c1',
      origin: 'KGARA_SYNC',
      caseCode: 'PS1',
      quoteDetail: { customerPhone: '0900', hasVatInvoice: true },
      services: [
        {
          id: 's1',
          lineNumber: 1,
          printGroupName: 'Phụ tùng',
          isInsurance: false,
          insuranceApprovedAmount: '0.00',
          totalCost: '120.50',
          costAllocationType: 'MANUAL_ERP',
        },
        { id: 's2', lineNumber: 2 },
      ],
    };
    const detail = await makeService(row).service.findById(undefined, 'c1');
    expect(detail.quoteDetail).toEqual(row.quoteDetail);
    expect(detail.services?.[0]).toMatchObject({
      printGroupName: 'Phụ tùng',
      isInsurance: false,
      insuranceApprovedAmount: 0,
      totalCost: 120.5,
      costAllocationType: 'MANUAL_ERP',
    });
    expect(detail.services?.[1]).toMatchObject({
      isInsurance: null,
      totalCost: null,
    });
    const empty = makeService({ ...row, quoteDetail: undefined });
    await expect(
      empty.service.findById(undefined, 'c1'),
    ).resolves.toMatchObject({ quoteDetail: null });
  });

  it('stock: chi tiết phiếu kèm phiếu xuất kho liên kết khi tính năng bật', async () => {
    const issue = {
      id: 'i1',
      voucherNo: 'GSI-20261222-001',
      status: 'DRAFT',
      pendingReason: 'INSUFFICIENT_STOCK',
      pendingItemCodes: ['PT-000001'],
    };
    const port = {
      enabledFrom: () => new Date('2026-12-01'),
      syncCase: jest.fn(),
      findByCase: jest.fn().mockResolvedValue(issue),
    };
    const { service } = makeService(
      { id: 'c1', caseCode: 'PS1', services: [] },
      { get: () => port },
    );
    const detail = await service.findById(undefined, 'c1');
    expect(detail.stockIssue).toEqual(issue);
    expect(port.findByCase).toHaveBeenCalledWith('c1', undefined);
  });

  it('stock: tính năng tắt hoặc không có module kho thì stockIssue = null', async () => {
    const off = makeService(
      { id: 'c1', caseCode: 'PS1', services: [] },
      { get: () => ({ enabledFrom: () => null, findByCase: jest.fn() }) },
    );
    expect((await off.service.findById(undefined, 'c1')).stockIssue).toBeNull();
    const none = makeService({ id: 'c1', caseCode: 'PS1', services: [] });
    expect(
      (await none.service.findById(undefined, 'c1')).stockIssue,
    ).toBeNull();
  });
});
