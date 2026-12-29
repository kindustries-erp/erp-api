import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { RBAC_PERMISSIONS_KEY } from '@/auth/decorators/require-permissions.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { DebtsGarageController } from './debts-garage.controller';

const read = (resource: string, branchIds?: string[]) => ({
  resource,
  action: ErpAction.READ,
  ...(branchIds ? { conditions: { branchIds } } : {}),
});
const GRANTS: Record<string, unknown[]> = {
  full: [read(ErpResource.GARAGE_DEBTS), read(ErpResource.INVOICES)],
  debtsOnly: [read(ErpResource.GARAGE_DEBTS)],
  oneBranch: [
    read(ErpResource.GARAGE_DEBTS),
    read(ErpResource.INVOICES, ['b1']),
  ],
};
const as = (sub: string) => ({ user: { sub } });

function makeController() {
  const customers = {
    findPage: jest.fn().mockResolvedValue({ items: [] }),
    findColumnOptions: jest.fn().mockResolvedValue({ items: [] }),
  };
  const suppliers = {
    findPage: jest.fn().mockResolvedValue({ items: [] }),
    findColumnOptions: jest.fn().mockResolvedValue({ items: [] }),
  };
  const groupDetail = {
    findGroupCases: jest.fn().mockResolvedValue({ items: [] }),
  };
  const analytics = {
    getAnalytics: jest.fn().mockResolvedValue({}),
    getStats: jest
      .fn()
      .mockResolvedValue({ total: null, groups: {}, metrics: {} }),
  };
  const horizons = { findCases: jest.fn().mockResolvedValue({ items: [] }) };
  const rbac = {
    getUserPermissions: jest
      .fn()
      .mockImplementation(async (id: string) => GRANTS[id] ?? []),
  };
  const controller = new DebtsGarageController(
    customers as never,
    groupDetail as never,
    suppliers as never,
    analytics as never,
    horizons as never,
    rbac as never,
  );
  return {
    controller,
    customers,
    groupDetail,
    suppliers,
    analytics,
    horizons,
  };
}

