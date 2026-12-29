import { BadRequestException, ParseUUIDPipe } from '@nestjs/common';
import { ROUTE_ARGS_METADATA } from '@nestjs/common/constants';
import { RBAC_PERMISSIONS_KEY } from '@/auth/decorators/require-permissions.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { CasesGarageController } from './cases-garage.controller';

function makeController() {
  const list = { findPage: jest.fn().mockResolvedValue({ items: [] }) };
  const options = { findOptions: jest.fn().mockResolvedValue({ items: [] }) };
  const detail = {
    findById: jest.fn().mockResolvedValue({}),
    findByCode: jest.fn().mockResolvedValue({}),
  };
  const services = { findPage: jest.fn().mockResolvedValue({ items: [] }) };
  const grossProfit = { getReport: jest.fn().mockResolvedValue({ items: [] }) };
  const progress = { findPage: jest.fn().mockResolvedValue({ items: [] }) };
  const customer = {
    findByCase: jest.fn().mockResolvedValue({}),
    findByGarageCustomer: jest.fn().mockResolvedValue({}),
  };
  const garageCustomers = {
    findOne: jest
      .fn()
      .mockResolvedValue({ id: 'g1', code: 'KHG-0001', name: 'An' }),
  };
  const plates = {
    suggest: jest.fn().mockResolvedValue([]),
    suggestByCustomer: jest.fn().mockResolvedValue([]),
  };
  const controller = new CasesGarageController(
    list as never,
    options as never,
    detail as never,
    services as never,
    grossProfit as never,
    progress as never,
    customer as never,
    garageCustomers as never,
    plates as never,
  );
  return {
    controller,
    list,
    options,
    detail,
    services,
    grossProfit,
    progress,
    customer,
    garageCustomers,
    plates,
  };
}

describe('CasesGarageController', () => {
  it('mọi endpoint đọc yêu cầu GARAGE:READ', () => {
    const proto = CasesGarageController.prototype as unknown as Record<
      string,
      () => void
    >;
    for (const name of [
      'listCases',
      'plateSuggest',
      'customerSuggest',
      'columnOptions',
      'listServices',
      'grossProfitReport',
      'progressBoard',
      'byCode',
      'customerCases',
      'byId',
    ]) {
      const meta = Reflect.getMetadata(RBAC_PERMISSIONS_KEY, proto[name]) as
        | Array<{ resource: string; action: string }>
        | undefined;
      expect(meta).toEqual([
        { resource: ErpResource.GARAGE, action: ErpAction.READ },
      ]);
    }
  });

  it('phiếu cùng khách nhận tham số bảng chuẩn; chi nhánh lấy từ header, không lấy từ query', async () => {
    const { controller, customer } = makeController();
    await controller.customerCases(
      'c1',
      { page: 2, date_from: '2026-01-01', summary_keys: 'outstandingAmount' },
      'b1',
    );
    expect(customer.findByCase).toHaveBeenCalledWith(
      'b1',
      'c1',
      expect.objectContaining({
        page: 2,
        from: '2026-01-01',
        summaryKeys: 'outstandingAmount',
      }),
    );
  });

  it('route cố định khai báo trước `:id`', () => {
    const names = Object.getOwnPropertyNames(
      CasesGarageController.prototype,
    ).filter((n) => n !== 'constructor');
    expect(names.indexOf('byId')).toBe(names.length - 1);
  });

  it('`:id` phải là UUID (ParseUUIDPipe), chuỗi lạ bị từ chối trước khi vào service', async () => {
    const args = Reflect.getMetadata(
      ROUTE_ARGS_METADATA,
      CasesGarageController,
      'byId',
    ) as Record<string, { data?: string; pipes: unknown[] }>;
    const idArg = Object.values(args).find((a) => a.data === 'id');
    expect(idArg?.pipes[0]).toBeInstanceOf(ParseUUIDPipe);
    await expect(
      (idArg?.pipes[0] as ParseUUIDPipe).transform('abc', {
        type: 'param',
        data: 'id',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('không gửi chi nhánh → service nhận undefined, không từ chối', async () => {
    const { controller, list, detail, grossProfit } = makeController();
    await controller.listCases({}, undefined);
    expect(list.findPage.mock.calls[0][0].branchId).toBeUndefined();
    await controller.byId('x', undefined);
    expect(detail.findById).toHaveBeenCalledWith(undefined, 'x');
    await controller.grossProfitReport({}, undefined);
    expect(grossProfit.getReport.mock.calls[0][0].branchId).toBeUndefined();
  });

  it('list đổi tên tham số query sang filter của service', async () => {
    const { controller, services } = makeController();
    await controller.listServices(
      {
        page: 2,
        date_from: '2026-08-01',
        column_filters: '{"a":["b"]}',
        summary_keys: 'tienCoThue',
        serviceType: 'DV',
      },
      'b1',
    );
    expect(services.findPage).toHaveBeenCalledWith(
      expect.objectContaining({
        branchId: 'b1',
        page: 2,
        from: '2026-08-01',
        column_filters: '{"a":["b"]}',
        summaryKeys: 'tienCoThue',
        serviceType: 'DV',
      }),
    );
  });
  it('phiếu của khách garage: tra khách rồi lọc theo customer_id', async () => {
    const { controller, customer, garageCustomers } = makeController();
    await controller.garageCustomerCases('g1', { page: 1 });

    expect(garageCustomers.findOne).toHaveBeenCalledWith('g1');
    expect(customer.findByGarageCustomer).toHaveBeenCalledWith(
      { id: 'g1', code: 'KHG-0001', name: 'An' },
      expect.objectContaining({ page: 1 }),
    );
  });

  it('plateSuggest truyền chi nhánh, chuỗi gõ và limit', async () => {
    const { controller, plates } = makeController();
    await controller.plateSuggest({ q: '51L-906', limit: 5 }, 'br1');
    expect(plates.suggest).toHaveBeenCalledWith('br1', '51L-906', 5);
  });

  it('customerSuggest truyền chi nhánh, tên đang gõ và limit', async () => {
    const { controller, plates } = makeController();
    await controller.customerSuggest({ q: 'công ty', limit: 5 }, 'br1');
    expect(plates.suggestByCustomer).toHaveBeenCalledWith('br1', 'công ty', 5);
  });
});
