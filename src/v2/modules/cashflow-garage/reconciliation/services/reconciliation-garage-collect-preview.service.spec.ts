import { BadRequestException } from '@nestjs/common';

import type { ReconciliationBatchGarage } from '../entities/reconciliation-batch-garage.entity';
import { reconEntityKey } from '../helpers/reconciliation-garage-changes.helper';
import { voucherTexts } from '../helpers/reconciliation-garage-snapshot.helper';
import type { WorkParsedRow } from '../helpers/reconciliation-garage-work-parse.helper';
import {
  reconCase,
  reconEmptyWork,
  reconVoucher,
} from '../testing/reconciliation-garage.fixtures';
import { ReconciliationGarageCollectService } from './reconciliation-garage-collect.service';
import { ReconciliationGaragePreviewService } from './reconciliation-garage-preview.service';
import { ReconciliationGarageWorkPreviewService } from './reconciliation-garage-work-preview.service';

const CASES = [reconCase(), reconCase({ id: 'c2', code: 'GR-PDV-002' })];

function setup() {
  const saved: Partial<ReconciliationBatchGarage>[] = [];
  const batches = {
    create: (v: Partial<ReconciliationBatchGarage>) => v,
    save: jest.fn((v: Partial<ReconciliationBatchGarage>) => {
      const row = { ...v, id: `batch-${saved.length + 1}` };
      saved.push(row);
      return Promise.resolve(row);
    }),
    manager: { tag: 'manager' },
  };
  const lifecycle = { discardSiblings: jest.fn().mockResolvedValue(undefined) };
  const key = reconEntityKey('c1', 'v1');
  const state = (status: string) => ({
    status,
    isDeleted: false,
    branchId: 'b1',
  });
  const data = {
    cases: jest.fn().mockResolvedValue(CASES),
    vouchers: jest.fn().mockResolvedValue([reconVoucher()]),
    current: jest.fn().mockResolvedValue({
      vouchers: new Map([[key, voucherTexts(reconVoucher())]]),
      groups: new Map([
        ['c1', [key]],
        ['c2', []],
      ]),
    }),
    caseStates: jest.fn().mockResolvedValue(
      new Map([
        ['c1', state('COMPLETED')],
        ['c2', state('CANCELLED')],
      ]),
    ),
    managements: jest.fn().mockResolvedValue(new Map()),
    voucherLinkInfos: jest.fn().mockResolvedValue(new Map()),
    commissionErrors: jest.fn().mockResolvedValue(new Map()),
    linkedInvoices: jest.fn().mockResolvedValue(new Map()),
  };
  const pnl = { loadForCases: jest.fn().mockResolvedValue([]) };
  const sources = {
    access: jest
      .fn()
      .mockResolvedValue({ invoices: true, bank: true, cash: true }),
    caseFlags: jest.fn().mockResolvedValue(new Map()),
    load: jest.fn().mockResolvedValue(reconEmptyWork().sources),
    debtRooms: jest.fn().mockResolvedValue(new Map()),
    invoicedOnly: jest.fn().mockResolvedValue(new Map()),
  };
  const collector = new ReconciliationGarageCollectService(
    data as never,
    pnl as never,
    sources as never,
  );
  const previewer = new ReconciliationGaragePreviewService(
    batches as never,
    data as never,
    lifecycle as never,
    new ReconciliationGarageWorkPreviewService(data as never, sources as never),
  );
  return { saved, data, sources, collector, previewer, batches, lifecycle };
}

const scope = {
  dateFrom: '2026-12-01',
  dateTo: '2026-12-31',
  caseIds: null,
};

describe('ReconciliationGarageCollectService', () => {
  it('chụp PDV, phiếu thu chi; hóa đơn và sao kê lấy cả năm của kỳ', async () => {
    const { sources, collector } = setup();
    const out = await collector.collect(scope, 'u1', 2000);
    expect(Object.keys(out.snapshot.cases)).toEqual(['c1', 'c2']);
    expect(out.snapshot.rows.map((r) => r.voucherId)).toEqual(['v1']);
    const documents = { from: '2025-10-01', to: '2026-12-31' };
    expect(out.work.documents).toEqual(documents);
    expect(sources.load).toHaveBeenCalledWith(
      CASES,
      new Map(),
      { from: '2026-12-01', to: '2026-12-31' },
      { invoices: true, bank: true, cash: true },
      documents,
    );
  });

  it('không có PDV hoặc vượt trần: 400', async () => {
    const { data, collector } = setup();
    await expect(collector.collect(scope, 'u1', 1)).rejects.toThrow(
      /1 phiếu dịch vụ/,
    );
    data.cases.mockResolvedValue([]);
    await expect(collector.collect(scope, 'u1', 2000)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});

describe('ReconciliationGaragePreviewService', () => {
  it('điền 1 thu cho c1 và 1 thu cho c2 (đã hủy): CREATE cho c1, lỗi c2, lưu lô kênh WEB', async () => {
    const { saved, collector, previewer, batches, lifecycle } = setup();
    const { snapshot } = await collector.collect(scope, 'u1', 2000);
    const fill = (rowNumber: number, caseCode: string): WorkParsedRow => ({
      rowNumber,
      cells: {
        caseCode,
        category: 'Thu khách hàng',
        newDate: '2026-12-05',
        newAmount: 200,
        newMethod: 'Tiền mặt',
      },
    });
    const result = await previewer.preview({
      exported: {
        id: 'session-1',
        snapshot,
        caseIds: ['c1', 'c2'],
      } as unknown as ReconciliationBatchGarage,
      workRows: [fill(5, 'GR-PDV-001'), fill(6, 'GR-PDV-002')],
      draftKeys: { 5: 'new:a', 6: 'new:b' },
      userId: 'u1',
    });
    expect(result.changes).toEqual([
      expect.objectContaining({
        kind: 'CREATE',
        groupId: 'c1',
        rowNumber: 5,
        conflict: false,
        draft: expect.objectContaining({ amount: 200, status: 'PAID' }),
      }),
    ]);
    expect(result.errors).toEqual([
      expect.objectContaining({
        rowNumber: 6,
        sheet: 'WORK',
        message: 'PDV GR-PDV-002 đã hủy, không ghi thu chi',
      }),
    ]);
    expect(
      result.review.groups.flatMap((g) => g.rows).map((r) => r.status),
    ).toEqual(expect.arrayContaining(['CREATE', 'ERROR']));
    expect(saved).toEqual([
      expect.objectContaining({
        kind: 'UPLOAD',
        channel: 'WEB',
        status: 'PREVIEWED',
        parentId: 'session-1',
        caseIds: ['c1', 'c2'],
        snapshot: expect.objectContaining({
          draftKeys: { 5: 'new:a', 6: 'new:b' },
        }),
      }),
    ]);
    // Lô chờ cũ của cùng phiên thành Đã bỏ, trừ lô vừa tạo.
    expect(lifecycle.discardSiblings).toHaveBeenCalledWith(
      batches.manager,
      expect.objectContaining({ id: 'batch-1', parentId: 'session-1' }),
    );
  });
});
