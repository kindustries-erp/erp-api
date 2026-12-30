import { BadRequestException } from '@nestjs/common';
import {
  RBAC_ANY_PERMISSIONS_KEY,
  RBAC_PERMISSIONS_KEY,
} from '@/auth/decorators/require-permissions.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { CashflowVouchersGarageController } from './cashflow-vouchers-garage.controller';

function make() {
  const query = {
    findPage: jest.fn().mockResolvedValue({ items: [] }),
    findColumnOptions: jest.fn().mockResolvedValue({}),
    findOne: jest.fn().mockResolvedValue({}),
  };
  const insight = {
    getDashboard: jest.fn().mockResolvedValue({}),
    getMonthlyFlow: jest.fn().mockResolvedValue([]),
    getStats: jest
      .fn()
      .mockResolvedValue({ total: 0, groups: {}, metrics: {} }),
    findPotentialDuplicates: jest.fn().mockResolvedValue({}),
  };
  const allocations = { findByVoucher: jest.fn().mockResolvedValue([]) };
  const partners = { search: jest.fn().mockResolvedValue([]) };
  const debtLines = { find: jest.fn().mockResolvedValue([]) };
  return {
    controller: new CashflowVouchersGarageController(
      query as never,
      insight as never,
      allocations as never,
      partners as never,
      debtLines as never,
    ),
    debtLines,
    partners,
    query,
    insight,
    allocations,
  };
}

const proto = CashflowVouchersGarageController.prototype as unknown as Record<
  string,
  () => void
>;

describe('CashflowVouchersGarageController', () => {
  it('đọc cần GARAGE_CASHFLOW:READ; duplicate-check cần CREATE hoặc UPDATE', () => {
    const read = [
      { resource: ErpResource.GARAGE_CASHFLOW, action: ErpAction.READ },
    ];
    for (const name of [
      'list',
      'columnOptions',
      'dashboard',
      'stats',
      'detail',
      'allocationsOf',
      'partnerSuggestions',
      'caseDebtLines',
    ]) {
      expect(Reflect.getMetadata(RBAC_PERMISSIONS_KEY, proto[name])).toEqual(
        read,
      );
    }
    const any = Reflect.getMetadata(
      RBAC_ANY_PERMISSIONS_KEY,
      proto.duplicateCheck,
    ) as Array<{ action: string }>;
    expect(any.map((p) => p.action).sort()).toEqual(
      [ErpAction.CREATE, ErpAction.UPDATE].sort(),
    );
  });

  it('không gửi chi nhánh → service nhận undefined (mọi chi nhánh)', async () => {
    const { controller, query, insight } = make();
    await controller.list({} as never, undefined);
    expect(query.findPage.mock.calls[0][0].branchId).toBeUndefined();
    await controller.dashboard(undefined);
    expect(insight.getDashboard.mock.calls[0][0]).toBeUndefined();
    await controller.detail('id', undefined);
    expect(query.findOne).toHaveBeenCalledWith(undefined, 'id');
  });

  it('chuyển chi nhánh và kỳ xuống service', async () => {
    const { controller, query, insight } = make();
    await controller.list({ page: 2 } as never, 'b1');
    expect(query.findPage).toHaveBeenCalledWith(
      expect.objectContaining({ branchId: 'b1', page: 2 }),
    );
    await controller.dashboard('b1', '2026-11-01', '2026-11-30');
    expect(insight.getDashboard).toHaveBeenCalledWith('b1', {
      from: '2026-11-01',
      to: '2026-11-30',
    });
    await controller.stats('b1', '2026-12-01', '2026-12-31');
    expect(insight.getStats).toHaveBeenCalledWith('b1', {
      from: '2026-12-01',
      to: '2026-12-31',
    });
    await controller.detail('11111111-1111-4111-8111-111111111111', 'b1');
    expect(query.findOne).toHaveBeenCalledWith(
      'b1',
      '11111111-1111-4111-8111-111111111111',
    );
  });

  it('overview: trả thêm 12 tháng ở sections; chip tab không chạy truy vấn tháng', async () => {
    const { controller, insight } = make();
    const months = [{ month: '2026-11', cashIn: 5, cashOut: 2 }];
    insight.getMonthlyFlow.mockResolvedValue(months);
    const res = await controller.dashboard('b1', '2026-11-01', '2026-11-30');
    expect(insight.getMonthlyFlow).toHaveBeenCalledWith('b1', '2026-11-30');
    expect(res).toMatchObject({
      metrics: { receiptPaid: 0 },
      sections: { months },
    });
    insight.getMonthlyFlow.mockClear();
    await controller.stats('b1');
    expect(insight.getMonthlyFlow).not.toHaveBeenCalled();
  });

  it('phân bổ của phiếu: chuyển chi nhánh và id xuống service', async () => {
    const { controller, allocations } = make();
    await controller.allocationsOf(
      '11111111-1111-4111-8111-111111111111',
      'b1',
    );
    expect(allocations.findByVoucher).toHaveBeenCalledWith(
      'b1',
      '11111111-1111-4111-8111-111111111111',
    );
  });

  it('partners: gọi tìm danh bạ với từ khóa, mặc định 10 dòng', async () => {
    const { controller, partners } = make();
    await controller.partnerSuggestions({ search: 'ncc' });
    expect(partners.search).toHaveBeenCalledWith('ncc', 10);
    await controller.partnerSuggestions({ search: '01', limit: 5 });
    expect(partners.search).toHaveBeenLastCalledWith('01', 5);
  });

  it('case-debt-lines: truyền chi nhánh, phiếu dịch vụ và phiếu đang sửa', async () => {
    const { controller, debtLines } = make();
    await controller.caseDebtLines('c1', 'B1', 'v1');
    expect(debtLines.find).toHaveBeenCalledWith('B1', 'c1', 'v1');
  });
});