describe('DebtsGarageController', () => {
  it('mọi endpoint đọc yêu cầu GARAGE_DEBTS:READ', () => {
    const proto = DebtsGarageController.prototype as unknown as Record<
      string,
      () => void
    >;
    const names = [
      'customersList',
      'customersColumnOptions',
      'customerCases',
      'supplierCases',
      'suppliersList',
      'suppliersColumnOptions',
      'analyticsOverview',
      'stats',
      'horizonCases',
    ];
    for (const name of names) {
      const meta = Reflect.getMetadata(RBAC_PERMISSIONS_KEY, proto[name]) as
        | Array<{ resource: string; action: string }>
        | undefined;
      expect(meta).toEqual([
        { resource: ErpResource.GARAGE_DEBTS, action: ErpAction.READ },
      ]);
    }
  });

  it('không gửi chi nhánh → service nhận undefined, không từ chối', async () => {
    const { controller, customers, analytics } = makeController();

    await controller.customersList({}, undefined);
    expect(customers.findPage.mock.calls[0][0].branchId).toBeUndefined();
    await controller.analyticsOverview(undefined);
    expect(analytics.getAnalytics.mock.calls[0][0].branchId).toBeUndefined();
    await controller.stats('b1');
    expect(analytics.getStats).toHaveBeenCalledWith('b1');
  });

  it('list gắn chi nhánh và đổi date_from/date_to thành from/to', async () => {
    const { controller, suppliers } = makeController();

    await controller.suppliersList(
      { page: 2, date_from: '2026-08-01', date_to: '2026-08-31' },
      'b1',
    );

    expect(suppliers.findPage).toHaveBeenCalledWith(
      expect.objectContaining({
        page: 2,
        branchId: 'b1',
        from: '2026-08-01',
        to: '2026-08-31',
      }),
    );
  });

  it('column-options parse bộ lọc dạng rút gọn và giữ chi nhánh', async () => {
    const { controller, customers } = makeController();

    await controller.customersColumnOptions(
      'customerName',
      'b1',
      'an',
      '1',
      '20',
      JSON.stringify({ licensePlate: ['51A'] }),
    );

    expect(customers.findColumnOptions).toHaveBeenCalledWith(
      'customerName',
      expect.objectContaining({
        search: 'an',
        filters: { columnFilters: { licensePlate: ['51A'] } },
      }),
      expect.objectContaining({ branchId: 'b1', withInvoices: false }),
    );
  });

  it('column-options theo cách gộp và phạm vi của bảng; groupBy lạ -> 400', async () => {
    const { controller, suppliers } = makeController();

    await controller.suppliersColumnOptions(
      'groupLabel',
      'b1',
      undefined,
      undefined,
      undefined,
      undefined,
      'customer',
      'outstanding',
    );

    expect(suppliers.findColumnOptions).toHaveBeenCalledWith(
      'groupLabel',
      expect.any(Object),
      expect.objectContaining({
        branchId: 'b1',
        groupBy: 'customer',
        scope: 'outstanding',
      }),
    );
    await expect(
      controller.customersColumnOptions(
        'groupLabel',
        'b1',
        undefined,
        undefined,
        undefined,
        undefined,
        'plate',
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('chi tiết nhóm: phải thu/phải trả đúng chiều, mặc định gộp theo xe, giữ chi nhánh và from/to', async () => {
    const { controller, groupDetail } = makeController();

    await controller.customerCases(
      { groupKey: '51A-1', scope: 'all', date_from: '2026-08-01' },
      'b1',
    );
    expect(groupDetail.findGroupCases).toHaveBeenLastCalledWith(
      expect.objectContaining({
        direction: 'RECEIVABLE',
        groupBy: 'vehicle',
        groupKey: '51A-1',
        scope: 'all',
        branchId: 'b1',
        from: '2026-08-01',
      }),
    );

    await controller.supplierCases(
      { groupKey: 'SUPPLIER|N1', groupBy: 'party' },
      'b1',
    );
    expect(groupDetail.findGroupCases).toHaveBeenLastCalledWith(
      expect.objectContaining({
        direction: 'PAYABLE',
        groupBy: 'party',
        groupKey: 'SUPPLIER|N1',
      }),
    );
  });

  it('số hóa đơn chỉ mở cho người có INVOICES:READ, kể cả khi query tự gửi withInvoices', async () => {
    const { controller, customers, groupDetail } = makeController();
    const seen = () => customers.findPage.mock.lastCall[0].withInvoices;

    await controller.customersList({}, 'b1', as('full'));
    expect(seen()).toBe(true);
    await controller.customersList(
      { withInvoices: true } as never,
      'b1',
      as('debtsOnly'),
    );
    expect(seen()).toBe(false);
    await controller.supplierCases({ groupKey: 'X' }, 'b1', as('full'));
    expect(groupDetail.findGroupCases.mock.lastCall[0].withInvoices).toBe(true);
  });

  it('quyền hóa đơn giới hạn chi nhánh: chỉ xem khi lọc đúng chi nhánh đó', async () => {
    const { controller, suppliers } = makeController();
    const seen = () => suppliers.findPage.mock.lastCall[0].withInvoices;

    await controller.suppliersList({}, 'b1', as('oneBranch'));
    expect(seen()).toBe(true);
    await controller.suppliersList({}, 'b2', as('oneBranch'));
    expect(seen()).toBe(false);
    await controller.suppliersList({}, undefined, as('oneBranch'));
    expect(seen()).toBe(false);
  });

  it('không xem được hóa đơn mà lọc, sắp, gợi ý theo cột hóa đơn thì 403', async () => {
    const { controller, customers } = makeController();
    const user = as('debtsOnly');
    const filter = JSON.stringify({ invoiceStatus: ['NONE'] });

    await expect(
      controller.customersList({ column_filters: filter }, 'b1', user),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      controller.customersList({ sort: 'invoiceMissing:desc' }, 'b1', user),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      controller.customersColumnOptions(
        'invoiceStatus',
        'b1',
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        user,
      ),
    ).rejects.toThrow(ForbiddenException);
    expect(customers.findPage).not.toHaveBeenCalled();
    await controller.customersList(
      { column_filters: filter },
      'b1',
      as('full'),
    );
    expect(customers.findPage).toHaveBeenCalledTimes(1);
  });

  it('analytics: groupBy hợp lệ chuyển cho service, giá trị lạ bị từ chối', async () => {
    const { controller, analytics } = makeController();

    await controller.analyticsOverview('b1', undefined, undefined, 'customer');
    expect(analytics.getAnalytics).toHaveBeenLastCalledWith(
      expect.objectContaining({ branchId: 'b1', groupBy: 'customer' }),
    );
    await expect(
      controller.analyticsOverview('b1', undefined, undefined, 'x; DROP'),
    ).rejects.toThrow(BadRequestException);
  });

  it('mốc thời gian lạ bị từ chối', () => {
    const { controller, horizons } = makeController();

    expect(() => controller.horizonCases('x; DROP', {}, 'b1')).toThrow(
      BadRequestException,
    );
    expect(horizons.findCases).not.toHaveBeenCalled();
  });

  it('mốc hợp lệ chuyển tham số cho service', async () => {
    const { controller, horizons } = makeController();

    await controller.horizonCases(
      'nextMonthDue',
      { page: 3, sortBy: 'balanceAmount', sortOrder: 'ASC' },
      'b1',
    );

    expect(horizons.findCases).toHaveBeenCalledWith(
      expect.objectContaining({
        horizon: 'nextMonthDue',
        branchId: 'b1',
        page: 3,
        sortBy: 'balanceAmount',
        sortOrder: 'ASC',
      }),
    );
  });
});
