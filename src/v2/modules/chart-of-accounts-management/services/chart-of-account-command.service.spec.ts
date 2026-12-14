import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, QueryFailedError } from 'typeorm';
import { AccountClassificationRule } from '../entities/account-classification-rule.entity';
import type { LegacyChartOfAccountMirrorService } from '../legacy/legacy-chart-of-account-mirror.service';
import { ChartOfAccountCommandService } from './chart-of-account-command.service';

describe('ChartOfAccountCommandService', () => {
  const accounts = {
    create: jest.fn((v: object) => ({ id: 'new', ...v })),
    save: jest.fn((v: object) => Promise.resolve(v)),
    findOne: jest.fn(),
    find: jest.fn(),
    count: jest.fn(),
  };
  const rules = { count: jest.fn() };
  const manager = {
    getRepository: (entity: unknown) =>
      entity === AccountClassificationRule ? rules : accounts,
  };
  const dataSource = {
    transaction: jest.fn((work: (m: unknown) => unknown) => work(manager)),
  };
  const mirror = { mirror: jest.fn() };
  const service = new ChartOfAccountCommandService(
    dataSource as unknown as DataSource,
    mirror as unknown as LegacyChartOfAccountMirrorService,
  );
  const row = { id: 'a', accountCode: '111', isDeleted: false };

  beforeEach(() => {
    jest.clearAllMocks();
    accounts.findOne.mockResolvedValue(null);
    accounts.count.mockResolvedValue(0);
    rules.count.mockResolvedValue(0);
  });

  it('tạo tài khoản và soi V1 trong cùng transaction', async () => {
    await service.create({ accountCode: ' 341 ', accountName: 'Vay' });

    expect(mirror.mirror).toHaveBeenCalledWith(
      manager,
      expect.objectContaining({ accountCode: '341', isDeleted: false }),
    );
  });

  it('trả 409 khi trùng mã, kể cả lỗi unique từ DB', async () => {
    accounts.findOne.mockResolvedValueOnce(row);
    await expect(
      service.create({ accountCode: '111', accountName: 'x' }),
    ).rejects.toBeInstanceOf(ConflictException);

    dataSource.transaction.mockImplementationOnce(() => {
      throw new QueryFailedError('', [], { code: '23505' } as never);
    });
    await expect(
      service.create({ accountCode: '999', accountName: 'x' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('chặn đặt tài khoản con làm cha', async () => {
    accounts.findOne.mockResolvedValueOnce({ ...row });
    accounts.find.mockResolvedValue([
      { id: 'a', parentId: null, isDeleted: false },
      { id: 'b', parentId: 'a', isDeleted: false },
    ]);

    await expect(service.update('a', { parentId: 'b' })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(mirror.mirror).not.toHaveBeenCalled();
  });

  it('giữ nguyên cha cũ thì không kiểm lại, kể cả cha đã xóa mềm', async () => {
    accounts.findOne.mockResolvedValueOnce({
      ...row,
      parentId: 'gone',
      accountType: 'ASSET',
      isActive: true,
    });
    await service.update('a', {
      parentId: 'gone',
      accountType: null,
      isActive: null,
    } as never);
    expect(accounts.find).not.toHaveBeenCalled();
    expect(accounts.save).toHaveBeenCalledWith(
      expect.objectContaining({
        parentId: 'gone',
        accountType: 'ASSET',
        isActive: true,
      }),
    );
  });

  it('không xóa tài khoản còn con hoặc còn quy tắc', async () => {
    accounts.findOne.mockResolvedValue({ ...row });
    accounts.count.mockResolvedValueOnce(1);
    await expect(service.softDelete('a')).rejects.toBeInstanceOf(
      ConflictException,
    );
    rules.count.mockResolvedValueOnce(1);
    await expect(service.softDelete('a')).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(mirror.mirror).not.toHaveBeenCalled();
  });

  it('xóa mềm và soi cờ xóa sang V1', async () => {
    accounts.findOne.mockResolvedValue({ ...row });

    const removed = await service.softDelete('a');

    expect(removed.isDeleted).toBe(true);
    expect(mirror.mirror).toHaveBeenCalledTimes(1);
  });

  it('trả 404 khi không có tài khoản', async () => {
    await expect(service.softDelete('x')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
