import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, QueryFailedError } from 'typeorm';
import { PostingRuleLineEntity } from '@/v2/modules/posting-rules-finance/entities/posting-rule-line.entity';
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
    query: jest.fn(),
    getRepository: (entity: unknown) =>
      entity === PostingRuleLineEntity ? rules : accounts,
  };
  const dataSource = {
    transaction: jest.fn((work: (m: unknown) => unknown) => work(manager)),
  };
  const mirror = { mirror: jest.fn() };
  const masters = { listUsingAccount: jest.fn() };
  const service = new ChartOfAccountCommandService(
    dataSource as unknown as DataSource,
    mirror as unknown as LegacyChartOfAccountMirrorService,
    masters as never,
  );
  const row = { id: 'a', accountCode: '111', isDeleted: false };

  beforeEach(() => {
    jest.clearAllMocks();
    accounts.findOne.mockResolvedValue(null);
    accounts.count.mockResolvedValue(0);
    rules.count.mockResolvedValue(0);
    masters.listUsingAccount.mockResolvedValue([]);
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

  it('không xóa tài khoản đang gắn sổ quỹ, nêu tên và chi nhánh', async () => {
    accounts.findOne.mockResolvedValue({ ...row });
    masters.listUsingAccount.mockResolvedValue([
      { kind: 'CASH', name: 'Quỹ VP', branchName: 'HCM' },
    ]);
    await expect(service.softDelete('a')).rejects.toThrow(
      'sổ quỹ "Quỹ VP" (chi nhánh HCM)',
    );
    expect(mirror.mirror).not.toHaveBeenCalled();
  });

  it('mọi lệnh ghi lấy advisory lock', async () => {
    accounts.findOne.mockResolvedValueOnce({ ...row });
    await service.update('a', { isActive: true });
    expect(manager.query).toHaveBeenCalledWith(
      expect.stringContaining('pg_advisory_xact_lock'),
      ['chart_of_accounts_management'],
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

  describe('tách theo chi nhánh và hóa đơn', () => {
    const child = {
      id: 'c1',
      accountCode: '1561011',
      accountType: 'ASSET',
      parentId: '1561',
      baseAccountId: '1561',
      branchId: 'pq',
      invoiceFlag: 1,
      isActive: true,
      isSplit: false,
      isPostable: true,
      isDeleted: false,
    };

    it('bật isSplit chỉ đặt cờ trên tài khoản được chọn', async () => {
      accounts.findOne.mockResolvedValueOnce({ ...row, isSplit: false });
      await service.update('a', { isSplit: true });
      expect(accounts.save).toHaveBeenCalledTimes(1);
      expect(accounts.save).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'a', isSplit: true }),
      );
    });

    it('không sửa tay mã, cha, loại và không tách tiếp tài khoản con', async () => {
      for (const dto of [
        { accountCode: '999' },
        { parentId: 'other' },
        { accountType: 'EXPENSE' },
        { isSplit: true },
      ]) {
        accounts.findOne.mockResolvedValueOnce({ ...child });
        await expect(service.update('c1', dto)).rejects.toBeInstanceOf(
          BadRequestException,
        );
      }
      expect(accounts.save).not.toHaveBeenCalled();

      accounts.findOne.mockResolvedValueOnce({ ...child });
      await service.update('c1', {
        accountCode: '1561011',
        parentId: '1561',
        accountName: 'Tên mới',
      });
      expect(accounts.save).toHaveBeenCalledWith(
        expect.objectContaining({ accountName: 'Tên mới' }),
      );
    });

    it('không thêm con thủ công dưới tài khoản đã tách', async () => {
      accounts.find.mockResolvedValue([
        { id: '1561', parentId: null, isDeleted: false, isPostable: false },
      ]);
      await expect(
        service.create({
          accountCode: '15611',
          accountName: 'x',
          parentId: '1561',
        }),
      ).rejects.toThrow('đã tách theo chi nhánh');
    });

    it('tắt isSplit: ngừng tài khoản con, mở lại lá gốc', async () => {
      accounts.findOne.mockResolvedValueOnce({
        ...row,
        id: '156',
        isSplit: true,
      });
      accounts.find.mockResolvedValue([
        { id: '156', accountCode: '156', parentId: null, baseAccountId: null },
        {
          id: '1561',
          accountCode: '1561',
          parentId: '156',
          baseAccountId: null,
          isSplit: true,
          isPostable: false,
        },
        { ...child },
      ]);
      manager.query.mockResolvedValue([{ count: '0' }]);

      await service.update('156', { isSplit: false });

      expect(accounts.save).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'c1', isActive: false }),
      );
      expect(accounts.save).toHaveBeenCalledWith(
        expect.objectContaining({
          id: '1561',
          isSplit: false,
          isPostable: true,
        }),
      );
      expect(accounts.save).toHaveBeenCalledWith(
        expect.objectContaining({ id: '156', isSplit: false }),
      );
    });

    it('không tắt isSplit khi tài khoản con đã có bút toán duyệt', async () => {
      accounts.findOne.mockResolvedValueOnce({
        ...row,
        id: '1561',
        isSplit: true,
      });
      accounts.find.mockResolvedValue([
        {
          id: '1561',
          accountCode: '1561',
          parentId: null,
          baseAccountId: null,
        },
        { ...child },
      ]);
      manager.query.mockImplementation((sql: string) =>
        Promise.resolve(
          sql.includes('journal_entry_lines_finance') ? [{ count: '3' }] : [],
        ),
      );

      await expect(
        service.update('1561', { isSplit: false }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(accounts.save).not.toHaveBeenCalled();
      manager.query.mockReset();
    });

    it('không xóa tài khoản con khi tài khoản gốc còn bật tách', async () => {
      accounts.findOne
        .mockResolvedValueOnce({ ...child })
        .mockResolvedValueOnce({ id: '1561', isSplit: true });
      await expect(service.softDelete('c1')).rejects.toBeInstanceOf(
        ConflictException,
      );
    });
  });
});
