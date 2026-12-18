import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';

import {
  FileCategory,
  FileOwnerType,
} from '@/v2/core/platform/file-attachments';
import type { FileAttachmentsService } from '@/v2/modules/file-attachments-management';
import { VehicleReceptionPhotoGarage } from '../entities/vehicle-reception-photo.entity';
import {
  ReceptionStage,
  ReceptionStatus,
} from '../entities/vehicle-reception.enums';
import { draftHeader, makeManager } from './reception-test.helpers-spec';
import { VehicleReceptionPhotoService } from './vehicle-reception-photo.service';

const jpg = {
  originalname: 'a.jpg',
  mimetype: 'image/jpeg',
  size: 10,
  buffer: Buffer.from('x'),
};

const makeFiles = () =>
  ({
    uploadForOwner: jest.fn().mockResolvedValue({
      data: [{ id: 'f1', fileName: 'a.jpg', mimeType: 'image/jpeg' }],
    }),
    deleteForOwner: jest.fn().mockResolvedValue({}),
    downloadUrlForOwner: jest.fn().mockResolvedValue({ data: { url: 'u' } }),
    downloadContentForOwner: jest.fn(),
  }) as unknown as FileAttachmentsService & Record<string, jest.Mock>;

/** findOne lần 1: header (khóa), các lần sau theo `target`. */
const routeFindOne = (
  m: ReturnType<typeof makeManager>['m'],
  header: object | null,
  others: { angle?: object | null; photo?: object | null },
) => {
  m.findOne.mockImplementation((target: unknown) => {
    if (target === VehicleReceptionPhotoGarage)
      return Promise.resolve(others.photo ?? null);
    const name = (target as { name?: string })?.name;
    if (name === 'VehicleCheckTemplateGarage')
      return Promise.resolve(others.angle ?? null);
    return Promise.resolve(header);
  });
};

const body = { stage: ReceptionStage.RECEPTION, angle: 'FRONT_LEFT' };

