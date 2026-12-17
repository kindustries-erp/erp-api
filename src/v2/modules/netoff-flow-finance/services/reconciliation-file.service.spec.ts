import { NotFoundException } from '@nestjs/common';

import { ReconciliationFileService } from './reconciliation-file.service';

function setup(attachment: object | null) {
  const batches = { update: jest.fn() };
  const attachments = { findOne: jest.fn(async () => attachment) };
  const uploader = {
    upload: jest.fn(async () => [{ id: 'f1', fileName: 'a.xlsx' }]),
  };
  const storage = { downloadBuffer: jest.fn(async () => Buffer.from('x')) };
  const service = new ReconciliationFileService(
    batches as never,
    attachments as never,
    uploader as never,
    storage as never,
  );
  return { service, batches, storage };
}

describe('ReconciliationFileService', () => {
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
    const ok = setup({ fileName: 'a.xlsx', fileKey: 'k' });
    await expect(
      ok.service.read({ id: 'b1', fileAttachmentId: 'f1' } as never),
    ).resolves.toMatchObject({ fileName: 'a.xlsx' });
    expect(ok.storage.downloadBuffer).toHaveBeenCalledWith('k');
    await expect(
      setup(null).service.read({ id: 'b1' } as never),
    ).rejects.toThrow(NotFoundException);
  });
});
