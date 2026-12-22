import { BadRequestException, NotFoundException } from '@nestjs/common';
import * as ExcelJS from 'exceljs';

import type { ReconciliationBatchFinance } from '../entities/reconciliation-batch-finance.entity';
import { RECON_SHEET } from '../helpers/reconciliation-finance-columns';
import { ReconciliationFinanceFileService } from './reconciliation-finance-file.service';

async function upload(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(RECON_SHEET);
  ws.addRow(['Mã', 'Số cấn']);
  ws.addRow(['BNK-1', 700]);
  ws.addRow(['BNK-2', 100]);
  ws.addRow(['BNK-3', 50]);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

function setup(found: object | null, original?: Buffer) {
  const batches = { update: jest.fn() };
  const attachments = {
    upload: jest.fn(async () => ({
      id: 'f1',
      fileName: 'a.xlsx',
      fileKey: 'k',
    })),
    find: jest.fn(async () => found),
    download: jest.fn(async () => original ?? Buffer.from('x')),
  };
  const service = new ReconciliationFinanceFileService(
    batches as never,
    attachments as never,
  );
  return { service, batches, attachments };
}

describe('ReconciliationFinanceFileService', () => {
  it('lưu file rồi gắn vào lô', async () => {
    const { service, batches } = setup(null);
    const batch = { id: 'b1' } as never;
    await service.store(batch, 'a.xlsx', Buffer.from('x'), 'u1');
    expect(batches.update).toHaveBeenCalledWith('b1', {
      fileName: 'a.xlsx',
      fileAttachmentId: 'f1',
    });
  });

  it('đọc file của lô; lô không còn file thì 404', async () => {
    const ok = setup({ id: 'f1', fileName: 'a.xlsx', fileKey: 'k' });
    await expect(
      ok.service.read({ id: 'b1', fileAttachmentId: 'f1' } as never),
    ).resolves.toMatchObject({ fileName: 'a.xlsx' });
    expect(ok.attachments.download).toHaveBeenCalledWith('k');
    await expect(
      setup(null).service.read({ id: 'b1' } as never),
    ).rejects.toThrow(NotFoundException);
  });

  it('file kết quả chỉ có với lô upload đã áp', async () => {
    await expect(
      setup(null).service.readResult(
        { id: 'b1', kind: 'UPLOAD', status: 'PREVIEWED' } as never,
        'u1',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('dựng file kết quả: cột "Kết quả" theo dòng đã áp, bỏ qua, lỗi, không đổi', async () => {
    const original = await upload();
    const { service, attachments, batches } = setup(
      { id: 'f1', fileName: 'a.xlsx', fileKey: 'k' },
      original,
    );
    attachments.find
      .mockResolvedValueOnce({ id: 'f1', fileName: 'a.xlsx', fileKey: 'k' })
      .mockResolvedValueOnce(null);
    const batch = {
      id: 'b1',
      kind: 'UPLOAD',
      status: 'APPLIED',
      fileName: 'a.xlsx',
      fileAttachmentId: 'f1',
      snapshot: {
        rows: [{ rowNumber: 2 }, { rowNumber: 3 }],
        errors: [{ rowNumber: 4, message: 'Vượt dư' }],
      },
      changes: [
        { id: 'c1', rowNumber: 2, applied: true },
        { id: 'c2', rowNumber: 3, applied: false },
      ],
    } as unknown as ReconciliationBatchFinance;
    const out = await service.storeResult(batch, 'u1');
    expect(out.fileName).toBe('a-ket-qua.xlsx');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(out.buffer as unknown as ArrayBuffer);
    const ws = wb.getWorksheet(RECON_SHEET)!;
    expect([1, 2, 3, 4].map((r) => ws.getRow(r).getCell(3).value)).toEqual([
      'Kết quả',
      'Đã áp dụng',
      'Bỏ qua',
      'Lỗi: Vượt dư',
    ]);
    expect(batches.update).toHaveBeenCalledWith(
      'b1',
      expect.objectContaining({
        snapshot: expect.objectContaining({
          resultFile: expect.objectContaining({ attachmentId: 'f1' }),
        }),
      }),
    );
  });
});
