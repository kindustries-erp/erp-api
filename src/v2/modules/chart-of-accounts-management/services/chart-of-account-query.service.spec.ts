import { Repository } from 'typeorm';
import { applyListSummaries } from '@/common/utils/table-query';
import { ChartOfAccount } from '../entities/chart-of-account.entity';
import { QueryChartOfAccountDto } from '../dto/query-chart-of-account.dto';
import { ChartOfAccountQueryService } from './chart-of-account-query.service';

jest.mock('@/common/utils/table-query', () => ({
  ...jest.requireActual('@/common/utils/table-query'),
  applyListSummaries: jest.fn(),
}));

describe('ChartOfAccountQueryService', () => {
  let qb: Record<string, jest.Mock>;
  let repo: { createQueryBuilder: jest.Mock; findOne: jest.Mock };
  let service: ChartOfAccountQueryService;

  beforeEach(() => {
    qb = {
      where: jest.fn().mockReturnThis(),
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      orWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      addOrderBy: jest.fn().mockReturnThis(),
      select: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      groupBy: jest.fn().mockReturnThis(),
      offset: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      getManyAndCount: jest.fn().mockResolvedValue([[], 0]),
      getRawOne: jest.fn().mockResolvedValue({}),
      getRawMany: jest.fn().mockResolvedValue([]),
    };
    qb.clone = jest.fn(() => qb);
    repo = { createQueryBuilder: jest.fn(() => qb), findOne: jest.fn() };
    (applyListSummaries as jest.Mock).mockResolvedValue({});
    service = new ChartOfAccountQueryService(
      repo as unknown as Repository<ChartOfAccount>,
    );
  });

  it('excludes soft-deleted rows and paginates', async () => {
    const result = await service.findAll({
      page: 2,
      pageSize: 10,
    } as QueryChartOfAccountDto);

    expect(qb.where).toHaveBeenCalledWith('e.isDeleted = :isDeleted', {
      isDeleted: false,
    });
    expect(qb.skip).toHaveBeenCalledWith(10);
    expect(qb.take).toHaveBeenCalledWith(10);
    expect(result).toMatchObject({
      items: [],
      total: 0,
      page: 2,
      pageSize: 10,
    });
  });

  it('orders by account code when no sort is given', async () => {
    await service.findAll({} as QueryChartOfAccountDto);

    expect(qb.orderBy).toHaveBeenCalledWith('e.accountCode', 'ASC');
  });

  it('applies the keyword to the searchable columns', async () => {
    await service.findAll({ search: '  abc ' } as QueryChartOfAccountDto);

    expect(qb.andWhere).toHaveBeenCalledTimes(1);
  });

  it('sorts by status', async () => {
    await service.findAll({ sort: '-isActive' } as QueryChartOfAccountDto);

    expect(qb.orderBy).toHaveBeenCalledWith('e.isActive', 'DESC');
  });

  it('returns every live account for dropdowns, optionally only active', async () => {
    const find = jest.fn().mockResolvedValue([]);
    Object.assign(repo, { find });

    await service.findOptions();
    await service.findOptions(true);

    expect(find).toHaveBeenNthCalledWith(1, {
      where: { isDeleted: false },
      order: { accountCode: 'ASC' },
    });
    expect(find).toHaveBeenNthCalledWith(2, {
      where: { isDeleted: false, isActive: true },
      order: { accountCode: 'ASC' },
    });
  });

  it('labels parent options with code and name', async () => {
    Object.assign(repo, {
      find: jest
        .fn()
        .mockResolvedValue([{ accountCode: '111', accountName: 'Tiền mặt' }]),
    });
    qb.getRawOne.mockResolvedValue({ total: 1 });
    qb.getRawMany.mockResolvedValue([{ value: '111' }]);

    const result = await service.findColumnOptions(
      'parentAccount',
      undefined,
      1,
      20,
      undefined,
    );

    expect(result.items).toEqual([{ value: '111', label: '111 — Tiền mặt' }]);
  });

  it('finds an active row by id', async () => {
    repo.findOne.mockResolvedValue({ id: 'id-1' });

    await expect(service.findById('id-1')).resolves.toEqual({ id: 'id-1' });
    expect(repo.findOne).toHaveBeenCalledWith({
      where: { id: 'id-1', isDeleted: false },
      relations: { parent: true },
    });
  });
});
