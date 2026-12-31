import { BadRequestException } from '@nestjs/common';
import * as ExcelJS from 'exceljs';

import type { ReconciliationBatchGarage } from '../entities/reconciliation-batch-garage.entity';
import { reconEntityKey } from '../helpers/reconciliation-garage-changes.helper';
import {
  RECONCILIATION_GARAGE_SHEET,
  reconciliationGarageColumnLetter as col,
} from '../helpers/reconciliation-garage-columns';
import {
  invoiceLookupKey,
  type ReconciliationGarageInvoiceCandidate,
} from '../helpers/reconciliation-garage-invoice-changes.helper';
import { RECONCILIATION_GARAGE_INVOICE_SHEET } from '../helpers/reconciliation-garage-invoice-sheet.helper';
import { parseReconciliationGarageFile } from '../helpers/reconciliation-garage-parse.helper';
import { voucherTexts } from '../helpers/reconciliation-garage-snapshot.helper';
import {
  dropWorkSheets,
  reconCase,
  reconEmptyWork,
  reconVoucher,
} from '../testing/reconciliation-garage.fixtures';
import type { ReconciliationGarageBatchService } from './reconciliation-garage-batch.service';
import type { ReconciliationGarageDataService } from './reconciliation-garage-data.service';
import {
  exportFileName,
  ReconciliationGarageExportService,
} from './reconciliation-garage-export.service';
import type { CasePnlDetailService } from '@/v2/modules/cases-garage/services/case-pnl-detail.service';

import type { ReconciliationGarageFileService } from './reconciliation-garage-file.service';
import { ReconciliationGaragePreviewService } from './reconciliation-garage-preview.service';
import type { ReconciliationGarageSourcesService } from './reconciliation-garage-sources.service';
import { ReconciliationGarageWorkPreviewService } from './reconciliation-garage-work-preview.service';

function setup() {
  const saved: Partial<ReconciliationBatchGarage>[] = [];
  const batches = {
    create: (v: Partial<ReconciliationBatchGarage>) => v,
    save: jest.fn((v: Partial<ReconciliationBatchGarage>) => {
      const row = { ...v, id: `batch-${saved.length + 1}` };
      saved.push(row);
      return Promise.resolve(row);
    }),
    update: jest.fn().mockResolvedValue({ affected: 0 }),
    manager: { tag: 'manager' },
  };
  const lifecycle = { discardSiblings: jest.fn().mockResolvedValue(undefined) };
  const data = {
    cases: jest
      .fn()
      .mockResolvedValue([
        reconCase(),
        reconCase({ id: 'c2', code: 'GR-PDV-002' }),
      ]),
    vouchers: jest.fn().mockResolvedValue([reconVoucher()]),
    current: jest.fn().mockResolvedValue({
      vouchers: new Map([
        [reconEntityKey('c1', 'v1'), voucherTexts(reconVoucher())],
      ]),
      groups: new Map([
        ['c1', [reconEntityKey('c1', 'v1')]],
        ['c2', []],
      ]),
    }),
    caseStates: jest.fn().mockResolvedValue(
      new Map([
        ['c1', { status: 'COMPLETED', isDeleted: false, branchId: 'b1' }],
        ['c2', { status: 'CANCELLED', isDeleted: false, branchId: 'b1' }],
      ]),
    ),
    managements: jest.fn().mockResolvedValue(new Map()),
    voucherLinkInfos: jest.fn().mockResolvedValue(
      new Map([
        [
          'v1',
          {
            id: 'v1',
            voucherType: 'RECEIPT',
            amount: 300,
            status: 'PAID',
            isDeleted: false,
            managementId: null,
          },
        ],
      ]),
    ),
    commissionErrors: jest.fn().mockResolvedValue(new Map()),
    invoiceLinks: jest.fn().mockResolvedValue([
      {
        caseId: 'c1',
        linkId: 'l0',
        invoiceId: 'inv-0',
        linkType: 'OUT',
        serialNo: '1C26TAA',
        invoiceNo: '00000099',
        sellerTaxCode: '',
      },
    ]),
    linkedInvoices: jest
      .fn()
      .mockResolvedValue(new Map([['c1', new Set(['inv-0'])]])),
    // Tra theo khóa `ký hiệu|số chuẩn hóa|chiều|MST`.
    findInvoices: jest.fn(
      (candidates: ReconciliationGarageInvoiceCandidate[]) => {
        const db: Record<string, string[]> = {
          '1C26TAA|123|OUT|': ['inv-1'],
          '1C26TAA|99|OUT|': ['inv-0'],
          'K26TBB|7|IN|0101': ['inv-2', 'inv-3'],
        };
        return Promise.resolve(
          new Map(
            candidates.map((c) => [
              invoiceLookupKey(c),
              db[invoiceLookupKey(c)] ?? [],
            ]),
          ),
        );
      },
    ),
  };
  const files = { storeOrDiscard: jest.fn().mockResolvedValue(undefined) };
  const pnl = {
    loadForCases: jest
      .fn()
      .mockResolvedValue([
        { caseId: 'c1', caseCode: 'GR-PDV-001', revenue: 900, cost: 400 },
      ]),
  };
  const access = { invoices: true, bank: true, cash: true };
  const sources = {
    access: jest.fn().mockResolvedValue(access),
    caseFlags: jest.fn().mockResolvedValue(new Map()),
    load: jest.fn().mockResolvedValue(reconEmptyWork().sources),
    debtRooms: jest.fn().mockResolvedValue(new Map()),
    findInvoices: jest.fn().mockResolvedValue(new Map()),
  };
  const exporter = new ReconciliationGarageExportService(
    batches as never,
    data as unknown as ReconciliationGarageDataService,
    files as unknown as ReconciliationGarageFileService,
    pnl as unknown as CasePnlDetailService,
    sources as unknown as ReconciliationGarageSourcesService,
  );
  const previewer = new ReconciliationGaragePreviewService(
    batches as never,
    data as unknown as ReconciliationGarageDataService,
    files as unknown as ReconciliationGarageFileService,
    lifecycle as unknown as ReconciliationGarageBatchService,
    new ReconciliationGarageWorkPreviewService(
      data as unknown as ReconciliationGarageDataService,
      sources as unknown as ReconciliationGarageSourcesService,
    ),
  );
  return {
    saved,
    data,
    sources,
    files,
    pnl,
    exporter,
    previewer,
    batches,
    lifecycle,
  };
}

