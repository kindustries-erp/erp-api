import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { GarageItemGroupService } from './garage-item-group.service';

describe('GarageItemGroupService', () => {
  const accounts = { find: jest.fn() };
  const groups = {
    create: jest.fn((v: object) => ({ id: 'g1', ...v })),
    save: jest.fn((v: object) => Promise.resolve(v)),
    findOne: jest.fn(),
    find: jest.fn(),
    findAndCount: jest.fn(),
    manager: { getRepository: () => accounts },
  };
  const items = { count: jest.fn() };
  const service = new GarageItemGroupService(groups as never, items as never);
  const group = {
    id: 'g1',
    groupCode: 'VT-PT',
    groupName: 'Phụ tùng',
    inventoryAccountId: 'a-1561',
    revenueAccountId: null,
    cogsAccountId: null,
    isActive: true,
    isDeleted: false,
    extraData: {},
  };

  beforeEach(() => {
    jest.clearAllMocks();
    groups.findOne.mockResolvedValue(null);
    items.count.mockResolvedValue(0);
    accounts.find.mockImplementation(
      ({ where }: { where: { id: { value: string[] } } }) =>
        Promise.resolve(
          where.id.value.map((id) => ({ id, baseAccountId: null })),
        ),
    );
  });

  it('tạo nhóm: chuẩn hóa mã chữ hoa và lưu ba tài khoản', async () => {
    const result = await service.create({
      groupCode: ' vt-pt ',
      groupName: ' Phụ tùng ',
      inventoryAccountId: 'a-1561',
      revenueAccountId: 'a-5111',
      cogsAccountId: 'a-632',
    });
    expect(result.data).toEqual(
      expect.objectContaining({
        groupCode: 'VT-PT',
        groupName: 'Phụ tùng',
        inventoryAccountId: 'a-1561',
        revenueAccountId: 'a-5111',
        cogsAccountId: 'a-632',
        isActive: true,
      }),
    );
    expect(result.data).not.toHaveProperty('isDeleted');
  });

  it('trả 409 khi trùng mã nhóm', async () => {
    groups.findOne.mockResolvedValueOnce(group);
    await expect(
      service.create({ groupCode: 'VT-PT', groupName: 'x' }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(groups.save).not.toHaveBeenCalled();
  });

  it('trả 400 khi tài khoản không tồn tại hoặc là tài khoản con theo chi nhánh', async () => {
    accounts.find.mockResolvedValueOnce([]);
    await expect(
      service.create({
        groupCode: 'A',
        groupName: 'x',
        inventoryAccountId: 'ghost',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    accounts.find.mockResolvedValueOnce([
      { id: 'c-1561011', baseAccountId: 'a-1561' },
    ]);
    await expect(
      service.create({
        groupCode: 'A',
        groupName: 'x',
        inventoryAccountId: 'c-1561011',
      }),
    ).rejects.toThrow('tài khoản gốc');
    expect(groups.save).not.toHaveBeenCalled();
  });

  it('cập nhật: null xóa tài khoản, bỏ trống thì giữ nguyên', async () => {
    groups.findOne.mockResolvedValueOnce({ ...group });
    const result = await service.update('g1', {
      inventoryAccountId: null,
      cogsAccountId: 'a-632',
    });
    expect(result.data).toEqual(
      expect.objectContaining({
        groupCode: 'VT-PT',
        groupName: 'Phụ tùng',
        inventoryAccountId: null,
        cogsAccountId: 'a-632',
      }),
    );
  });

  it('không đổi mã và không xóa nhóm còn mã hàng', async () => {
    items.count.mockResolvedValue(3);
    groups.findOne.mockResolvedValueOnce({ ...group });
    await expect(
      service.update('g1', { groupCode: 'VT-KHAC' }),
    ).rejects.toThrow('còn 3 mã hàng');
    groups.findOne.mockResolvedValueOnce({ ...group });
    await expect(service.remove('g1')).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(groups.save).not.toHaveBeenCalled();
  });

  it('xóa mềm nhóm không còn mã hàng', async () => {
    groups.findOne.mockResolvedValueOnce({ ...group });
    await service.remove('g1');
    expect(groups.save).toHaveBeenCalledWith(
      expect.objectContaining({ isDeleted: true, isActive: false }),
    );
  });

  it('trả 404 khi nhóm không tồn tại', async () => {
    await expect(service.findOne('x')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('danh sách: phân trang theo chuẩn v2, chỉ dòng chưa xóa', async () => {
    groups.findAndCount.mockResolvedValue([[group], 1]);
    const result = await service.findAll({ page: 1, pageSize: 20 });
    expect(result.pagination).toEqual(
      expect.objectContaining({ page: 1, pageSize: 20, total: 1 }),
    );
    expect(result.items[0].groupCode).toBe('VT-PT');
    expect(groups.findAndCount).toHaveBeenCalledWith(
      expect.objectContaining({ where: { isDeleted: false } }),
    );
  });

  it('findByCodes bỏ mã trống và trả bản đồ theo mã', async () => {
    expect(await service.findByCodes([null, undefined])).toEqual(new Map());
    groups.find.mockResolvedValue([group]);
    const map = await service.findByCodes(['VT-PT', 'VT-PT', null]);
    expect(map.get('VT-PT')).toBe(group);
  });
});
