import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { SpreadsheetPersonalEntity } from '../entities';
import { SpreadsheetPersonalQueryService } from './spreadsheet-personal-query.service';

describe('SpreadsheetPersonalQueryService', () => {
  const createQb = (items: SpreadsheetPersonalEntity[], total: number) => ({
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    addOrderBy: jest.fn().mockReturnThis(),
    skip: jest.fn().mockReturnThis(),
    take: jest.fn().mockReturnThis(),
    getManyAndCount: jest.fn().mockResolvedValue([items, total]),
  });

  const setup = async () => {
    const repo = {
      createQueryBuilder: jest.fn(),
      findOne: jest.fn(),
    };
    const moduleRef = await Test.createTestingModule({
      providers: [
        SpreadsheetPersonalQueryService,
        {
          provide: getRepositoryToken(SpreadsheetPersonalEntity),
          useValue: repo,
        },
      ],
    }).compile();
    return {
      service: moduleRef.get(SpreadsheetPersonalQueryService),
      repo,
    };
  };

  it('throws ForbiddenException when userId is missing', async () => {
    const { service } = await setup();
    await expect(service.findAll({})).rejects.toThrow(ForbiddenException);
  });

  it('filters strictly by createdBy and returns paginated summaries', async () => {
    const { service, repo } = await setup();
    const entity = Object.assign(new SpreadsheetPersonalEntity(), {
      id: 's-1',
      title: 'Chi tiêu',
      description: null,
      activeSheetId: 'sheet-1',
      sheets: [
        {
          id: 'sheet-1',
          name: 'Sheet1',
          rowCount: 50,
          colCount: 20,
          cells: {},
        },
      ],
      createdBy: 'user-1',
      isDeleted: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const qb = createQb([entity], 1);
    repo.createQueryBuilder.mockReturnValue(qb);

    const res = await service.findAll({ page: 1, pageSize: 20 }, 'user-1');
    expect(qb.where).toHaveBeenCalledWith('s.createdBy = :ownerId', {
      ownerId: 'user-1',
    });
    expect(res.items).toHaveLength(1);
    expect(res.items[0].sheetCount).toBe(1);
    expect(res.pagination.total).toBe(1);
  });

  it('blocks access when another user requests findOne', async () => {
    const { service, repo } = await setup();
    repo.findOne.mockResolvedValue({
      id: 's-1',
      createdBy: 'user-1',
      isDeleted: false,
    });

    await expect(service.findOne('s-1', 'user-2')).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('throws NotFoundException when entity does not exist', async () => {
    const { service, repo } = await setup();
    repo.findOne.mockResolvedValue(null);

    await expect(service.findOne('s-missing', 'user-1')).rejects.toThrow(
      NotFoundException,
    );
  });
});
