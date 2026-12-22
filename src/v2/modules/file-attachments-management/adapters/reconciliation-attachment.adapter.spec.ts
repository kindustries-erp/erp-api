import type { Repository } from 'typeorm';

import { RECONCILIATION_XLSX_MIME } from '@/v2/core/engines/reconciliation';
import { FileCategory } from '@/v2/core/platform/file-attachments';

import type { FileAttachment } from '../entities/file-attachment.entity';
import type { FileAttachmentCommandService } from '../services/file-attachment-command.service';
import type { FileStorageGateway } from '../services/file-storage.gateway';
import { ReconciliationAttachmentAdapter } from './reconciliation-attachment.adapter';

const row = {
  id: 'att-1',
  fileName: 'doi-chieu.xlsx',
  fileKey: 'key/doi-chieu.xlsx',
  isDeleted: false,
} as unknown as FileAttachment;

const setup = () => {
  const attachments = { findOne: jest.fn().mockResolvedValue(row) };
  const uploader = { upload: jest.fn().mockResolvedValue([row]) };
  const storage = {
    downloadBuffer: jest.fn().mockResolvedValue(Buffer.from('x')),
  };
  const adapter = new ReconciliationAttachmentAdapter(
    attachments as unknown as Repository<FileAttachment>,
    uploader as unknown as FileAttachmentCommandService,
    storage as unknown as FileStorageGateway,
  );
  return { adapter, attachments, uploader, storage };
};

describe('ReconciliationAttachmentAdapter', () => {
  it('upload lưu file loại KHAC, mime xlsx và trả id/tên/key', async () => {
    const { adapter, uploader } = setup();
    const buffer = Buffer.from('abc');
    const result = await adapter.upload({
      ownerType: 'NETOFF_RECONCILIATION',
      ownerId: 'b-1',
      fileName: 'doi-chieu.xlsx',
      buffer,
      userId: 'u-1',
    } as never);

    expect(uploader.upload).toHaveBeenCalledWith({
      ownerType: 'NETOFF_RECONCILIATION',
      ownerId: 'b-1',
      category: FileCategory.KHAC,
      userId: 'u-1',
      files: [
        {
          originalname: 'doi-chieu.xlsx',
          mimetype: RECONCILIATION_XLSX_MIME,
          size: 3,
          buffer,
        },
      ],
    });
    expect(result).toEqual({
      id: 'att-1',
      fileName: 'doi-chieu.xlsx',
      fileKey: 'key/doi-chieu.xlsx',
    });
  });

  it('find theo id không lọc isDeleted', async () => {
    const { adapter, attachments } = setup();
    await adapter.find({
      ownerType: 'NETOFF_RECONCILIATION',
      ownerId: 'b-1',
      id: 'att-1',
    } as never);
    expect(attachments.findOne).toHaveBeenCalledWith({
      where: {
        ownerType: 'NETOFF_RECONCILIATION',
        ownerId: 'b-1',
        id: 'att-1',
      },
    });
  });

  it('find theo tên chỉ lấy file chưa xóa', async () => {
    const { adapter, attachments } = setup();
    await adapter.find({
      ownerType: 'NETOFF_RECONCILIATION',
      ownerId: 'b-1',
      fileName: 'doi-chieu-ket-qua.xlsx',
    } as never);
    expect(attachments.findOne).toHaveBeenCalledWith({
      where: {
        ownerType: 'NETOFF_RECONCILIATION',
        ownerId: 'b-1',
        fileName: 'doi-chieu-ket-qua.xlsx',
        isDeleted: false,
      },
    });
  });

  it('find không có id và tên thì trả null, không truy vấn', async () => {
    const { adapter, attachments } = setup();
    const found = await adapter.find({
      ownerType: 'NETOFF_RECONCILIATION',
      ownerId: 'b-1',
    } as never);
    expect(found).toBeNull();
    expect(attachments.findOne).not.toHaveBeenCalled();
  });

  it('find không thấy thì trả null', async () => {
    const { adapter, attachments } = setup();
    attachments.findOne.mockResolvedValueOnce(null);
    const found = await adapter.find({
      ownerType: 'NETOFF_RECONCILIATION',
      ownerId: 'b-1',
      id: 'missing',
    } as never);
    expect(found).toBeNull();
  });

  it('download đọc buffer theo fileKey', async () => {
    const { adapter, storage } = setup();
    const buf = await adapter.download('key/doi-chieu.xlsx');
    expect(storage.downloadBuffer).toHaveBeenCalledWith('key/doi-chieu.xlsx');
    expect(buf.toString()).toBe('x');
  });
});
