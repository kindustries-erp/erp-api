import { CashflowOverviewFacade } from '../cashflow-overview.facade';
import { CashflowVouchersManagementModule } from '../cashflow-vouchers-management.module';
import type { CashflowOverviewService } from '../services/cashflow-overview.service';
import type { CashflowPartnerFlowService } from '../services/cashflow-partner-flow.service';
import type { CashflowSourceAccessService } from '../services/cashflow-source-access.service';
import { CashflowManagementReadController } from './cashflow-management-read.controller';
import { CashflowOverviewController } from './cashflow-overview.controller';

const PERIOD = { date_from: '2026-12-01', date_to: '2026-12-26' };

function setup(resolveSourceType: jest.Mock) {
  const overviews = { overview: jest.fn().mockResolvedValue('overview') };
  const partners = {
    list: jest.fn().mockResolvedValue('list'),
    detail: jest.fn().mockResolvedValue('detail'),
  };
  const facade = new CashflowOverviewFacade(
    overviews as unknown as CashflowOverviewService,
    partners as unknown as CashflowPartnerFlowService,
    { resolveSourceType } as unknown as CashflowSourceAccessService,
  );
  return { ctrl: new CashflowOverviewController(facade), overviews, partners };
}

describe('CashflowOverviewController', () => {
  const req = { user: { sub: 'u-1' } };

  it('nguồn tiền thu hẹp theo quyền ở cả ba route', async () => {
    const access = jest.fn().mockResolvedValue('CASH');
    const { ctrl, overviews, partners } = setup(access);
    const scope = { branchId: 'b-1', sourceType: 'CASH' };
    await ctrl.overview(PERIOD, req, 'b-1');
    await ctrl.partners(PERIOD, req, 'b-1');
    await ctrl.partnerDetail({ ...PERIOD, partnerKey: 'k' }, req, 'b-1');
    expect(access).toHaveBeenCalledWith('u-1');
    expect(overviews.overview).toHaveBeenCalledWith(PERIOD, scope);
    expect(partners.list).toHaveBeenCalledWith(PERIOD, scope);
    expect(partners.detail).toHaveBeenCalledWith(
      { ...PERIOD, partnerKey: 'k' },
      scope,
    );
  });

  it('không có quyền thì không đọc số liệu', async () => {
    const { ctrl, overviews } = setup(
      jest.fn().mockRejectedValue(new Error('403')),
    );
    await expect(ctrl.overview(PERIOD, req, undefined)).rejects.toThrow('403');
    expect(overviews.overview).not.toHaveBeenCalled();
  });

  it('đăng ký trước controller có `:id`', () => {
    const list = Reflect.getMetadata(
      'controllers',
      CashflowVouchersManagementModule,
    ) as unknown[];
    expect(list.indexOf(CashflowOverviewController)).toBeGreaterThanOrEqual(0);
    expect(list.indexOf(CashflowOverviewController)).toBeLessThan(
      list.indexOf(CashflowManagementReadController),
    );
  });
});
