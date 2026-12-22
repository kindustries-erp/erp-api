import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { BranchManagement } from '@/v2/modules/branches-management/entities/branch-management.entity';
import type { LegacyChartOfAccountMirrorService } from '../legacy/legacy-chart-of-account-mirror.service';
import { ChartOfAccountDimensionService } from './chart-of-account-dimension.service';

const account = (
  id: string,
  accountCode: string,
  parentId: string | null,
  extra: object = {},
) => ({
  id,
  accountCode,
  accountName: `TK ${accountCode}`,
  accountType: 'ASSET',
  parentId,
  baseAccountId: null,
  branchId: null,
  invoiceFlag: null,
  isSplit: false,
  isPostable: true,
  isActive: true,
  isDeleted: false,
  ...extra,
});

describe('ChartOfAccountDimensionService', () => {
  let seq = 0;
  const accounts = {
    create: jest.fn((v: object) => ({ id: `new-${++seq}`, ...v })),
    save: jest.fn((v: object) => Promise.resolve(v)),
    findOne: jest.fn(),
    find: jest.fn(),
  };
  const branches = { find: jest.fn() };
  const manager = {
    query: jest.fn(),
    getRepository: (entity: unknown) =>
      entity === BranchManagement ? branches : accounts,
  };
  const dataSource = {
    transaction: jest.fn((work: (m: unknown) => unknown) => work(manager)),
  };
  const mirror = { mirror: jest.fn() };
  const service = new ChartOfAccountDimensionService(
    dataSource as unknown as DataSource,
    mirror as unknown as LegacyChartOfAccountMirrorService,
  );

  const root = account('156', '156', null, { isSplit: true });
  const tree = () => [
    root,
    account('1561', '1561', '156'),
    account('1562', '1562', '156'),
    account('1563', '1563', '156'),
  ];
  const twoBranches = [
    { id: 'pq', code: 'PQ', branchNo: '01' },
    { id: 'dt', code: 'ĐT', branchNo: '02' },
  ];

  beforeEach(() => {
    jest.clearAllMocks();
    seq = 0;
    accounts.findOne.mockResolvedValue(root);
    accounts.find.mockResolvedValue(tree());
    branches.find.mockResolvedValue(twoBranches);
  });

  it('sinh đủ con cho mọi lá × chi nhánh × Y, khóa mẹ, soi V1 và đóng lá gốc', async () => {
    const result = await service.generateChildren('156');

    expect(manager.query).toHaveBeenCalledWith(
      expect.stringContaining('pg_advisory_xact_lock'),
      ['chart_of_accounts_management'],
    );
    expect(accounts.findOne).toHaveBeenCalledWith(
      expect.objectContaining({ lock: { mode: 'pessimistic_write' } }),
    );
    expect(result.created).toBe(12);
    expect(result.skippedExisting).toBe(0);
    expect(result.items[1]).toEqual(
      expect.objectContaining({
        accountCode: '1561011',
        parentId: '1561',
        baseAccountId: '1561',
        branchId: 'pq',
        invoiceFlag: 1,
        isPostable: true,
        isSplit: false,
      }),
    );
    expect(mirror.mirror).toHaveBeenCalledTimes(12);
    const closed = accounts.save.mock.calls
      .map(([v]) => v as { id: string; isPostable: boolean; isSplit: boolean })
      .filter((v) => !v.isPostable);
    expect(closed.map((v) => v.id)).toEqual(['1561', '1562', '1563']);
    expect(closed.every((v) => v.isSplit)).toBe(true);
  });

  it('chạy lại không sinh trùng', async () => {
    const existing = [
      ...tree(),
      ...['1561', '1562', '1563'].flatMap((leaf) =>
        twoBranches.flatMap((b) =>
          [0, 1].map((flag) =>
            account(
              `${leaf}-${b.id}-${flag}`,
              `${leaf}${b.branchNo}${flag}`,
              leaf,
              { baseAccountId: leaf, branchId: b.id, invoiceFlag: flag },
            ),
          ),
        ),
      ),
    ].map((a) =>
      ['1561', '1562', '1563'].includes(a.id)
        ? { ...a, isSplit: true, isPostable: false }
        : a,
    );
    accounts.find.mockResolvedValue(existing);

    const result = await service.generateChildren('156');
    expect(result).toEqual({ items: [], created: 0, skippedExisting: 12 });
    expect(accounts.save).not.toHaveBeenCalled();
  });

  it('chỉ sinh cho chi nhánh được chọn', async () => {
    branches.find.mockResolvedValue([twoBranches[0]]);
    const result = await service.generateChildren('156', ['pq', 'pq']);
    expect(result.created).toBe(6);
  });

  it('trả 400 khi chi nhánh thiếu mã số hoặc không tồn tại', async () => {
    branches.find.mockResolvedValueOnce([
      twoBranches[0],
      { id: 'lvl', code: 'LVL', branchNo: null },
    ]);
    await expect(service.generateChildren('156')).rejects.toThrow(
      'Chi nhánh chưa có mã số: LVL',
    );

    branches.find.mockResolvedValueOnce([twoBranches[0]]);
    await expect(
      service.generateChildren('156', ['pq', 'ghost']),
    ).rejects.toBeInstanceOf(BadRequestException);

    branches.find.mockResolvedValueOnce([]);
    await expect(service.generateChildren('156')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(accounts.save).not.toHaveBeenCalled();
  });

  it('trả 404, 400 khi tài khoản không có, chưa bật tách hoặc là tài khoản con', async () => {
    accounts.findOne.mockResolvedValueOnce(null);
    await expect(service.generateChildren('x')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    accounts.findOne.mockResolvedValueOnce({ ...root, isSplit: false });
    await expect(service.generateChildren('156')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    accounts.findOne.mockResolvedValueOnce({ ...root, baseAccountId: '1' });
    await expect(service.generateChildren('156')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('trả 409 khi mã con đã thuộc tài khoản khác, kể cả đã xóa mềm', async () => {
    accounts.find.mockResolvedValue([
      ...tree(),
      account('old', '1561011', null, { isDeleted: true }),
    ]);
    await expect(service.generateChildren('156')).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(accounts.save).not.toHaveBeenCalled();
  });

  it('bật lại tài khoản con đã ngừng dùng hoặc đã xóa mềm thay vì sinh mới', async () => {
    const dim = (code: string, flag: number, extra: object) =>
      account(code, code, '1561', {
        baseAccountId: '1561',
        branchId: 'pq',
        invoiceFlag: flag,
        isActive: true,
        ...extra,
      });
    accounts.find.mockResolvedValue([
      root,
      account('1561', '1561', '156'),
      dim('1561010', 0, { isActive: false }),
      dim('1561011', 1, { isDeleted: true }),
    ]);
    branches.find.mockResolvedValue([twoBranches[0]]);

    const result = await service.generateChildren('156');

    expect(result.created).toBe(0);
    expect(result.skippedExisting).toBe(2);
    expect(accounts.save).toHaveBeenCalledWith(
      expect.objectContaining({ id: '1561010', isActive: true }),
    );
    expect(accounts.save).toHaveBeenCalledWith(
      expect.objectContaining({
        id: '1561011',
        isDeleted: false,
        isActive: true,
      }),
    );
    expect(mirror.mirror).toHaveBeenCalledTimes(2);
  });
});