describe('VehicleReceptionPhotoService', () => {
  it('upload: file không phải ảnh thì 400, không gọi upload', async () => {
    const { dataSource } = makeManager(draftHeader());
    const files = makeFiles();
    const service = new VehicleReceptionPhotoService(dataSource, files);
    await expect(
      service.upload('r1', [{ ...jpg, mimetype: 'application/pdf' }], body),
    ).rejects.toThrow(BadRequestException);
    expect(files.uploadForOwner).not.toHaveBeenCalled();
  });

  it('upload lần nhận khi đã nhận xe thì 409', async () => {
    const { m, dataSource } = makeManager(null);
    routeFindOne(m, draftHeader({ status: ReceptionStatus.RECEIVED }), {
      angle: { name: 'Góc trước trái' },
    });
    const service = new VehicleReceptionPhotoService(dataSource, makeFiles());
    await expect(service.upload('r1', [jpg], body)).rejects.toThrow(
      ConflictException,
    );
  });

  it('upload góc không có trong Setting thì 400', async () => {
    const { m, dataSource } = makeManager(null);
    routeFindOne(m, draftHeader(), { angle: null });
    const service = new VehicleReceptionPhotoService(dataSource, makeFiles());
    await expect(service.upload('r1', [jpg], body)).rejects.toThrow(
      /không có trong Setting/,
    );
  });

  it('upload: hạng mục khác phiếu hoặc khác lần kiểm thì 400', async () => {
    const { m, dataSource } = makeManager(null);
    routeFindOne(m, draftHeader(), { angle: { name: 'Góc trước trái' } });
    m.exists.mockResolvedValueOnce(false);
    const service = new VehicleReceptionPhotoService(dataSource, makeFiles());
    await expect(
      service.upload('r1', [jpg], { ...body, checkId: 'c-other' }),
    ).rejects.toThrow(BadRequestException);
  });

  it('upload thành công: file ANH_XE qua owner phiếu, dòng ảnh lưu tên góc tại thời điểm chụp', async () => {
    const { m, dataSource } = makeManager(null);
    routeFindOne(m, draftHeader(), { angle: { name: 'Góc trước trái' } });
    const files = makeFiles();
    const service = new VehicleReceptionPhotoService(dataSource, files);

    const res = await service.upload(
      'r1',
      [jpg],
      { ...body, note: ' Trầy cản ' },
      'user-1',
    );

    expect(files.uploadForOwner).toHaveBeenCalledWith({
      ownerType: FileOwnerType.GARAGE_VEHICLE_RECEPTION,
      ownerId: 'r1',
      files: [jpg],
      category: FileCategory.ANH_XE,
      userId: 'user-1',
    });
    expect(m.save).toHaveBeenCalledWith(VehicleReceptionPhotoGarage, [
      expect.objectContaining({
        receptionId: 'r1',
        fileId: 'f1',
        angle: 'FRONT_LEFT',
        angleName: 'Góc trước trái',
        note: 'Trầy cản',
        sortOrder: 1,
        createdBy: 'user-1',
      }),
    ]);
    expect(res.data[0]).toMatchObject({ fileId: 'f1', fileName: 'a.jpg' });
  });

  it('upload: ghi dòng ảnh lỗi thì xóa file vừa tải lên', async () => {
    const { m, dataSource } = makeManager(null);
    routeFindOne(m, draftHeader(), { angle: { name: 'x' } });
    m.save.mockRejectedValueOnce(new Error('db down'));
    const files = makeFiles();
    const service = new VehicleReceptionPhotoService(dataSource, files);

    await expect(service.upload('r1', [jpg], body, 'user-1')).rejects.toThrow(
      'db down',
    );
    expect(files.deleteForOwner).toHaveBeenCalledWith(
      FileOwnerType.GARAGE_VEHICLE_RECEPTION,
      'r1',
      'f1',
      'user-1',
    );
  });

  it('remove: ảnh không thuộc phiếu thì 404; ảnh lần giao khi phiếu đã giao thì 409', async () => {
    const missing = makeManager(null);
    routeFindOne(missing.m, draftHeader(), { photo: null });
    await expect(
      new VehicleReceptionPhotoService(missing.dataSource, makeFiles()).remove(
        'r1',
        'p9',
      ),
    ).rejects.toThrow(NotFoundException);

    const delivered = makeManager(null);
    routeFindOne(
      delivered.m,
      draftHeader({ status: ReceptionStatus.DELIVERED }),
      {
        photo: { id: 'p1', fileId: 'f1', stage: ReceptionStage.DELIVERY },
      },
    );
    await expect(
      new VehicleReceptionPhotoService(
        delivered.dataSource,
        makeFiles(),
      ).remove('r1', 'p1'),
    ).rejects.toThrow(ConflictException);
  });

  it('remove khi lần kiểm còn mở: xóa mềm dòng ảnh rồi xóa file', async () => {
    const { m, dataSource } = makeManager(null);
    routeFindOne(m, draftHeader(), {
      photo: { id: 'p1', fileId: 'f1', stage: ReceptionStage.RECEPTION },
    });
    const files = makeFiles();
    await new VehicleReceptionPhotoService(dataSource, files).remove(
      'r1',
      'p1',
      'user-1',
    );

    expect(m.save).toHaveBeenCalledWith(
      VehicleReceptionPhotoGarage,
      expect.objectContaining({
        isDeleted: true,
        deletedBy: 'user-1',
        deletedAt: expect.any(Date),
      }),
    );
    expect(files.deleteForOwner).toHaveBeenCalledWith(
      FileOwnerType.GARAGE_VEHICLE_RECEPTION,
      'r1',
      'f1',
      'user-1',
    );
  });

  it('downloadUrl lọc ảnh theo phiếu (chặn IDOR)', async () => {
    const { m, dataSource } = makeManager(null);
    m.findOne.mockResolvedValueOnce(null);
    await expect(
      new VehicleReceptionPhotoService(dataSource, makeFiles()).downloadUrl(
        'r1',
        'p-of-other',
        true,
      ),
    ).rejects.toThrow(NotFoundException);
    expect(m.findOne).toHaveBeenCalledWith(VehicleReceptionPhotoGarage, {
      where: { id: 'p-of-other', receptionId: 'r1', isDeleted: false },
    });
  });
});
