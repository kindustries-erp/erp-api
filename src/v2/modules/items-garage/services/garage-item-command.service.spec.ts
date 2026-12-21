import { BadRequestException, ConflictException } from '@nestjs/common';
import { Repository } from 'typeorm';
import { GarageItem } from '../entities/garage-item.entity';
import { CreateGarageItemDto } from '../dto/create-garage-item.dto';
import { GarageItemCommandService } from './garage-item-command.service';

describe('GarageItemCommandService', () => {
  let repo: { create: jest.Mock; save: jest.Mock; findOne: jest.Mock };
  let service: GarageItemCommandService;
  const groups = { assertAccounts: jest.fn() };
  const dto: CreateGarageItemDto = {
    itemCode: ' pt-90915 ',
    itemName: 'Lọc  dầu',
    unit: 'Cái',
    itemType: 'PT',
  };

  beforeEach(() => {
    repo = {
      create: jest.fn((value: object) => value),
      save: jest.fn((value: object) => Promise.resolve(value)),
      findOne: jest.fn().mockResolvedValue(null),
    };
    groups.assertAccounts.mockReset().mockResolvedValue(undefined);
    service = new GarageItemCommandService(
      repo as unknown as Repository<GarageItem>,
      groups as never,
    );
  });

  it('tạo dòng với mã chuẩn hóa, tên không dấu và nguồn MANUAL', async () => {
    const saved = await service.create(dto);

    expect(saved).toMatchObject({
      itemCode: 'PT-90915',
      itemName: 'Lọc dầu',
      nameNormalized: 'loc dau',
      source: 'MANUAL',
      isActive: true,
      isDeleted: false,
    });
  });

  it('từ chối mã trùng và mã không còn ký tự hợp lệ', async () => {
    repo.findOne.mockResolvedValue({ id: 'other' });
    await expect(service.create(dto)).rejects.toBeInstanceOf(ConflictException);

    repo.findOne.mockResolvedValue(null);
    await expect(
      service.create({ ...dto, itemCode: '***' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('cập nhật rỗng thì giữ nguyên, không kiểm tra trùng mã', async () => {
    const entity = { id: 'id-1', isDeleted: false } as GarageItem;

    await service.update(entity, {});

    expect(Object.keys(entity)).toEqual(['id', 'isDeleted']);
    expect(repo.findOne).not.toHaveBeenCalled();
  });

  it('đổi mã thì kiểm tra trùng, đổi tên thì tính lại tên không dấu', async () => {
    const entity = { id: 'id-1', itemCode: 'PT-1' } as GarageItem;

    await service.update(entity, { itemCode: 'pt-2', itemName: 'Má phanh' });

    expect(repo.findOne).toHaveBeenCalledTimes(1);
    expect(entity).toMatchObject({
      itemCode: 'PT-2',
      nameNormalized: 'ma phanh',
    });
  });

  it('tạo và sửa đơn giá; gửi null là xóa giá', async () => {
    const saved = await service.create({ ...dto, unitPrice: 85000 });
    expect(saved).toMatchObject({ unitPrice: '85000.00' });

    const entity = { id: 'id-1', unitPrice: '85000.00' } as GarageItem;
    await service.update(entity, { unitPrice: 90000.5 });
    expect(entity.unitPrice).toBe('90000.50');

    await service.update(entity, { unitPrice: null });
    expect(entity.unitPrice).toBeNull();
  });

  it('cập nhật không gửi đơn giá thì giữ giá cũ', async () => {
    const entity = { id: 'id-1', unitPrice: '85000.00' } as GarageItem;

    await service.update(entity, { itemName: 'Lọc gió' });

    expect(entity.unitPrice).toBe('85000.00');
  });

  it('xóa mềm bằng cờ isDeleted', async () => {
    const entity = { id: 'id-1', isDeleted: false } as GarageItem;

    await service.softDelete(entity);

    expect(entity.isDeleted).toBe(true);
  });

  it('lưu tài khoản ghi đè sau khi kiểm tài khoản; null là về theo nhóm hàng', async () => {
    const saved = await service.create({
      ...dto,
      inventoryAccountId: 'a-1562',
      cogsAccountId: null,
    });
    expect(groups.assertAccounts).toHaveBeenCalledWith(
      expect.objectContaining({ inventoryAccountId: 'a-1562' }),
    );
    expect(saved).toEqual(
      expect.objectContaining({
        inventoryAccountId: 'a-1562',
        cogsAccountId: null,
      }),
    );
    expect(saved).not.toHaveProperty('revenueAccountId');
  });

  it('không lưu khi tài khoản ghi đè không hợp lệ', async () => {
    groups.assertAccounts.mockRejectedValue(
      new BadRequestException('Có tài khoản kế toán không tồn tại'),
    );
    await expect(
      service.create({ ...dto, revenueAccountId: 'ghost' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(repo.save).not.toHaveBeenCalled();
  });
});
