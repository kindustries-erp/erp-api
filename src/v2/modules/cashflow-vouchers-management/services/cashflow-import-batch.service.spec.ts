import { NotFoundException } from '@nestjs/common';
import type { DataSource, Repository } from 'typeorm';

import type { FileAttachment } from '@/v2/modules/file-attachments-management/entities/file-attachment.entity';
import type { FileAttachmentCommandService } from '@/v2/modules/file-attachments-management/services/file-attachment-command.service';
import type { FileStorageGateway } from '@/v2/modules/file-attachments-management/services/file-storage.gateway';

import { CashflowImportBatchService } from './cashflow-import-batch.service';

function setup(opts: { rows?: unknown[]; file?: unknown } = {}) {
  const query = jest.fn((sql: string, _params: unknown[]) =>
    Promise.resolve(
      sql.includes('count(*)') ? [{ total: 21 }] : (opts.rows ?? []),
    ),
  );
  const attachments = { findOne: jest.fn().mockResolvedValue(opts.file) };
  const uploader = { upload: jest.fn().mockResolvedValue([]) };
  const storage = {
    downloadBuffer: jest.fn().mockResolvedValue(Buffer.from('gốc')),
  };
  const svc = new CashflowImportBatchService(
    { query } as unknown as DataSource,
    attachments as unknown as Repository<FileAttachment>,
    uploader as unknown as FileAttachmentCommandService,
    storage as unknown as FileStorageGateway,
  );
  return { svc, query, attachments, uploader, storage };
}

const csv = { originalname: 'TCB.CSV', buffer: Buffer.from('abc') };

describe('CashflowImportBatchService', () => {
  it('lịch sử: theo tài khoản hoặc sổ quỹ, giới hạn chi nhánh, phân trang', async () => {
    const { svc, query } = setup({ rows: [{ id: 'b1' }] });
    const out = await svc.list({
      sourceType: 'CASH',
      accountId: 'cb',
      branchId: 'br',
      page: 2,
    });
    expect(out).toMatchObject({
      items: [{ id: 'b1' }],
      pagination: { page: 2, pageSize: 20, total: 21, totalPages: 2 },
    });
    const [sql, params] = query.mock.calls[0];
    expect(sql).toContain('b.cash_book_id = $1');
    expect(sql).toContain('b.branch_id = $2::uuid');
    expect(params).toEqual(['cb', 'br', 'CASHFLOW_IMPORT_BATCH', 20, 20]);
  });

  it('lô ngoài chi nhánh thì 404', async () => {
    await expect(setup().svc.sourceTypeOf('b', 'br')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('lưu file gốc, mime theo đuôi file', async () => {
    const { svc, uploader } = setup();
    await expect(svc.storeFiles('b1', [csv], 'u1')).resolves.toBe(true);
    expect(uploader.upload).toHaveBeenCalledWith(
      expect.objectContaining({
        ownerType: 'CASHFLOW_IMPORT_BATCH',
        ownerId: 'b1',
        userId: 'u1',
        files: [
          expect.objectContaining({
            originalname: 'TCB.CSV',
            mimetype: 'text/csv',
            size: 3,
          }),
        ],
      }),
    );
  });

  it('kho lưu trữ lỗi thì trả false, không ném lỗi', async () => {
    const { svc, uploader } = setup();
    uploader.upload.mockRejectedValue(new Error('S3 down'));
    await expect(svc.storeFiles('b1', [csv], null)).resolves.toBe(false);
  });

  it('tải file: phải thuộc đúng lô', async () => {
    const { svc, attachments } = setup({
      file: { fileName: 'a.xlsx', mimeType: null, fileKey: 'k' },
    });
    await expect(svc.readFile('b1', 'f1')).resolves.toMatchObject({
      fileName: 'a.xlsx',
      buffer: Buffer.from('gốc'),
    });
    expect(attachments.findOne).toHaveBeenCalledWith({
      where: {
        id: 'f1',
        ownerType: 'CASHFLOW_IMPORT_BATCH',
        ownerId: 'b1',
        isDeleted: false,
      },
    });
    await expect(setup().svc.readFile('b1', 'f1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
