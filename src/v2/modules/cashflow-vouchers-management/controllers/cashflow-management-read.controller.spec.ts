import { ForbiddenException, NotFoundException } from '@nestjs/common';

import type { CashflowVouchersManagementFacade } from '../cashflow-vouchers-management.facade';
import { CashflowVouchersManagementFacade as Facade } from '../cashflow-vouchers-management.facade';
import type { CashflowAnalyticsService } from '../services/cashflow-analytics.service';
import type { CashflowManagementDetailService } from '../services/cashflow-management-detail.service';
import type { CashflowManagementExportService } from '../services/cashflow-management-export.service';
import type { CashflowManagementQueryService } from '../services/cashflow-management-query.service';
import type { CashflowSourceAccessService } from '../services/cashflow-source-access.service';
import { CashflowManagementReadController } from './cashflow-management-read.controller';

const ROUTE_ORDER = Object.getOwnPropertyNames(
  CashflowManagementReadController.prototype,
).filter((n) => n !== 'constructor' && n !== 'caller');

describe('CashflowManagementReadController', () => {
  const facade = {
    list: jest.fn().mockResolvedValue('list'),
    columnOptions: jest.fn().mockResolvedValue('opts'),
    tabStats: jest.fn().mockResolvedValue('stats'),
    dashboardStats: jest.fn().mockResolvedValue('dash'),
    partnerStats: jest.fn().mockResolvedValue('partners'),
    traceabilityGraph: jest.fn().mockResolvedValue('graph'),
    b03Report: jest.fn().mockResolvedValue('b03'),
    findOne: jest.fn().mockResolvedValue('one'),
    purposeAccounts: jest.fn().mockResolvedValue('tk'),
  };
  const ctrl = new CashflowManagementReadController(
    facade as unknown as CashflowVouchersManagementFacade,
  );
  const req = { user: { sub: 'u-1' } };

  beforeEach(() => jest.clearAllMocks());

  it('route tĩnh khai báo trước :id', () => {
    expect(ROUTE_ORDER.indexOf('findOne')).toBe(ROUTE_ORDER.length - 1);
  });

  it('truyền user và chi nhánh header xuống facade', async () => {
    await ctrl.list({ sourceType: 'BANK' }, req, 'b1');
    expect(facade.list).toHaveBeenCalledWith(
      { userId: 'u-1', branchId: 'b1' },
      { sourceType: 'BANK' },
    );
    await ctrl.stats({ sourceType: 'BANK' }, req, 'b1');
    expect(facade.tabStats).toHaveBeenCalledWith(
      { userId: 'u-1', branchId: 'b1' },
      { sourceType: 'BANK' },
    );
    await ctrl.findOne('id-1', req, undefined);
    expect(facade.findOne).toHaveBeenCalledWith(
      { userId: 'u-1', branchId: undefined },
      'id-1',
    );
  });

  it('purpose-accounts trả tài khoản của mục đích', async () => {
    await expect(ctrl.purposeAccounts()).resolves.toBe('tk');
  });

  it('traceability: truyền user và chi nhánh, trả thẳng sơ đồ', async () => {
    await expect(ctrl.traceabilityGraph('id-1', req, 'b1')).resolves.toBe(
      'graph',
    );
    expect(facade.traceabilityGraph).toHaveBeenCalledWith(
      { userId: 'u-1', branchId: 'b1' },
      'id-1',
    );
  });

  it('reports/b03 truyền năm, chi nhánh query và user xuống facade', async () => {
    await expect(
      ctrl.b03Report({ year: 2026, branchId: 'b2' }, req, 'b1'),
    ).resolves.toBe('b03');
    expect(facade.b03Report).toHaveBeenCalledWith(
      { userId: 'u-1', branchId: 'b1' },
      { year: 2026, branchId: 'b2' },
    );
  });

  it('column-options tách column/search/phân trang khỏi bộ lọc', async () => {
    await ctrl.columnOptions(
      { column: 'partnerName', search: 'a', page: 2, sourceType: 'CASH' },
      req,
      'b1',
    );
    expect(facade.columnOptions).toHaveBeenCalledWith(
      { userId: 'u-1', branchId: 'b1' },
      'partnerName',
      { search: 'a', page: '2', pageSize: '' },
      { sourceType: 'CASH' },
    );
  });
});