const scope = {
  dateFrom: '2026-12-01',
  dateTo: '2026-12-31',
  caseIds: null,
};

describe('ReconciliationGarageExportService', () => {
  it('lưu lô EXPORT có ảnh chụp và PDV, lưu file, trả buffer', async () => {
    const { saved, files, exporter } = setup();
    const out = await exporter.export(scope, 'u1');
    expect(saved[0]).toMatchObject({
      kind: 'EXPORT',
      status: 'EXPORTED',
      branchId: null,
      caseIds: ['c1', 'c2'],
      actorId: 'u1',
    });
    expect(
      (saved[0].snapshot as { rows: unknown[] }).rows.length,
    ).toBeGreaterThan(0);
    expect(files.storeOrDiscard).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'batch-1' }),
      'doi-soat-pdv-2026-12-01_2026-12-31.xlsx',
      out.buffer,
      'u1',
    );
    expect(out).toMatchObject({ batchId: 'batch-1', caseCount: 2 });
  });

  it('dòng PDV có cột Chi tiết trong kỳ và hóa đơn đã gắn, ngay trên dòng phiếu', async () => {
    const { pnl, exporter } = setup();
    const out = await exporter.export(scope, 'u1');
    expect(pnl.loadForCases).toHaveBeenCalledWith(['c1', 'c2']);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(out.buffer as unknown as ArrayBuffer);
    const ws = wb.getWorksheet(RECONCILIATION_GARAGE_SHEET)!;
    expect(ws.getCell(`${col('rowKey')}6`).value).toBe('CASE:c1');
    expect(ws.getCell(`${col('revenue')}6`).value).toMatchObject({
      result: 900,
    });
    expect(ws.getCell(`${col('linkedInvoices')}6`).value).toBe(
      '1C26TAA-00000099',
    );
    expect(ws.getCell(`${col('voucherCode')}7`).value).toBe('PT-001');
    expect(ws.getCell(`${col('revenue')}7`).value).toBeNull();
    expect(ws.getCell(`${col('rowKey')}9`).value).toBe('CASE:c2');
    expect(ws.getCell(`${col('licensePlate')}9`).value).toBe('30A-1');
  });

  it('lưu file lỗi: export ném lại lỗi (lô đã được storeOrDiscard xóa)', async () => {
    const { files, exporter } = setup();
    const failure = new Error('storage down');
    files.storeOrDiscard.mockRejectedValueOnce(failure);
    await expect(exporter.export(scope, 'u1')).rejects.toBe(failure);
  });

  it('không có PDV hoặc vượt trần: 400', async () => {
    const empty = setup();
    empty.data.cases.mockResolvedValue([]);
    await expect(empty.exporter.export(scope, 'u1')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    const many = setup();
    many.data.cases.mockResolvedValue(
      Array.from({ length: 2001 }, (_, i) => reconCase({ id: `c${i}` })),
    );
    await expect(many.exporter.export(scope, 'u1')).rejects.toThrow(
      /2000 phiếu dịch vụ/,
    );
  });

  it('tên file theo PDV, theo kỳ, hoặc mặc định', () => {
    expect(exportFileName({ ...scope, caseIds: ['c1'] }, 'GR-1')).toBe(
      'doi-soat-pdv-GR-1.xlsx',
    );
    expect(
      exportFileName({ dateFrom: null, dateTo: null, caseIds: null }, 'x'),
    ).toBe('doi-soat-pdv.xlsx');
  });
});

