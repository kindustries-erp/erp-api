import {
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { Readable } from 'stream';
import type { Repository } from 'typeorm';
import type { R2Service } from '../r2/r2.service';
import type { SysFile } from './entities/sys-file.entity';
import { FilesService } from './files.service';

describe('FilesService', () => {
  let service: FilesService;
  let fileRepo: { findOneBy: jest.Mock; create: jest.Mock; save: jest.Mock };
  let r2Service: { uploadBuffer: jest.Mock; downloadStream: jest.Mock };

  beforeEach(() => {
    fileRepo = {
      findOneBy: jest.fn(),
      create: jest.fn((data) => data),
      save: jest.fn(),
    };
    r2Service = {
      uploadBuffer: jest.fn(),
      downloadStream: jest.fn(),
    };
    service = new FilesService(
      fileRepo as unknown as Repository<SysFile>,
      r2Service as unknown as R2Service,
    );
  });

  it('trả về stream và metadata khi file tồn tại trong DB và R2', async () => {
    const stream = Readable.from(['hello']);
    fileRepo.findOneBy.mockResolvedValue({
      id: 'file-1',
      filename_disk: 'file-1-avatar.png',
      type: 'image/png',
      filesize: 5,
    });
    r2Service.downloadStream.mockResolvedValue(stream);

    const result = await service.getFileStream('file-1');

    expect(r2Service.downloadStream).toHaveBeenCalledWith('file-1-avatar.png');
    expect(result).toEqual({
      stream,
      contentType: 'image/png',
      contentLength: 5,
    });
  });

  it('ném NotFoundException khi không có bản ghi trong DB', async () => {
    fileRepo.findOneBy.mockResolvedValue(null);

    await expect(service.getFileStream('missing-id')).rejects.toThrow(
      NotFoundException,
    );
    expect(r2Service.downloadStream).not.toHaveBeenCalled();
  });

  it('map lỗi S3 NoSuchKey (404) sang NotFoundException', async () => {
    fileRepo.findOneBy.mockResolvedValue({
      id: 'file-2',
      filename_disk: 'file-2-avatar.png',
      type: 'image/png',
      filesize: 120,
    });
    r2Service.downloadStream.mockRejectedValue({
      Code: 'NoSuchKey',
      $metadata: { httpStatusCode: 404 },
    });

    await expect(service.getFileStream('file-2')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('ném InternalServerErrorException khi S3 gặp lỗi không phải 404', async () => {
    fileRepo.findOneBy.mockResolvedValue({
      id: 'file-3',
      filename_disk: 'file-3-avatar.png',
      type: 'image/png',
      filesize: 120,
    });
    r2Service.downloadStream.mockRejectedValue(new Error('Network timeout'));

    await expect(service.getFileStream('file-3')).rejects.toThrow(
      InternalServerErrorException,
    );
  });
});
