import { BadRequestException } from '@nestjs/common';
import * as ExcelJS from 'exceljs';

import type { ReconciliationBatchGarage } from '../entities/reconciliation-batch-garage.entity';
import { reconEntityKey } from '../helpers/garage-recon-changes.helper';
import {
  GARAGE_RECON_SHEET,
  garageReconColumnLetter as col,
} from '../helpers/garage-recon-columns';
import { parseGarageReconFile } from '../helpers/garage-recon-parse.helper';
import { voucherTexts } from '../helpers/garage-recon-snapshot.helper';
import { reconCase, reconVoucher } from '../testing/garage-recon.fixtures';
import type { GarageReconDataService } from './garage-recon-data.service';
import {
  exportFileName,
  GarageReconExportService,
} from './garage-recon-export.service';
import type { GarageReconFileService } from './garage-recon-file.service';
import { GarageReconPreviewService } from './garage-recon-preview.service';

function setup() {
  const saved: Partial<ReconciliationBatchGarage>[] = [];
  const batches = {
    create: (v: Partial<ReconciliationBatchGarage>) => v,
    save: jest.fn((v: Partial<ReconciliationBatchGarage>) => {
      const row = { ...v, id: `batch-${saved.length + 1}` };
      saved.push(row);
      return Promise.resolve(row);
    }),
  };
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
    commissionErrors: jest.fn().mockResolvedValue(new Map()),
  };
  const files = { store: jest.fn().mockResolvedValue(undefined) };
  const exporter = new GarageReconExportService(
    batches as never,
    data as unknown as GarageReconDataService,
    files as unknown as GarageReconFileService,
  );
  const previewer = new GarageReconPreviewService(
    batches as never,
    data as unknown as GarageReconDataService,
    files as unknown as GarageReconFileService,
  );
  return { saved, data, files, exporter, previewer };
}

const scope = {
  branchId: 'b1',
  dateFrom: '2026-12-01',
  dateTo: '2026-12-31',
  caseIds: null,
};

describe('GarageReconExportService', () => {
  it('lưu lô EXPORT có ảnh chụp và PDV, lưu file, trả buffer', async () => {
    const { saved, files, exporter } = setup();
    const out = await exporter.export(scope, 'u1');
    expect(saved[0]).toMatchObject({
      kind: 'EXPORT',
      status: 'EXPORTED',
      branchId: 'b1',
      caseIds: ['c1', 'c2'],
      actorId: 'u1',
    });
    expect(
      (saved[0].snapshot as { rows: unknown[] }).rows.length,
    ).toBeGreaterThan(0);
    expect(files.store).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'batch-1' }),
      'doi-chieu-pdv-2026-12-01_2026-12-31.xlsx',
      out.buffer,
      'u1',
    );
    expect(out).toMatchObject({ batchId: 'batch-1', caseCount: 2 });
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
      'doi-chieu-pdv-GR-1.xlsx',
    );
    expect(
      exportFileName(
        { branchId: null, dateFrom: null, dateTo: null, caseIds: null },
        'x',
      ),
    ).toBe('doi-chieu-pdv.xlsx');
  });
});

describe('GarageReconPreviewService', () => {
  it('file điền 1 thu cho c1 và 1 thu cho c2 (đã hủy): CREATE cho c1, lỗi c2, lưu lô PREVIEWED', async () => {
    const { saved, files, exporter, previewer } = setup();
    const out = await exporter.export(scope, 'u1');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(out.buffer as unknown as ArrayBuffer);
    const ws = wb.getWorksheet(GARAGE_RECON_SHEET)!;
    for (const row of [3, 5]) {
      ws.getCell(`${col('type')}${row}`).value = 'Thu';
      ws.getCell(`${col('date')}${row}`).value = '2026-12-05';
      ws.getCell(`${col('amount')}${row}`).value = 200;
      ws.getCell(`${col('method')}${row}`).value = 'Tiền mặt';
      ws.getCell(`${col('content')}${row}`).value = '2. Tất toán';
    }
    const buffer = Buffer.from(await wb.xlsx.writeBuffer());
    const parsed = await parseGarageReconFile(buffer);
    expect(parsed.batchId).toBe('batch-1');

    const result = await previewer.preview({
      exported: saved[0] as ReconciliationBatchGarage,
      parsed,
      file: { originalname: 'up.xlsx', buffer },
      branchId: 'b1',
      userId: 'u1',
    });
    expect(result.changes).toEqual([
      expect.objectContaining({
        kind: 'CREATE',
        groupId: 'c1',
        rowNumber: 3,
        conflict: false,
        draft: expect.objectContaining({ amount: 200, status: 'PAID' }),
      }),
    ]);
    expect(result.errors).toEqual([
      { rowNumber: 5, message: 'PDV GR-PDV-002 đã hủy, không ghi thu chi' },
    ]);
    expect(saved[1]).toMatchObject({
      kind: 'UPLOAD',
      status: 'PREVIEWED',
      parentId: 'batch-1',
      caseIds: ['c1', 'c2'],
    });
    expect(files.store).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: 'batch-2' }),
      'up.xlsx',
      buffer,
      'u1',
    );
  });
});
