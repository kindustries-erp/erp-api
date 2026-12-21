import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { Repository } from 'typeorm';

import { FileOwnerType } from '../../../platform/file-attachments';
import type { ReconciliationAttachmentPort } from '../contracts/reconciliation-attachment.port';
import { BaseReconciliationBatchEntity } from '../entities/base-reconciliation-batch.entity';
import { AbstractReconciliationFileService } from './abstract-reconciliation-file.service';

class TestBatch extends BaseReconciliationBatchEntity {}

class TestFileService extends AbstractReconciliationFileService<TestBatch> {
  constructor(repo: Repository<TestBatch>, port: ReconciliationAttachmentPort) {
    super(repo, port, FileOwnerType.NETOFF_RECONCILIATION);
  }
  build = jest.fn().mockResolvedValue(Buffer.from('result'));
  protected buildResult(
    batch: TestBatch,
    original: { fileName: string; buffer: Buffer },
  ) {
    return this.build(batch, original) as Promise<Buffer>;
  }
}

function setup() {
  const repo = {
    update: jest.fn().mockResolvedValue(undefined),
    delete: jest.fn().mockResolvedValue(undefined),
  };
  const port = {
    upload: jest.fn().mockResolvedValue({
      id: 'att-1',
      fileName: 'a.xlsx',
      fileKey: 'k1',
    }),
    find: jest.fn(),
    download: jest.fn().mockResolvedValue(Buffer.from('raw')),
  };
  const service = new TestFileService(
    repo as unknown as Repository<TestBatch>,
    port,
  );
  return { repo, port, service };
}

const batch = (patch: Partial<TestBatch> = {}) =>
  Object.assign(new TestBatch(), {
    id: 'b-1',
    kind: 'UPLOAD',
    status: 'APPLIED',
    fileName: 'a.xlsx',
    fileAttachmentId: 'att-1',
    snapshot: {},
    ...patch,
  });

describe('AbstractReconciliationFileService', () => {
  it('store ghi id và tên file vào lô', async () => {
    const { repo, port, service } = setup();
    const b = batch({ fileName: null, fileAttachmentId: null });
    await service.store(b, 'a.xlsx', Buffer.from('x'), 'u-1');
    expect(port.upload).toHaveBeenCalledWith(
      expect.objectContaining({
        ownerType: FileOwnerType.NETOFF_RECONCILIATION,
        ownerId: 'b-1',
        fileName: 'a.xlsx',
      }),
    );
    expect(repo.update).toHaveBeenCalledWith('b-1', {
      fileName: 'a.xlsx',
      fileAttachmentId: 'att-1',
    });
  });

  it('storeOrDiscard xóa lô khi lưu file lỗi', async () => {
    const { repo, port, service } = setup();
    port.upload.mockRejectedValueOnce(new Error('r2 down'));
    await expect(
      service.storeOrDiscard(batch(), 'a.xlsx', Buffer.from('x'), null),
    ).rejects.toThrow('r2 down');
    expect(repo.delete).toHaveBeenCalledWith('b-1');
  });

  it('read báo 404 khi lô không còn file', async () => {
    const { port, service } = setup();
    port.find.mockResolvedValue(null);
    await expect(service.read(batch())).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('storeResult dựng từ file gốc, upload và ghi snapshot.resultFile', async () => {
    const { repo, port, service } = setup();
    port.find
      .mockResolvedValueOnce({ id: 'att-1', fileName: 'a.xlsx', fileKey: 'k1' })
      .mockResolvedValueOnce(null);
    port.upload.mockResolvedValueOnce({
      id: 'att-2',
      fileName: 'a-ket-qua.xlsx',
      fileKey: 'k2',
    });
    const out = await service.storeResult(batch(), 'u-1');
    expect(service.build.mock.calls[0][1].buffer.toString()).toBe('raw');
    expect(out.fileName).toBe('a-ket-qua.xlsx');
    expect(repo.update).toHaveBeenCalledWith('b-1', {
      snapshot: {
        resultFile: { attachmentId: 'att-2', fileName: 'a-ket-qua.xlsx' },
      },
    });
  });

  it('storeResult dùng lại file kết quả đã upload trước đó', async () => {
    const { port, service } = setup();
    port.find
      .mockResolvedValueOnce({ id: 'att-1', fileName: 'a.xlsx', fileKey: 'k1' })
      .mockResolvedValueOnce({
        id: 'att-9',
        fileName: 'a-ket-qua.xlsx',
        fileKey: 'k9',
      });
    await service.storeResult(batch(), null);
    expect(port.upload).not.toHaveBeenCalled();
  });

  it('readResult chặn lô chưa áp', async () => {
    const { service } = setup();
    await expect(
      service.readResult(batch({ status: 'PREVIEWED' }), null),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('readResult đọc file kết quả đã lưu', async () => {
    const { port, service } = setup();
    port.find.mockResolvedValue({
      id: 'att-2',
      fileName: 'a-ket-qua.xlsx',
      fileKey: 'k2',
    });
    const b = batch({
      snapshot: { resultFile: { attachmentId: 'att-2', fileName: 'x' } },
    });
    const out = await service.readResult(b, null);
    expect(port.find).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'att-2' }),
    );
    expect(out.fileName).toBe('a-ket-qua.xlsx');
  });
});
