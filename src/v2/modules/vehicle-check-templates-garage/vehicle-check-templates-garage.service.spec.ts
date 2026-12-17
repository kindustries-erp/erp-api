import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Repository } from 'typeorm';

import { VehicleCheckTemplateGarage } from './entities/vehicle-check-template.entity';
import {
  CheckResult,
  CheckResultType,
  CheckTemplateKind,
} from './entities/vehicle-check-template.enums';
import { VehicleCheckTemplatesGarageService } from './vehicle-check-templates-garage.service';

const section = {
  id: 'sec-1',
  kind: CheckTemplateKind.SECTION,
  parentId: null,
  code: 'INTERIOR',
  name: 'Kiểm tra nội thất',
  resultType: CheckResultType.OK_NG,
  isSystem: true,
  isDeleted: false,
} as VehicleCheckTemplateGarage;

const makeService = () => {
  const update = jest.fn();
  const repo = {
    find: jest.fn().mockResolvedValue([]),
    findOne: jest.fn(),
    count: jest.fn().mockResolvedValue(0),
    create: jest.fn((v: object) => ({ ...v })),
    save: jest.fn((v: object) =>
      Promise.resolve({ id: 'new-id', updatedAt: new Date(), ...v }),
    ),
    update: jest.fn(),
    createQueryBuilder: jest.fn(() => ({
      select: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getRawOne: jest.fn().mockResolvedValue({ max: 30 }),
    })),
    manager: {
      transaction: jest.fn((cb: (m: unknown) => Promise<void>) =>
        cb({ update }),
      ),
    },
  };
  const service = new VehicleCheckTemplatesGarageService(
    repo as unknown as Repository<VehicleCheckTemplateGarage>,
  );
  return { service, repo, update };
};

describe('VehicleCheckTemplatesGarageService', () => {
  it('findTree mặc định chỉ đọc dòng đang bật, includeInactive thì đọc cả dòng tắt', async () => {
    const { service, repo } = makeService();
    await service.findTree({});
    expect(repo.find).toHaveBeenLastCalledWith({
      where: { isDeleted: false, isActive: true },
    });
    await service.findTree({ includeInactive: true });
    expect(repo.find).toHaveBeenLastCalledWith({ where: { isDeleted: false } });
  });

  it('create hạng mục: kiểm khối cha, thêm vào cuối nhóm, không phải dòng hệ thống', async () => {
    const { service, repo } = makeService();
    repo.findOne.mockResolvedValue(section);

    const res = await service.create(
      {
        kind: CheckTemplateKind.ITEM,
        parentId: 'sec-1',
        code: 'RADIO',
        name: 'Đầu radio',
        defaultResult: CheckResult.OK,
      },
      'user-1',
    );

    expect(res.data).toMatchObject({
      code: 'RADIO',
      parentId: 'sec-1',
      sortOrder: 40,
      isSystem: false,
    });
    expect(repo.save).toHaveBeenCalledWith(
      expect.objectContaining({ createdBy: 'user-1', bodyTypes: [] }),
    );
  });

  it('create hạng mục với kết quả chọn sẵn sai kiểu khối thì 400', async () => {
    const { service, repo } = makeService();
    repo.findOne.mockResolvedValue(section);
    await expect(
      service.create({
        kind: CheckTemplateKind.ITEM,
        parentId: 'sec-1',
        code: 'RADIO',
        name: 'Đầu radio',
        defaultResult: CheckResult.YES,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('create trùng mã cùng cấp thì 409', async () => {
    const { service, repo } = makeService();
    const { QueryFailedError } =
      jest.requireActual<typeof import('typeorm')>('typeorm');
    const dup = Object.assign(
      new QueryFailedError('INSERT', [], new Error('dup')),
      {
        code: '23505',
      },
    );
    repo.save.mockRejectedValueOnce(dup);
    await expect(
      service.create({
        kind: CheckTemplateKind.PHOTO_ANGLE,
        code: 'FRONT_LEFT',
        name: 'Góc trước trái',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('remove: dòng hệ thống 409, khối còn hạng mục 409, dòng thường xóa mềm', async () => {
    const { service, repo } = makeService();
    repo.findOne.mockResolvedValueOnce(section);
    await expect(service.remove('sec-1')).rejects.toThrow(ConflictException);

    repo.findOne.mockResolvedValueOnce({ ...section, isSystem: false });
    repo.count.mockResolvedValueOnce(2);
    await expect(service.remove('sec-1')).rejects.toThrow(ConflictException);

    repo.findOne.mockResolvedValueOnce({
      id: 'item-9',
      kind: CheckTemplateKind.ITEM,
      isSystem: false,
    });
    await service.remove('item-9', 'user-1');
    expect(repo.update).toHaveBeenCalledWith(
      { id: 'item-9' },
      { isDeleted: true, updatedBy: 'user-1' },
    );
  });

  it('remove dòng không tồn tại thì 404', async () => {
    const { service, repo } = makeService();
    repo.findOne.mockResolvedValue(null);
    await expect(service.remove('nope')).rejects.toThrow(NotFoundException);
  });

  it('reorder: id lệch cấp thì 400, đủ thì gán sortOrder theo thứ tự', async () => {
    const { service, repo, update } = makeService();
    repo.find.mockResolvedValueOnce([{ id: 'a' }]);
    await expect(
      service.reorder({
        kind: CheckTemplateKind.ITEM,
        parentId: 'sec-1',
        ids: ['a', 'b'],
      }),
    ).rejects.toThrow(BadRequestException);

    repo.find.mockResolvedValueOnce([{ id: 'a' }, { id: 'b' }]);
    await service.reorder(
      { kind: CheckTemplateKind.ITEM, parentId: 'sec-1', ids: ['b', 'a'] },
      'user-1',
    );
    expect(update).toHaveBeenNthCalledWith(
      1,
      VehicleCheckTemplateGarage,
      { id: 'b' },
      { sortOrder: 10, updatedBy: 'user-1' },
    );
    expect(update).toHaveBeenNthCalledWith(
      2,
      VehicleCheckTemplateGarage,
      { id: 'a' },
      { sortOrder: 20, updatedBy: 'user-1' },
    );
  });
});