/** Lô xuất từ bản cũ: ảnh chụp chưa có phần Đối soát. */
const legacyBatch = (batch: Partial<ReconciliationBatchGarage>) => {
  const { work: _work, ...snapshot } = batch.snapshot as Record<
    string,
    unknown
  >;
  return { ...batch, snapshot } as unknown as ReconciliationBatchGarage;
};

describe('ReconciliationGaragePreviewService', () => {
  it('file điền 1 thu cho c1 và 1 thu cho c2 (đã hủy): CREATE cho c1, lỗi c2, lưu lô PREVIEWED', async () => {
    const { saved, files, exporter, previewer, batches, lifecycle } = setup();
    const out = await exporter.export(scope, 'u1');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(out.buffer as unknown as ArrayBuffer);
    dropWorkSheets(wb);
    const ws = wb.getWorksheet(RECONCILIATION_GARAGE_SHEET)!;
    // Dòng 6 là PDV c1, 7 phiếu PT-001, 8 trống; dòng 9 là PDV c2, 10 trống.
    for (const row of [8, 10]) {
      ws.getCell(`${col('type')}${row}`).value = 'Thu';
      ws.getCell(`${col('date')}${row}`).value = '2026-12-05';
      ws.getCell(`${col('amount')}${row}`).value = 200;
      ws.getCell(`${col('method')}${row}`).value = 'Tiền mặt';
      ws.getCell(`${col('content')}${row}`).value = '2. Tất toán';
    }
    const buffer = Buffer.from(await wb.xlsx.writeBuffer());
    const parsed = await parseReconciliationGarageFile(buffer);
    expect(parsed.batchId).toBe('batch-1');

    const result = await previewer.preview({
      exported: legacyBatch(saved[0]),
      parsed,
      file: { originalname: 'up.xlsx', buffer },
      userId: 'u1',
    });
    expect(result.changes).toEqual([
      expect.objectContaining({
        kind: 'CREATE',
        groupId: 'c1',
        rowNumber: 8,
        conflict: false,
        draft: expect.objectContaining({ amount: 200, status: 'PAID' }),
      }),
    ]);
    expect(result.review.groups.map((g) => g.caseCode)).toEqual(
      expect.arrayContaining(['GR-PDV-001', 'GR-PDV-002']),
    );
    expect(
      result.review.groups.flatMap((g) => g.rows).map((r) => r.status),
    ).toEqual(expect.arrayContaining(['CREATE', 'ERROR']));
    expect(result.errors).toEqual([
      expect.objectContaining({
        rowNumber: 10,
        message: 'PDV GR-PDV-002 đã hủy, không ghi thu chi',
      }),
    ]);
    expect(saved[1]).toMatchObject({
      changeCount: expect.any(Number),
      appliedCount: 0,
      kind: 'UPLOAD',
      status: 'PREVIEWED',
      parentId: 'batch-1',
      caseIds: ['c1', 'c2'],
    });
    expect(files.storeOrDiscard).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: 'batch-2' }),
      'up.xlsx',
      buffer,
      'u1',
    );
    // Lô chờ cũ của cùng file xuất thành Đã bỏ, trừ lô vừa tạo.
    expect(lifecycle.discardSiblings).toHaveBeenCalledWith(
      batches.manager,
      expect.objectContaining({ id: 'batch-2', parentId: 'batch-1' }),
    );
  });

  it('điền Mã dòng tiền cho phiếu có sẵn chưa gắn: LINK_ADD(MANAGEMENT) chọn được', async () => {
    const { saved, data, exporter, previewer } = setup();
    data.managements.mockResolvedValue(
      new Map([
        [
          'NH-001',
          {
            id: 'm1',
            voucher_code: 'NH-001',
            source_type: 'BANK',
            voucher_type: 'RECEIPT',
            amount: 1000,
            branch_id: null,
            branch_ids: [],
            used_by_others: 0,
          },
        ],
      ]),
    );
    const out = await exporter.export(scope, 'u1');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(out.buffer as unknown as ArrayBuffer);
    dropWorkSheets(wb);
    const ws = wb.getWorksheet(RECONCILIATION_GARAGE_SHEET)!;
    ws.getCell(`${col('managementCode')}7`).value = 'NH-001';
    const buffer = Buffer.from(await wb.xlsx.writeBuffer());
    const result = await previewer.preview({
      exported: legacyBatch(saved[0]),
      parsed: await parseReconciliationGarageFile(buffer),
      file: { originalname: 'up.xlsx', buffer },
      userId: 'u1',
    });
    expect(result.errors).toEqual([]);
    expect(result.changes).toEqual([
      expect.objectContaining({
        kind: 'LINK_ADD',
        target: 'MANAGEMENT',
        voucherId: 'v1',
        managementId: 'm1',
        after: 'NH-001',
        conflict: false,
      }),
    ]);
    expect(data.voucherLinkInfos).toHaveBeenCalledWith(['v1']);
  });

  it('sheet Hóa đơn: dòng mới thành LINK_ADD(INVOICE); không thấy, trùng nhiều, đã gắn, xóa dòng cũ', async () => {
    const { saved, exporter, previewer } = setup();
    const out = await exporter.export(scope, 'u1');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(out.buffer as unknown as ArrayBuffer);
    dropWorkSheets(wb);
    const ws = wb.getWorksheet(RECONCILIATION_GARAGE_INVOICE_SHEET)!;
    // Hàng 2 ví dụ, hàng 3 hóa đơn đã gắn (tải sẵn).
    expect(ws.getCell('A3').value).toBe('GR-PDV-001');
    expect(ws.getCell('D3').value).toBe('00000099');
    ws.spliceRows(3, 1);
    const fill = (row: number, values: (string | null)[]) =>
      values.forEach((v, i) => (ws.getRow(row).getCell(i + 1).value = v));
    fill(3, ['GR-PDV-001', 'Ra', '1C26TAA', '00123', null, 'gắn mới']);
    fill(4, ['GR-PDV-001', null, '1C26TAA', '99', null, null]);
    fill(5, ['GR-PDV-001', 'Ra', 'XX', '1', null, null]);
    fill(6, ['GR-PDV-001', 'Vào', 'K26TBB', '7', '0101', null]);
    fill(7, ['GR-PDV-001', 'Vào', 'K26TBB', '7', null, null]);
    fill(8, ['GR-PDV-404', 'Ra', '1C26TAA', '123', null, null]);
    const buffer = Buffer.from(await wb.xlsx.writeBuffer());
    const parsed = await parseReconciliationGarageFile(buffer);
    expect(parsed.invoiceRows).toHaveLength(6);
    const result = await previewer.preview({
      exported: legacyBatch(saved[0]),
      parsed,
      file: { originalname: 'up.xlsx', buffer },
      userId: 'u1',
    });
    expect(result.changes).toEqual([
      expect.objectContaining({
        kind: 'MISSING',
        target: 'INVOICE',
        groupId: 'c1',
        before: '1C26TAA 00000099',
        conflict: false,
      }),
      expect.objectContaining({
        id: 'invoice:add:3',
        kind: 'LINK_ADD',
        target: 'INVOICE',
        groupId: 'c1',
        invoiceId: 'inv-1',
        linkType: 'OUT',
        invoiceNote: 'gắn mới',
        after: '1C26TAA 00123',
      }),
    ]);
    expect(result.errors.map((e) => [e.rowNumber, e.message])).toEqual([
      [5, 'Hóa đơn: Không tìm thấy hóa đơn XX 1'],
      [6, 'Hóa đơn: Có 2 hóa đơn K26TBB 7, hãy điền MST người bán'],
      [7, 'Hóa đơn: Hóa đơn vào phải có MST người bán'],
      [8, 'Hóa đơn: Mã PDV GR-PDV-404 không có trong file'],
    ]);
    expect(result.errors.every((e) => e.sheet === 'INVOICE')).toBe(true);
    expect(result.errors[0].hint).toContain('Hóa đơn V2');
    expect(result.errors[1].hint).toContain('MST người bán');
  });

  it('file cũ không có sheet Hóa đơn: bỏ qua phần hóa đơn', async () => {
    const { saved, data, exporter, previewer } = setup();
    const out = await exporter.export(scope, 'u1');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(out.buffer as unknown as ArrayBuffer);
    dropWorkSheets(wb);
    wb.removeWorksheet(
      wb.getWorksheet(RECONCILIATION_GARAGE_INVOICE_SHEET)!.id,
    );
    const buffer = Buffer.from(await wb.xlsx.writeBuffer());
    const parsed = await parseReconciliationGarageFile(buffer);
    expect(parsed.invoiceRows).toBeNull();
    const result = await previewer.preview({
      exported: legacyBatch(saved[0]),
      parsed,
      file: { originalname: 'up.xlsx', buffer },
      userId: 'u1',
    });
    expect(result).toMatchObject({ changes: [], errors: [] });
    expect(data.findInvoices).not.toHaveBeenCalled();
  });
});