describe('CashflowVouchersManagementFacade', () => {
  function setup(resolved: 'BANK' | 'CASH' | undefined) {
    const query = { findPage: jest.fn().mockResolvedValue({ items: [] }) };
    const detail = {
      findOne: jest.fn().mockResolvedValue({ id: 'm-1', sourceType: 'CASH' }),
    };
    const analytics = {
      getTabStats: jest.fn(),
      getDashboardStats: jest.fn(),
      getPartnerStats: jest.fn(),
    };
    const access = {
      resolveSourceType: jest.fn().mockResolvedValue(resolved),
      assertSource: jest.fn().mockRejectedValue(new ForbiddenException('no')),
    };
    const exporter = {
      start: jest.fn().mockResolvedValue({ jobId: 'j1' }),
      history: jest.fn(),
      file: jest.fn(),
      progress: jest.fn(),
    };
    const graphs = { build: jest.fn().mockResolvedValue('graph') };
    const b03 = { report: jest.fn().mockResolvedValue({ rows: [] }) };
    const facade = new Facade(
      query as unknown as CashflowManagementQueryService,
      detail as unknown as CashflowManagementDetailService,
      analytics as unknown as CashflowAnalyticsService,
      access as unknown as CashflowSourceAccessService,
      exporter as unknown as CashflowManagementExportService,
      { attach: jest.fn((rows: unknown[]) => Promise.resolve(rows)) } as never,
      graphs as never,
      b03 as never,
      { getAccountingRegime: jest.fn().mockResolvedValue('TT133') } as never,
      { list: () => Promise.resolve(['tk']) } as never,
    );
    return { facade, query, detail, analytics, access, exporter, graphs, b03 };
  }

  it('list áp nguồn theo quyền và chi nhánh header', async () => {
    const { facade, query } = setup('CASH');
    await facade.list({ userId: 'u', branchId: 'b1' }, { page: 1 });
    expect(query.findPage).toHaveBeenCalledWith({
      page: 1,
      branchId: 'b1',
      sourceType: 'CASH',
    });
  });

  it('B03: nguồn theo quyền; chi nhánh query ưu tiên hơn header, trống cả hai là toàn công ty', async () => {
    const { facade, b03 } = setup('BANK');
    await facade.b03Report({ userId: 'u', branchId: 'b1' }, { year: 2026 });
    expect(b03.report).toHaveBeenCalledWith({
      year: 2026,
      branchId: 'b1',
      sourceType: 'BANK',
      regime: 'TT133',
    });
    await facade.b03Report(
      { userId: 'u', branchId: 'b1' },
      { year: 2026, branchId: 'b2' },
    );
    expect(b03.report).toHaveBeenLastCalledWith(
      expect.objectContaining({ branchId: 'b2' }),
    );
    const all = setup(undefined);
    await all.facade.b03Report({ userId: 'u' }, { year: 2025 });
    expect(all.b03.report).toHaveBeenCalledWith({
      year: 2025,
      branchId: null,
      sourceType: null,
      regime: 'TT133',
    });
    await all.facade.b03Report(
      { userId: 'u' },
      { year: 2025, regime: 'TT200' },
    );
    expect(all.b03.report).toHaveBeenLastCalledWith(
      expect.objectContaining({ regime: 'TT200' }),
    );
  });

  it('chi tiết thuộc nguồn không có quyền thì 403', async () => {
    const { facade } = setup(undefined);
    await expect(facade.findOne({ userId: 'u' }, 'm-1')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('traceability: kiểm chi nhánh và quyền nguồn rồi mới dựng sơ đồ', async () => {
    const { facade, detail, access, graphs } = setup('CASH');
    access.assertSource.mockResolvedValue(undefined);
    await expect(
      facade.traceabilityGraph({ userId: 'u', branchId: 'b1' }, 'm-1'),
    ).resolves.toBe('graph');
    expect(detail.findOne).toHaveBeenCalledWith('b1', 'm-1');
    expect(access.assertSource).toHaveBeenCalledWith('u', 'CASH');
    expect(graphs.build).toHaveBeenCalledWith('BANK_TXN', 'm-1', 'u');
  });

  it('traceability: không có quyền nguồn thì 403, khác chi nhánh hoặc đã xóa thì 404', async () => {
    const { facade, detail, graphs } = setup(undefined);
    await expect(
      facade.traceabilityGraph({ userId: 'u' }, 'm-1'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    detail.findOne.mockRejectedValue(new NotFoundException());
    await expect(
      facade.traceabilityGraph({ userId: 'u', branchId: 'b2' }, 'm-1'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(graphs.build).not.toHaveBeenCalled();
  });

  it('xuất Excel dùng cùng phạm vi với danh sách, tách cột chọn khỏi bộ lọc', async () => {
    const { facade, exporter } = setup('BANK');
    await facade.startExport(
      { userId: 'u', branchId: 'b1' },
      { search: 'abc', selected_columns: ['a', 'b'] },
    );
    expect(exporter.start).toHaveBeenCalledWith(
      'u',
      { search: 'abc', branchId: 'b1', sourceType: 'BANK' },
      ['a', 'b'],
    );
  });
});
