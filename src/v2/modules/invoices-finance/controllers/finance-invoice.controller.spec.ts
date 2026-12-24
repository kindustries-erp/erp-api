import { AUDIT_LOG_META_KEY } from '@/v2/core/platform/audit';
import { FinanceInvoicesService } from '../invoices-finance.service';
import { CreateInvoiceDto } from '../dto/create-invoice.dto';
import { QueryInvoiceDto } from '../dto/query-invoice.dto';
import { UpdateInvoiceDto } from '../dto/update-invoice.dto';
import { FinanceInvoiceController } from './finance-invoice.controller';

describe('FinanceInvoiceController', () => {
  let service: {
    findAll: jest.Mock;
    findColumnOptions: jest.Mock;
    getStats: jest.Mock;
    findOne: jest.Mock;
    create: jest.Mock;
    update: jest.Mock;
    remove: jest.Mock;
    bulkSetBranch: jest.Mock;
    bulkSetNotes: jest.Mock;
  };
  let controller: FinanceInvoiceController;

  beforeEach(() => {
    service = {
      findAll: jest.fn(),
      findColumnOptions: jest.fn(),
      getStats: jest.fn(),
      findOne: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      remove: jest.fn(),
      bulkSetBranch: jest.fn(),
      bulkSetNotes: jest.fn(),
    };
    controller = new FinanceInvoiceController(
      service as unknown as FinanceInvoicesService,
    );
  });

  it('delegates the list query to the facade', async () => {
    const query = {} as QueryInvoiceDto;

    await controller.findAll(query, 'branch-1');

    expect(service.findAll).toHaveBeenCalledWith(query, 'branch-1');
  });

  it('delegates stats to the facade', async () => {
    await controller.getStats(undefined);

    expect(service.getStats).toHaveBeenCalledTimes(1);
  });

  it('delegates column options with parsed paging', async () => {
    await controller.columnOptions(
      {
        column: 'code',
        search: 'ab',
        page: 2,
        pageSize: 50,
        filters: '{"status":["ACTIVE"]}',
      },
      'branch-1',
    );

    expect(service.findColumnOptions).toHaveBeenCalledWith(
      'code',
      'ab',
      2,
      50,
      '{"status":["ACTIVE"]}',
      'branch-1',
    );
  });

  it('delegates detail, create, update and remove with the id and DTO', async () => {
    const createDto = {} as CreateInvoiceDto;
    const updateDto = {} as UpdateInvoiceDto;

    await controller.findOne('id-1');
    await controller.create(
      createDto,
      { user: { sub: 'user-1' } },
      undefined,
      false,
    );
    await controller.update('id-1', updateDto);
    await controller.remove('id-1');

    expect(service.findOne).toHaveBeenCalledWith('id-1');
    expect(service.create).toHaveBeenCalledWith(createDto, 'user-1');
    expect(service.update).toHaveBeenCalledWith('id-1', updateDto);
    expect(service.remove).toHaveBeenCalledWith('id-1');
  });

  it('delegates bulk branch and bulk notes to the service', async () => {
    await controller.bulkSetBranch({ ids: ['a'], branchIds: ['b1'] } as any);
    await controller.bulkSetNotes({ ids: ['a'], notes: null } as any);

    expect(service.bulkSetBranch).toHaveBeenCalledWith(['a'], ['b1']);
    expect(service.bulkSetNotes).toHaveBeenCalledWith(['a'], null);
  });

  it('mọi route ghi đều có nhật ký theo hóa đơn', () => {
    for (const name of [
      'create',
      'update',
      'remove',
      'bulkSetBranch',
      'bulkSetCategory',
      'bulkSetNotes',
    ] as const)
      expect(
        Reflect.getMetadata(AUDIT_LOG_META_KEY, controller[name]),
      ).toMatchObject({ entityType: 'INVOICE' });
  });

  it('quyền giới hạn chi nhánh: tạo hóa đơn không chọn chi nhánh thì gán chi nhánh được phép', async () => {
    const dto = {} as CreateInvoiceDto;

    await controller.create(dto, { user: { sub: 'u' } }, 'branch-1', true);

    expect(dto.branchIds).toEqual(['branch-1']);
  });
});
