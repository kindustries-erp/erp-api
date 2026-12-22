import { ChartOfAccountsManagementService } from '../chart-of-accounts-management.service';
import { CreateChartOfAccountDto } from '../dto/create-chart-of-account.dto';
import { QueryChartOfAccountDto } from '../dto/query-chart-of-account.dto';
import { UpdateChartOfAccountDto } from '../dto/update-chart-of-account.dto';
import { ChartOfAccountController } from './chart-of-account.controller';

describe('ChartOfAccountController', () => {
  let service: {
    findAll: jest.Mock;
    findColumnOptions: jest.Mock;
    findOne: jest.Mock;
    create: jest.Mock;
    update: jest.Mock;
    remove: jest.Mock;
  };
  let controller: ChartOfAccountController;

  beforeEach(() => {
    service = {
      findAll: jest.fn(),
      findColumnOptions: jest.fn(),
      findOne: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      remove: jest.fn(),
    };
    controller = new ChartOfAccountController(
      service as unknown as ChartOfAccountsManagementService,
    );
  });

  it('delegates the list query to the facade', async () => {
    const query = {} as QueryChartOfAccountDto;

    await controller.findAll(query);

    expect(service.findAll).toHaveBeenCalledWith(query);
  });

  it('delegates column options with parsed paging', async () => {
    await controller.columnOptions(
      'code',
      'ab',
      '2',
      '50',
      '{"status":["ACTIVE"]}',
    );

    expect(service.findColumnOptions).toHaveBeenCalledWith(
      'code',
      'ab',
      2,
      50,
      '{"status":["ACTIVE"]}',
    );
  });

  it('delegates dropdown options', async () => {
    Object.assign(service, { findOptions: jest.fn() });

    await controller.options('true', 'true');

    expect(
      (service as unknown as { findOptions: jest.Mock }).findOptions,
    ).toHaveBeenCalledWith('true', 'true');
  });

  it('delegates generate-children with the id and body', async () => {
    const generateChildren = jest.fn();
    Object.assign(service, { generateChildren });

    await controller.generateChildren('id-1', { branchIds: ['b1'] });

    expect(generateChildren).toHaveBeenCalledWith('id-1', {
      branchIds: ['b1'],
    });
  });

  it('delegates detail, create, update and remove with the id and DTO', async () => {
    const createDto = {} as CreateChartOfAccountDto;
    const updateDto = {} as UpdateChartOfAccountDto;

    await controller.findOne('id-1');
    await controller.create(createDto);
    await controller.update('id-1', updateDto);
    await controller.remove('id-1');

    expect(service.findOne).toHaveBeenCalledWith('id-1');
    expect(service.create).toHaveBeenCalledWith(createDto);
    expect(service.update).toHaveBeenCalledWith('id-1', updateDto);
    expect(service.remove).toHaveBeenCalledWith('id-1');
  });
});
