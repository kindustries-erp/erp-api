import { NotFoundException } from '@nestjs/common';
import { ChartOfAccount } from './entities/chart-of-account.entity';
import { CreateChartOfAccountDto } from './dto/create-chart-of-account.dto';
import { QueryChartOfAccountDto } from './dto/query-chart-of-account.dto';
import { ChartOfAccountCommandService } from './services/chart-of-account-command.service';
import { ChartOfAccountQueryService } from './services/chart-of-account-query.service';
import { ChartOfAccountsManagementService } from './chart-of-accounts-management.service';

describe('ChartOfAccountsManagementService', () => {
  const createdAt = new Date('2026-01-01T00:00:00.000Z');
  const row = {
    id: 'id-1',
    isDeleted: false,
    createdAt,
    updatedAt: createdAt,
  } as ChartOfAccount;

  let query: {
    findAll: jest.Mock;
    findById: jest.Mock;
    findColumnOptions: jest.Mock;
  };
  let command: { create: jest.Mock; update: jest.Mock; softDelete: jest.Mock };
  let service: ChartOfAccountsManagementService;
  const dimension = { generateChildren: jest.fn() };

  beforeEach(() => {
    query = {
      findAll: jest.fn(),
      findById: jest.fn(),
      findColumnOptions: jest.fn(),
    };
    command = { create: jest.fn(), update: jest.fn(), softDelete: jest.fn() };
    service = new ChartOfAccountsManagementService(
      query as unknown as ChartOfAccountQueryService,
      command as unknown as ChartOfAccountCommandService,
      dimension as never,
    );
  });

  it('wraps a response DTO in the message/data envelope without isDeleted', async () => {
    query.findById.mockResolvedValue(row);

    const result = await service.findOne('id-1');

    expect(result.data.id).toBe('id-1');
    expect(result.message).toEqual(expect.any(String));
    expect(result.data).not.toHaveProperty('isDeleted');
  });

  it('throws NotFound when the row is missing or soft-deleted', async () => {
    query.findById.mockResolvedValue(null);

    await expect(service.findOne('missing')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('trả danh sách theo khối pagination của v2', async () => {
    query.findAll.mockResolvedValue({
      items: [row],
      total: 41,
      page: 1,
      pageSize: 20,
      summaries: {},
    });

    const result = await service.findAll({} as QueryChartOfAccountDto);

    expect(result.pagination).toMatchObject({ total: 41, totalPages: 3 });
    expect(result.items[0]).not.toHaveProperty('isDeleted');
  });

  it('passes summaries through with the page', async () => {
    const metric = { total: 9, pageSubtotal: 9, cumulative: 9 };
    query.findAll.mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      pageSize: 20,
      summaries: { amount: metric },
    });

    const result = await service.findAll({} as QueryChartOfAccountDto);

    expect(result.summaries).toEqual({ amount: metric });
  });

  it('delegates column options to the query service', async () => {
    query.findColumnOptions.mockResolvedValue({
      items: [],
      total: 0,
      next: null,
    });

    await service.findColumnOptions('code', undefined, 1, 20, undefined);

    expect(query.findColumnOptions).toHaveBeenCalledWith(
      'code',
      undefined,
      1,
      20,
      undefined,
    );
  });

  it('creates and returns the envelope with a response DTO', async () => {
    command.create.mockResolvedValue(row);
    query.findById.mockResolvedValue(row);

    const result = await service.create({} as CreateChartOfAccountDto);

    expect(result.data.id).toBe('id-1');
    expect(result.message).toEqual(expect.any(String));
  });

  it('soft-deletes an existing row and returns the envelope', async () => {
    command.softDelete.mockResolvedValue({ ...row, isDeleted: true });

    const result = await service.remove('id-1');

    expect(command.softDelete).toHaveBeenCalledWith('id-1');
    expect(result.data.id).toBe('id-1');
    expect(result.data).not.toHaveProperty('isDeleted');
  });

  it('sinh tài khoản con: trả items dạng DTO và số liệu trong extraData', async () => {
    dimension.generateChildren.mockResolvedValue({
      items: [{ ...row, accountCode: '1561011', invoiceFlag: 1 }],
      created: 1,
      skippedExisting: 5,
    });

    const result = await service.generateChildren('id-1', {
      branchIds: ['b1'],
    });

    expect(dimension.generateChildren).toHaveBeenCalledWith('id-1', ['b1']);
    expect(result.extraData).toEqual({ created: 1, skippedExisting: 5 });
    expect(result.items[0]).toEqual(
      expect.objectContaining({ accountCode: '1561011', invoiceFlag: 1 }),
    );
    expect(result.items[0]).not.toHaveProperty('isDeleted');
  });

  it('options trả thêm field chiều và chuyển postableOnly xuống query', async () => {
    const findOptions = jest
      .fn()
      .mockResolvedValue([{ ...row, branchId: 'pq', invoiceFlag: 0 }]);
    Object.assign(query, { findOptions });

    const result = await service.findOptions('true', 'true');

    expect(findOptions).toHaveBeenCalledWith(true, true);
    expect(result.items[0]).toEqual(
      expect.objectContaining({
        branchId: 'pq',
        invoiceFlag: 0,
        isPostable: true,
        isSplit: false,
        baseAccountId: null,
      }),
    );
  });
});
