import { BadGatewayException } from '@nestjs/common';

import type { ReconciliationBatchGarage } from '../entities/reconciliation-batch-garage.entity';
import { GarageReconFileService } from './garage-recon-file.service';

function setup(upload: jest.Mock) {
  const batches = {
    update: jest.fn().mockResolvedValue(undefined),
    delete: jest.fn().mockResolvedValue(undefined),
  };
  const service = new GarageReconFileService(
    batches as never,
    {} as never,
    { upload } as never,
    {} as never,
  );
  return { batches, service };
}

const batch = { id: 'b1' } as ReconciliationBatchGarage;
const buffer = Buffer.from('x');

describe('GarageReconFileService.storeOrDiscard', () => {
  it('upload được: ghi file vào lô, không xóa lô', async () => {
    const upload = jest
      .fn()
      .mockResolvedValue([{ id: 'att-1', fileName: 'a.xlsx' }]);
    const { batches, service } = setup(upload);
    await service.storeOrDiscard({ ...batch }, 'a.xlsx', buffer, 'u1');
    expect(upload).toHaveBeenCalledWith(
      expect.objectContaining({ ownerId: 'b1', userId: 'u1' }),
    );
    expect(batches.update).toHaveBeenCalledWith('b1', {
      fileName: 'a.xlsx',
      fileAttachmentId: 'att-1',
    });
    expect(batches.delete).not.toHaveBeenCalled();
  });

  it('kho lưu trữ lỗi: xóa lô vừa tạo rồi ném lại lỗi gốc', async () => {
    const failure = new BadGatewayException(
      'Không thao tác được với kho lưu trữ',
    );
    const { batches, service } = setup(jest.fn().mockRejectedValue(failure));
    await expect(
      service.storeOrDiscard({ ...batch }, 'a.xlsx', buffer, 'u1'),
    ).rejects.toBe(failure);
    expect(batches.delete).toHaveBeenCalledWith('b1');
    expect(batches.update).not.toHaveBeenCalled();
  });
});

describe('GarageReconFileService.readResult', () => {
  const make = (findOne: jest.Mock) =>
    new GarageReconFileService(
      { findOne, update: jest.fn() } as never,
      {
        findOne: jest
          .fn()
          .mockResolvedValue({ fileName: 'a-ket-qua.xlsx', fileKey: 'k' }),
      } as never,
      { upload: jest.fn() } as never,
      {
        downloadBuffer: jest.fn().mockResolvedValue(Buffer.from('r')),
      } as never,
    );

  it('lô chưa áp: 400', async () => {
    const service = make(jest.fn());
    await expect(
      service.readResult(
        {
          id: 'b1',
          kind: 'UPLOAD',
          status: 'PREVIEWED',
        } as ReconciliationBatchGarage,
        'u1',
      ),
    ).rejects.toThrow('Lô chưa áp dụng, chưa có file kết quả');
  });

  it('đã lưu file kết quả: đọc attachment đó', async () => {
    const service = make(jest.fn());
    const out = await service.readResult(
      {
        id: 'b1',
        kind: 'UPLOAD',
        status: 'APPLIED',
        snapshot: { resultFile: { attachmentId: 'att-r' } },
      } as unknown as ReconciliationBatchGarage,
      'u1',
    );
    expect(out).toEqual({
      fileName: 'a-ket-qua.xlsx',
      buffer: Buffer.from('r'),
    });
  });

  it('chưa lưu và không còn lô tải file: 404', async () => {
    const service = make(jest.fn().mockResolvedValue(null));
    await expect(
      service.readResult(
        {
          id: 'b1',
          kind: 'UPLOAD',
          status: 'APPLIED',
          parentId: 'e1',
          snapshot: {},
        } as unknown as ReconciliationBatchGarage,
        'u1',
      ),
    ).rejects.toThrow('Không tìm thấy lô tải file');
  });
});
